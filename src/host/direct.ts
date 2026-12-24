import { randomUUID } from "node:crypto"
import type { DirectResult, DirectWorkspace } from "../shared/direct.js"
import type { BureauStorage } from "./bureau-storage.js"
import { memberHistory } from "./member-history.js"
import { createVersionedStore, serialQueue, StorageError } from "./storage.js"

interface Binding { sessionId: string; employeeId: string; cwd: string; preset: string }
export class DirectError extends Error { constructor(readonly code: string) { super(code) } }
interface Dependencies {
  storage(): Promise<BureauStorage>
  employee(id: string): { disabled: boolean } | undefined | Promise<{ disabled: boolean } | undefined>
  workspaces(): readonly DirectWorkspace[]
  create(workspaceId: string, sessionId: string): Promise<{ sessionId: string; agentPreset?: string }>
  resume(sessionId: string): Promise<void>
}
export function directBindings(storage: Dependencies["storage"]) {
  return createVersionedStore<Binding[]>({
    async get() { return (await storage()).state("direct-bindings").get() },
    async set(value) { await (await storage()).state("direct-bindings").set(value) },
  }, { version: 1, initial: () => [], decode(raw) {
    if (!Array.isArray(raw) || raw.some(item => !item || [item.sessionId, item.employeeId, item.cwd, item.preset]
      .some(value => typeof value !== "string" || !value))) throw new StorageError("storage_invalid")
    if (new Set(raw.map(x => x.sessionId)).size !== raw.length || new Set(raw.map(x => x.employeeId)).size !== raw.length)
      throw new StorageError("storage_invalid")
    return raw
  } })
}
export async function removeDirectBinding(storage: Dependencies["storage"], employeeId: string, store = directBindings(storage)) {
  const binding = (await store.read()).find(row => row.employeeId === employeeId)
  if (!binding) return
  await memberHistory(await storage()).put(binding.sessionId, true)
  await store.update(list => list.filter(row => row.employeeId !== employeeId))
}
export async function pruneDirectBindings(storage: BureauStorage, exists: (id: string) => boolean) {
  const store = directBindings(async () => storage)
  const orphaned = (await store.read()).filter(binding => !exists(binding.employeeId))
  if (!orphaned.length) return
  const former = memberHistory(storage)
  for (const binding of orphaned) await former.put(binding.sessionId, true)
  const removed = new Set(orphaned.map(binding => binding.sessionId))
  await store.update(list => list.filter(binding => !removed.has(binding.sessionId)))
}
export function createDirect(deps: Dependencies) {
  const store = directBindings(deps.storage)
  const run = serialQueue()
  const pending = new Map<string, string>()
  return {
    binding: async (id: string) => (await store.read()).find(row => row.sessionId === id),
    async employeeFor(id: string) { return pending.get(id) ?? (await store.read()).find(row => row.sessionId === id)?.employeeId },
    async wasMember(id: string) { return memberHistory(await deps.storage()).get(id) === true },
    removeEmployee: (id: string) => run(() => removeDirectBinding(deps.storage, id, store)),
    open: (employeeId: string, workspaceId?: string): Promise<DirectResult> => run(async () => {
      const employee = await deps.employee(employeeId)
      if (!employee) throw new DirectError("unknown_employee")
      if (employee.disabled) throw new DirectError("disabled_employee")
      const bound = (await store.read()).find(row => row.employeeId === employeeId)
      if (bound) { await deps.resume(bound.sessionId); return { sessionId: bound.sessionId } }
      const workspaces = deps.workspaces()
      if (workspaceId === undefined) return { workspaces }
      const workspace = workspaces.find(row => row.id === workspaceId)
      if (!workspace) throw new DirectError("invalid_workspace")
      const sessionId = `session-${randomUUID()}`
      pending.set(sessionId, employeeId)
      try {
        const created = await deps.create(workspace.id, sessionId)
        if (created.sessionId !== sessionId || !created.agentPreset) throw new DirectError("open_failed")
        const binding = { sessionId, employeeId, cwd: workspace.path, preset: created.agentPreset }
        await store.update(list => [...list, binding])
        return { sessionId }
      } finally { pending.delete(sessionId) }
    }),
  }
}
