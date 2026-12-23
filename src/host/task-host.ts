import { randomUUID } from "node:crypto"
import { defaultLabels } from "../shared/coordinator.js"
import type { createBureau } from "./bureau.js"
import { coordinatorBindings, coordinatorLabels } from "./coordinator.js"
import type { MemberAgent } from "./member-access.js"
import { installRoomTools } from "./room-tools.js"
import type { RoomWake, WakeWarning } from "./rooms.js"

type Bureau = ReturnType<typeof createBureau>
interface SessionAgent extends MemberAgent {
  session: { header: { id: string; cwd?: string } }
  readonly status: "idle" | "running"
  ctx: MemberAgent["ctx"] & { tools: { register(options: object): () => void } }
  followup(message: { id: string; role: "user"; source: { kind: "user" }; content: { type: "text"; text: string }[] }): void
}
interface TaskContext {
  inject(deps: string[], apply: (ctx: TaskContext) => void): unknown
  effect(acquire: () => () => void, label: string): unknown
  on(event: "agent/created" | "agent/disposed", callback: (event: { agent: SessionAgent }) => void | Promise<undefined>): unknown
  on(event: "agent/status", callback: (event: { agent: SessionAgent; status: SessionAgent["status"] }) => void): unknown
  agents: { list(): readonly SessionAgent[] }
  sessionController: {
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string; agentPreset?: string }>
    resolveAgent(id: string): Promise<{ agent: SessionAgent } | { error: unknown }>
  }
  workspaceRegistry: { list(): readonly { id: string; path: string }[] }
}

