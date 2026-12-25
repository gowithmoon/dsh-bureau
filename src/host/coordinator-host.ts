import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { coordinatorPath, type CoordinatorSnapshot, type Labels } from "../shared/coordinator.js"
import type { createBureau } from "./bureau.js"
import { installRoomTools } from "./room-tools.js"
import type { MemberAgent } from "./member-access.js"
import { BodyTooLarge, readJson } from "./request-json.js"
import { CoordinatorError, coordinatorBindings, createCoordinator, type coordinatorLabels } from "./coordinator.js"

interface Agent {
  id: string
  ctx: {
    on: MemberAgent["ctx"]["on"]
    systemPrompt: { section(options: { name: string; order: number; text: () => string; interpolate: boolean }): () => void }
    tools: { register(options: object): () => void }
  }
}
interface NativeWorkspace { id: string; path: string; title: string }
interface CoordinatorContext {
  effect(acquire: () => () => void, label: string): unknown
  on(event: "agent/created", callback: (event: { agent: Agent }) => Promise<undefined>): unknown
  on(event: "agent/disposed", callback: (event: { agent: Agent }) => void): unknown
  inject(deps: string[], callback: (ctx: CoordinatorContext) => void): unknown
  agents: { get(id: string): Agent | undefined; list(): readonly Agent[] }
  sessionController: {
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string; agentPreset?: string }>
    resolveAgent(id: string): Promise<Agent>
  }
  sessionQuery: {
    listSessions(): Promise<readonly { header: { id: string; cwd?: string } }[]>
    readTitle(id: string): Promise<{ title: string } | undefined>
  }
  workspaceRegistry: { list(): readonly NativeWorkspace[] }
  webServer: { register(route: { kind: "exact"; path: string; auth: "required"; handler: typeof handlerSignature }): () => void }
}
declare function handlerSignature(req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }): Promise<void>

