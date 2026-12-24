import type { IncomingMessage, ServerResponse } from "node:http"
import { directPath, type DirectWorkspace } from "../shared/direct.js"
import type { BureauStorage } from "./bureau-storage.js"
import { decodeDepartment, decodeEmployee } from "./directory-validation.js"
import { coordinatorLabels } from "./coordinator.js"
import { defaultLabels } from "../shared/coordinator.js"
import { createDirect, DirectError, removeDirectBinding } from "./direct.js"
import { memberHistory } from "./member-history.js"
import { BodyTooLarge, readJson } from "./request-json.js"
import { attachMemberAccess, type MemberAgent } from "./member-access.js"
import { createMcpOwnership } from "./mcp-ownership.js"

interface Peer { principal: { kind: string } }
const identityPrompt = "You are {employee} {name}{title}. {department}: {departments}."
const directPrompt = "This is a {direct}. Reply directly to the user; task room work stays in its task session."
const taskPrompt = "Work in {room} {roomTitle}, workspace {workspace}. Read work with bureau_read_room and send a {report} with bureau_send_message (kind: report); your final text does not post to the room."
const renderPrompt = (template: string, values: Record<string, string>) =>
  template.replace(/{([a-zA-Z]+)}/g, (match, key: string) => Object.hasOwn(values, key) ? values[key]! : match)
interface DirectContext {
  inject(names: string[], apply: (ctx: DirectContext) => void): unknown
  effect(fn: () => () => void, label: string): unknown
  on(event: "agent/created" | "agent/disposed", run: (event: { agent: MemberAgent }) => void | Promise<undefined>): unknown
  agents: { list(): readonly MemberAgent[] }
  sessionController: {
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string; agentPreset?: string }>
    resolveAgent(id: string): Promise<{ agent: MemberAgent } | { error: unknown }>
  }
  workspaceRegistry: { list(): readonly DirectWorkspace[] }
  webServer: { register(route: { kind: "exact"; path: string; auth: "required"; handler(req: IncomingMessage, res: ServerResponse, peer?: Peer): Promise<void> }): () => void }
  get(name: "mcpManager" | "skills"): unknown
}

export function createMemberAttachment(host: Pick<DirectContext, "get" | "effect">, storage: () => Promise<BureauStorage>) {
  const mcp = createMcpOwnership(() => host.get("mcpManager") as ReturnType<Parameters<typeof createMcpOwnership>[0]>)
  const attached = new Map<MemberAgent, { release: () => void; refresh: () => void }>()
  let live = true
  host.effect(() => () => { live = false; for (const effect of attached.values()) effect.release() }, "bureau: member scope cleanup")
  const detach = (agent: MemberAgent) => attached.get(agent)?.release()
  return { detach, refresh() {
    for (const entry of attached.values()) try { entry.refresh() } catch { /* Visibility only. */ }
  }, async attach(agent: MemberAgent, employeeId?: string, task?: () => Promise<{ title: string; workspacePath: string } | undefined>) {
    const store = await storage()
    const employees = store.table("employees", decodeEmployee)
    const departments = store.table("departments", decodeDepartment)
    const former = memberHistory(store)
    if (!live) throw new DirectError("open_failed")
    const existing = attached.get(agent)
    if (existing) return existing.release
    mcp()
    const effect = attachMemberAccess(agent, {
      employee: () => {
        if (employeeId === undefined || former.get(agent.id)) return
        const record = employees.get(employeeId)
        return record?.id === employeeId ? record : undefined
      },
      async description(employee) {
        const [overrides, room] = await Promise.all([coordinatorLabels(storage).read(), task?.()])
        const labels = { ...defaultLabels.zh, ...overrides }
        const names = employee.departmentIds.flatMap(id => { const name = departments.get(id)?.name; return name ? [name] : [] })
        const identity = renderPrompt(identityPrompt, { ...labels, name: JSON.stringify(employee.name),
          title: employee.title ? ` (${JSON.stringify(employee.title)})` : "", departments: JSON.stringify(names) })
        if (room) return `${identity} ${renderPrompt(taskPrompt, { ...labels, roomTitle: JSON.stringify(room.title), workspace: JSON.stringify(room.workspacePath) })}`
        return task ? identity : `${identity} ${renderPrompt(directPrompt, labels)}`
      },
      async skills() {
        const skills = host.get("skills") as { list(): Promise<{ name: string }[]> } | undefined
        return (await skills?.list() ?? []).map(skill => skill.name)
      },
      mcp,
    })
    const release = () => { if (attached.delete(agent)) effect.dispose() }
    attached.set(agent, { release, refresh: effect.refreshVisibility })
    return release
  } }
}