export function installTaskHost(host: Pick<TaskContext, "inject">, bureau: Bureau) {
  type Result = WakeWarning | "skipped" | undefined
  let deliver: ((request: RoomWake) => Promise<Result>) | undefined
  let releaseSession: ((id: string) => void) | undefined
  host.inject(["agents", "sessionController", "workspaceRegistry"], ctx => {
    const coordinators = coordinatorBindings(bureau.storage)
    const labels = coordinatorLabels(bureau.storage)
    const opening = new Map<string, Promise<string>>()
    const attaching = new Map<SessionAgent, Promise<boolean>>()
    const attached = new Map<SessionAgent, () => void>()
    const unavailable = new WeakSet<SessionAgent>()
    const waiting = new Map<string, Map<string, RoomWake>>()
    let live = true
    const detach = (agent: SessionAgent) => {
      unavailable.add(agent)
      const dispose = attached.get(agent)
      attached.delete(agent)
      dispose?.()
    }
    releaseSession = id => {
      for (const agent of new Set([...attaching.keys(), ...attached.keys()])) if (agent.id === id) detach(agent)
    }
    function attach(agent: SessionAgent) {
      if (!live || unavailable.has(agent)) return Promise.resolve(false)
      if (attached.has(agent)) return Promise.resolve(true)
      const pending = attaching.get(agent)
      if (pending) return pending
      const task = (async () => {
        const rooms = await bureau.rooms()
        const binding = await rooms.taskSession(agent.id)
        if (!binding || agent.session.header.id !== binding.sessionId || agent.session.header.cwd !== binding.workspacePath ||
          !live || unavailable.has(agent)) return false
        const disposeMember = await bureau.attachMember(agent, binding.employeeId)
        if (!live || unavailable.has(agent)) { disposeMember(); return false }
        const disposers = [disposeMember]
        try {
          disposers.push(installRoomTools(agent, bureau, "employee"))
          disposers.push(agent.ctx.systemPrompt.section({ name: "bureau_task", order: 510, interpolate: false,
            text: () => `Your task room id is ${binding.roomId}. Read it with bureau_read_room, and use bureau_send_message with kind "report" to report the result.` }))
        } catch (error) { for (const dispose of disposers.reverse()) dispose(); throw error }
        attached.set(agent, () => { for (const dispose of disposers.reverse()) dispose() })
        return true
      })().finally(() => { attaching.delete(agent) })
      attaching.set(agent, task)
      return task
    }

    function openTask(rooms: Awaited<ReturnType<Bureau["rooms"]>>, roomId: string, employeeId: string, workspacePath: string) {
      const key = JSON.stringify([roomId, employeeId])
      const pending = opening.get(key)
      if (pending) return pending
      const task = (async () => {
        const bound = await rooms.taskSessionFor(roomId, employeeId)
        if (bound) return bound.sessionId
        const workspace = ctx.workspaceRegistry.list().find(item => item.path === workspacePath)
        if (!live || !workspace || !await rooms.canDispatch(roomId, employeeId)) throw new Error("Task session unavailable")
        const sessionId = `session-${randomUUID()}`
        const created = await ctx.sessionController.create({ workspaceId: workspace.id, sessionId })
        if (created.sessionId !== sessionId || !created.agentPreset || !live) throw new Error("Task session unavailable")
        await rooms.bindRoomSession(roomId, employeeId, sessionId)
        return sessionId
      })().finally(() => { opening.delete(key) })
      opening.set(key, task)
      return task
    }

    deliver = async ({ room, target, reason, author }) => {
      const rooms = await bureau.rooms()
      const employeeId = target === "coordinator" ? undefined : target
      if (!await rooms.canDispatch(room.id, employeeId)) return "skipped"
      let agent: SessionAgent
      try {
        if (!live) return "session_unavailable"
        let sessionId = room.ownerSessionId
        if (employeeId !== undefined) sessionId = await openTask(rooms, room.id, employeeId, room.workspacePath)
        else if (!(await coordinators.read()).some(binding => binding.sessionId === sessionId)) return "session_unavailable"
        const resolved = await ctx.sessionController.resolveAgent(sessionId)
        if (!("agent" in resolved) || resolved.agent.id !== sessionId) return "session_unavailable"
        agent = resolved.agent
        if (employeeId !== undefined && !await attach(agent)) return "session_unavailable"
      } catch {
        return await rooms.canDispatch(room.id, employeeId) ? "session_unavailable" : "skipped"
      }
      const names = { ...defaultLabels.zh, ...await labels.read() }
      const sender = author.senderName ?? (author.senderKind === "coordinator" ? names.coordinator : "用户")
      const cause = { mention: "点名了你", report: `发来${names.report}`, user: "发了消息" }[reason]
      const text = `${sender}在${names.room}「${room.title}」${cause}。请用 bureau_read_room 读取任务群（roomId: ${room.id}）。`
      if (!await rooms.canDispatch(room.id, employeeId)) return "skipped"
      if (!live || unavailable.has(agent)) return "session_unavailable"
      if (agent.status === "running") {
        const pending = waiting.get(agent.id) ?? new Map<string, RoomWake>()
        pending.set(room.id, { room, target, reason, author })
        waiting.set(agent.id, pending)
        return
      }
      agent.followup({ id: randomUUID(), role: "user", source: { kind: "user" }, content: [{ type: "text", text }] })
    }

    ctx.on("agent/created", async ({ agent }) => { await attach(agent); return undefined })
    ctx.on("agent/disposed", ({ agent }) => { detach(agent) })
    ctx.on("agent/status", ({ agent, status }) => {
      if (status !== "idle") return
      const pending = waiting.get(agent.id)
      if (!pending) return
      waiting.delete(agent.id)
      for (const request of pending.values()) void deliver?.(request).then(result => {
        if (result && result !== "skipped") console.warn("Bureau deferred wake failed", result, request.room.id, request.target)
      }).catch(error => console.error("Bureau deferred wake failed", error))
    })
    ctx.effect(() => {
      void bureau.rooms().then(rooms => rooms.pruneTaskSessions()).then(() => Promise.all(ctx.agents.list().map(attach)))
        .catch(error => { if (live) console.error("Bureau could not restore task session scopes", error) })
      return () => {
        live = false
        deliver = undefined
        releaseSession = undefined
        waiting.clear()
        for (const agent of attached.keys()) detach(agent)
      }
    }, "bureau: task session lifecycle")
  })
  return {
    wake: (request: RoomWake): Promise<Result> => deliver?.(request) ?? Promise.resolve("session_unavailable"),
    release: (id: string) => releaseSession?.(id),
  }
}