export function installCoordinator(host: Pick<CoordinatorContext, "inject">, bureau: ReturnType<typeof createBureau>,
  rolesChanged: () => void, labels: ReturnType<typeof coordinatorLabels>) {
  host.inject(["agents", "sessionController", "sessionQuery", "workspaceRegistry"], ctx => {
    const { storage } = bureau
    const bindings = coordinatorBindings(storage)
    const pending = new Set<string>()
    let prompt: string
    const renderPrompt = async () => (await bureau.coordinatorPersona()).renderPrompt()
    const facade = createCoordinator({
      bindings, labels,
      workspaces: async () => ctx.workspaceRegistry.list().map(({ path, title }) => ({ path, name: title })),
      async roomCounts() {
        const counts = new Map<string, number>()
        for (const { ownerSessionId } of await (await bureau.rooms()).list()) {
          counts.set(ownerSessionId, (counts.get(ownerSessionId) ?? 0) + 1)
        }
        return counts
      },
      sessions: {
        async create(cwd) {
          const workspace = ctx.workspaceRegistry.list().find(item => item.path === cwd)
          if (!workspace) throw new CoordinatorError("invalid_workspace")
          // Passing a fresh id through the native controller keeps its default preset,
          // model selection, and workspace placement identical to ordinary chat.
          const sessionId = `session-${randomUUID()}`
          pending.add(sessionId)
          try {
            const result = await ctx.sessionController.create({ workspaceId: workspace.id, sessionId })
            if (result.sessionId !== sessionId || !result.agentPreset) throw new Error("Coordinator session creation did not retain its identity and preset")
            return { sessionId, preset: result.agentPreset }
          } finally { pending.delete(sessionId) }
        },
        async catalog() {
          const ids = new Set((await bindings.read()).map(item => item.sessionId))
          return Promise.all((await ctx.sessionQuery.listSessions()).filter(({ header }) => ids.has(header.id) && header.cwd)
            .map(async ({ header }) => ({ sessionId: header.id, title: (await ctx.sessionQuery.readTitle(header.id).catch(() => undefined))?.title })))
        },
        async resume(binding) {
          // The native controller resolves the preset recorded in the Session header
          // instead of substituting the currently configured default.
          await ctx.sessionController.resolveAgent(binding.sessionId)
        },
      },
    })
    const register = new Map<Agent, () => void>()
    const disposed = new WeakSet<Agent>()
    let live = true
    async function install(agent: Agent) {
      if (!pending.has(agent.id) && !await facade.binding(agent.id)) return
      prompt ??= await renderPrompt()
      if (!live || disposed.has(agent) || register.has(agent)) return
      const undoPrompt = agent.ctx.systemPrompt.section({
        name: "bureau_coordinator", order: 500, text: () => prompt, interpolate: false,
      })
      const undoRefresh = agent.ctx.on("system-prompt/assemble", async (_input, _context, next) => {
        const [presentation, text] = await Promise.all([next(), renderPrompt()])
        return { ...presentation, sections: presentation.sections.map(section => section.name === "bureau_coordinator" ? { ...section, text } : section) }
      })
      let undoTool: () => void
      try {
        undoTool = installRoomTools(agent, bureau)
      } catch (error) { undoRefresh(); undoPrompt(); throw error }
      register.set(agent, () => { undoTool(); undoRefresh(); undoPrompt() })
    }
    // Serial lifecycle covers creation, native sidebar resume and host auto-resume.
    ctx.on("agent/created", async ({ agent }) => { await install(agent); return undefined })
    ctx.on("agent/disposed", ({ agent }) => { disposed.add(agent); register.get(agent)?.(); register.delete(agent) })
    ctx.effect(() => {
      void Promise.all(ctx.agents.list().map(install)).catch(error => {
        if (live) console.error("Bureau could not restore coordinator scopes", error)
      })
      return () => { live = false; for (const dispose of register.values()) dispose(); register.clear() }
    }, "bureau: coordinator scope lifecycle")

    ctx.inject(["webServer"], web => {
      web.effect(() => web.webServer.register({
        kind: "exact", path: `/${coordinatorPath}`, auth: "required",
        async handler(req, res, peer) {
          const reply = (status: number, value: unknown) => {
            res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
            res.end(JSON.stringify(value))
          }
          if (peer?.principal.kind !== "owner") return reply(403, { code: "forbidden" })
          let action = "snapshot"
          try {
            if (req.method === "GET") {
              const [workspaces, conversations, labels, persona] = await Promise.all([
                facade.workspaces(), facade.list(), facade.labels(), bureau.coordinatorPersona().then(settings => settings.read()),
              ])
              return reply(200, { workspaces, conversations, labels, persona } satisfies CoordinatorSnapshot)
            }
            if (req.method !== "POST") return reply(405, { code: "invalid_request" })
            if (req.headers["x-bureau-request"] !== "1" || req.headers["sec-fetch-site"] === "cross-site" ||
              req.headers["content-type"]?.split(";")[0] !== "application/json") return reply(403, { code: "forbidden" })
            const body = await requestBody(req)
            action = typeof body?.action === "string" ? body.action : ""
            if (action === "create" && typeof body.cwd === "string") {
              const result = await facade.create(body.cwd)
              rolesChanged()
              return reply(201, result)
            }
            if (action === "open" && typeof body.sessionId === "string") {
              const result = await facade.open(body.sessionId)
              const agent = ctx.agents.get(body.sessionId)
              if (agent) await install(agent)
              return reply(200, result)
            }
            if (action === "labels") {
              const labels: Partial<Labels> = await facade.setLabels(body.labels)
              rolesChanged()
              prompt = await renderPrompt()
              return reply(200, { labels })
            }
            if (action === "label.reset") return reply(200, { labels: await facade.resetLabel(body.key) })
            if (action === "persona.save") return reply(200, { persona: await (await bureau.coordinatorPersona()).save(body.text) })
            if (action === "persona.reset") return reply(200, { persona: await (await bureau.coordinatorPersona()).reset() })
            return reply(400, { code: "invalid_request" })
          } catch (error) {
            if (error instanceof SyntaxError || error instanceof BodyTooLarge) return reply(400, { code: "invalid_request" })
            if (error instanceof CoordinatorError) return reply(error.code === "session_not_found" ? 404 : 422, { code: error.code })
            console.error("Bureau coordinator operation failed", error)
            return reply(500, { code: action === "open" ? "open_failed" : "operation_failed" })
          }
        },
      }), "bureau: coordinator route")
    })
  })
}

async function requestBody(req: IncomingMessage) {
  // Actions share a streaming cap because the action is only known after parsing.
  // Allow 4000 code points even as JSON-escaped surrogate pairs (12 bytes each), plus the action envelope.
  const value = await readJson(req, 64 * 1024)
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SyntaxError("Expected object")
  return value as Record<string, unknown>
}