export function installDirect(host: Pick<DirectContext, "inject">, storage: () => Promise<BureauStorage>, member: ReturnType<typeof createMemberAttachment>) {
  let remove: ((id: string) => Promise<void>) | undefined
  host.inject(["agents", "sessionController", "workspaceRegistry"], ctx => {
    const direct = createDirect({ storage,
      async employee(id) {
        const record = (await storage()).table("employees", decodeEmployee).entries().find(([key]) => key === id)?.[1]
        return record?.id === id ? record : undefined
      },
      workspaces: () => ctx.workspaceRegistry.list().map(({ id, path, title }) => ({ id, path, title })),
      create: (workspaceId, sessionId) => ctx.sessionController.create({ workspaceId, sessionId }),
      async resume(sessionId) {
        const result = await ctx.sessionController.resolveAgent(sessionId)
        if (!("agent" in result)) throw new DirectError("open_failed")
        const employeeId = await direct.employeeFor(sessionId)
        if (!employeeId) throw new DirectError("open_failed")
        await member.attach(result.agent, employeeId)
      },
    })
    let live = true
    const disposed = new WeakSet<MemberAgent>()
    async function attach(agent: MemberAgent) {
      const employeeId = await direct.employeeFor(agent.id)
      if (employeeId && live && !disposed.has(agent)) {
        const release = await member.attach(agent, employeeId)
        if (!live || disposed.has(agent)) release()
      }
      return undefined
    }
    ctx.on("agent/created", ({ agent }) => attach(agent))
    ctx.on("agent/disposed", ({ agent }) => { disposed.add(agent); member.detach(agent) })
    ctx.effect(() => {
      remove = direct.removeEmployee
      void Promise.all(ctx.agents.list().map(attach)).catch(error => {
        if (live) console.error("Bureau could not restore direct session scopes", error)
      })
      return () => { live = false; remove = undefined }
    }, "bureau: direct session lifecycle")
    ctx.inject(["webServer"], web => {
      web.effect(() => web.webServer.register({
        kind: "exact", path: `/${directPath}`, auth: "required",
        async handler(req, res, peer) {
          const send = (status: number, data: unknown) => {
            res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
            res.end(JSON.stringify(data))
          }
          if (peer?.principal.kind !== "owner") return send(403, { code: "forbidden" })
          if (req.method !== "POST") return send(405, { code: "invalid_input" })
          if (req.headers["x-bureau-request"] !== "1" || req.headers["sec-fetch-site"] === "cross-site" ||
            req.headers["content-type"]?.split(";", 1)[0] !== "application/json") return send(403, { code: "forbidden" })
          try {
            const body = await readJson(req, 4096) as { employeeId?: unknown; workspaceId?: unknown } | null
            if (!body || typeof body.employeeId !== "string" || (body.workspaceId !== undefined && typeof body.workspaceId !== "string"))
              return send(400, { code: "invalid_input" })
            send(200, await direct.open(body.employeeId, body.workspaceId))
          } catch (error) {
            if (error instanceof BodyTooLarge) return send(413, { code: "invalid_input" })
            if (error instanceof SyntaxError) return send(400, { code: "invalid_input" })
            if (error instanceof DirectError) return send(error.code === "unknown_employee" ? 404 : 422, { code: error.code })
            console.error("Bureau direct session operation failed", error)
            send(500, { code: "open_failed" })
          }
        },
      }), "bureau: direct session route")
    })
  })
  return { removeEmployee: (id: string) => remove?.(id) ?? removeDirectBinding(storage, id) }
}
