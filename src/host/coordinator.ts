import { basename } from "node:path"
import type { BureauStorage } from "./bureau-storage.js"
import { createVersionedStore, StorageError } from "./storage.js"
import { coordinatorPersonaLimit, countCoordinatorPersona, labelKeys, labelLimit,
  type CoordinatorBinding, type CoordinatorPersona, type Labels, type Workspace } from "../shared/coordinator.js"
import { defaultCoordinatorPersona, renderCoordinatorPrompt } from "./prompts.js"

export class CoordinatorError extends Error {
  constructor(readonly code: "invalid_workspace" | "no_workspaces" | "session_not_found" | "invalid_labels" | "invalid_persona" | "unknown_caller") { super(code) }
}

interface Store<T> { read(): Promise<T>; update(fn: (value: T) => T): Promise<T> }
interface PersonaSettings extends Store<string | null> { clear(): Promise<void> }
interface Capabilities {
  bindings: Store<CoordinatorBinding[]>
  labels?: Store<Partial<Labels>>
  workspaces(): Promise<readonly Workspace[]>
  sessions: {
    create(cwd: string): Promise<{ sessionId: string; preset: string }>
    catalog(): Promise<readonly { sessionId: string; title?: string }[]>
    resume(binding: CoordinatorBinding): Promise<void>
  }
  roomCounts?(): Promise<ReadonlyMap<string, number>>
}

export function decodeLabels(value: unknown): Partial<Labels> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CoordinatorError("invalid_labels")
  const result: Partial<Labels> = {}
  for (const [key, label] of Object.entries(value)) {
    if (!labelKeys.some(k => k === key) || typeof label !== "string" || !label.trim() || label.length > labelLimit || /[\u0000-\u001f\u007f]/u.test(label)) {
      throw new CoordinatorError("invalid_labels")
    }
    result[key as keyof Labels] = label
  }
  return result
}

export function decodeBindings(value: unknown): CoordinatorBinding[] {
  if (!Array.isArray(value) || value.some(item => !item || item.kind !== "coordinator" ||
    typeof item.sessionId !== "string" || !item.sessionId || typeof item.preset !== "string" || !item.preset ||
    !Number.isSafeInteger(item.createdAt) || typeof item.workspace?.path !== "string" ||
    typeof item.workspace?.name !== "string")) throw new StorageError("storage_invalid")
  return value
}

export function coordinatorBindings(storage: () => Promise<BureauStorage>) {
  const state = async () => (await storage()).state("coordinator-bindings")
  return createVersionedStore<CoordinatorBinding[]>({
    get: async () => (await state()).get(), set: async value => (await state()).set(value),
  }, { version: 1, initial: () => [], decode: decodeBindings })
}

export function coordinatorLabels(storage: () => Promise<BureauStorage>) {
  const state = async () => (await storage()).state("labels")
  return createVersionedStore<Partial<Labels>>({
    get: async () => (await state()).get(), set: async value => (await state()).set(value),
  }, { version: 1, initial: () => ({}), decode(value) {
    try { return decodeLabels(value) } catch { throw new StorageError("storage_invalid") }
  } })
}

export function coordinatorPersona(storage: () => Promise<BureauStorage>) {
  const state = async () => (await storage()).state("coordinator-persona")
  return createVersionedStore<string | null>({
    get: async () => (await state()).get(), set: async value => (await state()).set(value),
    delete: async () => (await state()).delete(),
  }, { version: 1, initial: () => null, decode(value) {
    if (value === null) return null
    try { return decodePersona(value) } catch { throw new StorageError("storage_invalid") }
  } })
}

function decodePersona(value: unknown): string | null {
  if (typeof value !== "string" || countCoordinatorPersona(value) > coordinatorPersonaLimit ||
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u.test(value)) throw new CoordinatorError("invalid_persona")
  return value.trim() ? value : null
}

function personaSettings(text: string | null): CoordinatorPersona {
  return { text: text ?? defaultCoordinatorPersona, isDefault: text === null, defaultText: defaultCoordinatorPersona }
}

export function createCoordinatorPersona(caps: { labels: Pick<Store<Partial<Labels>>, "read">; personaSettings: PersonaSettings }) {
  async function reset() {
    await caps.personaSettings.clear()
    return personaSettings(null)
  }
  return {
    async read() { return personaSettings(await caps.personaSettings.read()) },
    reset,
    async save(value: unknown) {
      const text = decodePersona(value)
      if (text === null) return reset()
      return personaSettings(await caps.personaSettings.update(() => text))
    },
    async renderPrompt() {
      const [names, text] = await Promise.all([caps.labels.read(), caps.personaSettings.read()])
      return renderCoordinatorPrompt(names, text ?? defaultCoordinatorPersona)
    },
  }
}

export function createCoordinator(caps: Capabilities) {
  const workspaceName = (workspace: Workspace) => workspace.name || basename(workspace.path) || workspace.path
  async function binding(sessionId: string) {
    return (await caps.bindings.read()).find(item => item.sessionId === sessionId)
  }
  async function labels() { return await caps.labels?.read() ?? {} }
  return {
    workspaces: caps.workspaces, binding, labels,
    async setLabels(value: unknown) {
      if (!caps.labels) throw new Error("Label storage not available")
      const decoded = decodeLabels(value)
      return caps.labels.update(() => decoded)
    },
    async resetLabel(key: unknown) {
      if (!caps.labels) throw new Error("Label storage not available")
      const label = labelKeys.find(candidate => candidate === key)
      if (!label) throw new CoordinatorError("invalid_labels")
      return caps.labels.update(current => {
        const next = { ...current }
        delete next[label]
        return next
      })
    },
    async create(cwd: string) {
      const workspaces = await caps.workspaces()
      if (!workspaces.length) throw new CoordinatorError("no_workspaces")
      const workspace = workspaces.find(item => item.path === cwd)
      if (!workspace) throw new CoordinatorError("invalid_workspace")
      const { sessionId, preset } = await caps.sessions.create(cwd)
      await caps.bindings.update(current => [
        ...current, { kind: "coordinator", sessionId, preset, workspace: { ...workspace, name: workspaceName(workspace) }, createdAt: Date.now() },
      ])
      return { sessionId }
    },
    async list() {
      const [bindings, catalog, rooms] = await Promise.all([caps.bindings.read(), caps.sessions.catalog(), caps.roomCounts?.()])
      const byId = new Map(catalog.map(item => [item.sessionId, item]))
      return bindings.toReversed().flatMap(item => {
        const native = byId.get(item.sessionId)
        return native ? [{ ...item, title: native.title || undefined, roomCount: rooms?.get(item.sessionId) ?? 0 }] : []
      })
    },
    async open(sessionId: string) {
      const item = await binding(sessionId)
      if (!item || !(await caps.sessions.catalog()).some(session => session.sessionId === sessionId)) {
        throw new CoordinatorError("session_not_found")
      }
      await caps.sessions.resume(item)
      return { sessionId }
    },
  }
}
