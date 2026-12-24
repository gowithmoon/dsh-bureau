import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
export const inject = ["agents", "llm", "workspaceRegistry", "sessionController", "sessions"]
export function apply(ctx) {
  const root = process.env.ACCEPTANCE_ROOT
  assert(root && ctx.profileContext.name === "bureau-i29-test")
  if (process.env.CHECK_I51 === "1") ctx.inject(["mcpManager"], mcp => {
    for (const [name, toolLoading] of [["i51eager", "eager"], ["i51lazy", "on-demand"]])
      mcp.mcpManager.register(name, { transport: "stdio", command: process.execPath,
        args: [`${root}/fake-mcp.mjs`, root, name], toolLoading })
  })
  const provider = "i29-fake", seen = [], releases = new Map(), cards = []
  let skillRegistry
  if (process.env.CHECK_I51 === "1") ctx.inject(["skills"], skills => {
    skillRegistry = skills.skills
    for (const name of ["fixture-alpha", "fixture-beta"])
      skills.skills.register({ name, description: "Inert acceptance fixture", content: `${name} body`, source: "i51-fixture" })
  })
  if (process.env.CHECK_I51 === "1") ctx.on("user-questions/request", async request => {
    cards.push(request.agent?.id)
    return { answers: request.questions.map(q => ({ id: q.id, selected: [], custom: "fixture-answer" })) }
  }, { prepend: true })
  let hold = false
  const stream = async function*(options, id) {
    if (!options.purpose) {
      seen.push({ id, text: options.messages.filter(m => m.role === "user").flatMap(m => m.content.map(b => b.text)).join("\n"),
        ...(process.env.CHECK_I51 === "1" ? { prompt: [options.system, options.systemPromptUpdate, ...options.messages].map(x => JSON.stringify(x) ?? "").join("\n") } : {}) })
      if (hold) {
        hold = false
        await new Promise(resolve => releases.set(id, resolve))
        releases.delete(id)
      }
    }
    yield { type: "block-start", index: 0, blockType: "text" }
    yield { type: "text-delta", index: 0, text: "acknowledged" }
    yield { type: "block-end", index: 0, block: { type: "text", text: "acknowledged" } }
    yield { type: "finish", reason: { kind: "stop" } }
  }
  const model = (provider, id) => ({ provider, id, name: id })
  ctx.llm.registerAdapter([provider], { providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, resolveModel: async (p, id) => model(p, id),
    prepareCall: async (p, id) => ({ model: model(p, id), stream: options => stream(options, id) }), stream })
  ctx.on("agent/created", async ({ agent }) => { agent.model.select({ provider, model: agent.id }) })
  ctx.inject(["webServer"], web => web.effect(() => web.webServer.register({ kind: "exact", path: "/i29-fixture", auth: "required",
    async resource(req, peer) {
      try {
        assert.equal(peer.principal.kind, "owner")
        const { action, id, name, args, workspaceId } = JSON.parse(new URL(req.url).searchParams.get("input"))
        if (action === "prepare") {
          const path = `${root}/workspace`
          const workspace = await ctx.workspaceRegistry.create(path)
          const directPath = `${root}/direct`
          const directWorkspace = await ctx.workspaceRegistry.create(directPath)
          return Response.json({ path, id: workspace.id, directPath, directId: directWorkspace.id })
        }
        if (action === "hold") { hold = true; return Response.json(true) }
        if (action === "release") { assert(releases.has(id)); releases.get(id)(); return Response.json(true) }
        if (action === "status") return Response.json(ctx.agents.get(id)?.status ?? null)
        if (action === "seen") return Response.json(seen)
        if (process.env.CHECK_I51 === "1") {
          if (action === "ordinary") return Response.json(await ctx.sessionController.create({ workspaceId, sessionId: randomUUID() }))
          if (action === "cards") return Response.json(cards)
          if (action === "skills") {
            const { agent } = await ctx.sessionController.resolveAgent(id); assert(agent)
            return Response.json((await skillRegistry.list({ scope: agent })).map(skill => skill.name))
          }
          if (action === "turn") {
            const { agent } = await ctx.sessionController.resolveAgent(id); assert(agent)
            agent.followup({ id: randomUUID(), role: "user", source: { kind: "user" }, content: [{ type: "text", text: "Fixture recommendation check" }] })
            return Response.json(true)
          }
        }
        if (action === "receipts") {
          const { agent } = await ctx.sessionController.resolveAgent(id); assert(agent)
          return Response.json((await agent.session.readEvents()).filter(e => e.type === "agent/inbox/spliced")
            .flatMap(e => e.data.inserted).filter(m => m.content.some(b => b.text?.includes("bureau_read_room"))).map(m => m.id))
        }
        if (action === "call") {
          const { agent } = await ctx.sessionController.resolveAgent(id); assert(agent)
          const { results } = await agent.ctx.tools.execute({ agent, signal: AbortSignal.timeout(5000),
            calls: [{ type: "tool_call", id: randomUUID(), name, arguments: args }] })
          return Response.json(results[0].result)
        }
        throw new Error(`Unknown fixture action ${action}`)
      } catch (error) { return Response.json({ error: error.stack }, { status: 500 }) }
    },
  }), "isolated i29 fixture"))
}
