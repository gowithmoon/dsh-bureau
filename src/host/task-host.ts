import { randomUUID } from "node:crypto"
import { defaultLabels } from "../shared/coordinator.js"
import type { createBureau } from "./bureau.js"
import { coordinatorBindings, coordinatorLabels } from "./coordinator.js"
import type { MemberAgent } from "./member-access.js"
import { installRoomTools } from "./room-tools.js"
import type { RoomWake, WakeWarning } from "./rooms.js"

type Bureau = ReturnType<typeof createBureau>
interface SessionAgent extends MemberAgent {
  session: { header: { id: string; cwd?: string }; readEvents(): Promise<readonly NativeEvent[]> }
  readonly status: "idle" | "running"
  ctx: MemberAgent["ctx"] & { tools: { register(options: object): () => void } }
  followup(message: { id: string; role: "user"; source: { kind: "user" }; content: { type: "text"; text: string }[] }): void
}
interface NativeEvent { type: string; data: unknown }
function hasWakeReceipt(events: readonly NativeEvent[], id: string) {
  return events.some(event => event.type === "agent/inbox/spliced" &&
    (event.data as { inserted: { id: string }[] }).inserted.some(item => item.id === id))
}
interface TaskContext {
  inject(deps: string[], apply: (ctx: TaskContext) => void): unknown
  effect(acquire: () => () => void, label: string): unknown
  on(event: "agent/created" | "agent/disposed", callback: (event: { agent: SessionAgent }) => void | Promise<undefined>): unknown
  on(event: "agent/status", callback: (event: { agent: SessionAgent; status: SessionAgent["status"] }) => void): unknown
  on(event: "session/event", callback: (session: SessionAgent["session"], event: NativeEvent) => void): unknown
  sessions: { flush(session: SessionAgent["session"]): Promise<boolean> }
  agents: { list(): readonly SessionAgent[] }
  sessionController: {
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string; agentPreset?: string }>
    resolveAgent(id: string): Promise<{ agent: SessionAgent } | { error: unknown }>
  }
  workspaceRegistry: { list(): readonly { id: string; path: string }[] }
}

export function installTaskHost(host: Pick<TaskContext, "inject">, bureau: Bureau) {
  type Result = WakeWarning | "skipped" | undefined
  let deliver: ((roomId: string, target: string) => Promise<Result>) | undefined
  let releaseSession: ((id: string) => void) | undefined
  host.inject(["agents", "sessions", "sessionController", "workspaceRegistry"], ctx => {
    const coordinators = coordinatorBindings(bureau.storage)
    const labels = coordinatorLabels(bureau.storage)
    const opening = new Map<string, Promise<string>>()
    const attaching = new Map<SessionAgent, Promise<boolean>>()
    const attached = new Map<SessionAgent, { member(): void; room(): void }>()
    const unavailable = new WeakSet<SessionAgent>()
    const draining = new Map<string, Promise<Result>>()
    let live = true
    const detach = (agent: SessionAgent) => {
      unavailable.add(agent)
      const dispose = attached.get(agent)
      attached.delete(agent)
      dispose?.room(); dispose?.member()
    }
    releaseSession = id => {
      for (const [agent, release] of attached) if (agent.id === id) release.room()
    }
    function attach(agent: SessionAgent) {
      if (!live || unavailable.has(agent)) return Promise.resolve(false)
      if (attached.has(agent)) return Promise.resolve(true)
      const pending = attaching.get(agent)
      if (pending) return pending
      const task = (async () => {
        const rooms = await bureau.rooms()
        const binding = await rooms.taskSession(agent.id)
        if (!binding && live && !unavailable.has(agent) && rooms.wasMember(agent.id)) {
          const member = await bureau.attachMember(agent)
          if (!live || unavailable.has(agent)) member()
          else attached.set(agent, { member, room() {} })
          return false
        }
        if (!binding || agent.session.header.id !== binding.sessionId || agent.session.header.cwd !== binding.workspacePath ||
          !live || unavailable.has(agent)) return false
        const disposeMember = await bureau.attachMember(agent, binding.employeeId, async () => (await rooms.details(binding.roomId)).room)
        if (!live || unavailable.has(agent)) { disposeMember(); return false }
        const disposers: (() => void)[] = []
        try {
          disposers.push(installRoomTools(agent, bureau, "employee"))
          disposers.push(agent.ctx.systemPrompt.section({ name: "bureau_task", order: 510, interpolate: false,
            text: () => `Your task room id is ${binding.roomId}.` }))
        } catch (error) { for (const dispose of disposers.reverse()) dispose(); disposeMember(); throw error }
        attached.set(agent, { member: disposeMember, room() { for (const dispose of disposers.splice(0).reverse()) dispose() } })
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

    async function drain(roomId: string, target: string): Promise<Result> {
      const rooms = await bureau.rooms()
      const { wakes } = rooms
      const employeeId = target === "coordinator" ? undefined : target
      const restoreFailure = employeeId === undefined ? "wake_failed" : "session_unavailable"
      if (!live) return "session_unavailable"
      if (!wakes.next(roomId, target)) return
      if (!await rooms.canDispatch(roomId, employeeId)) { wakes.cancel(roomId, target); return "skipped" }
      const { room } = await rooms.details(roomId)
      let agent: SessionAgent
      let sessionId = room.ownerSessionId
      try {
        if (!live) return "session_unavailable"
        if (employeeId !== undefined) sessionId = await openTask(rooms, room.id, employeeId, room.workspacePath)
        else if (!(await coordinators.read()).some(binding => binding.sessionId === sessionId)) return "wake_failed"
        const resolved = await ctx.sessionController.resolveAgent(sessionId)
        if (!("agent" in resolved) || resolved.agent.id !== sessionId) return restoreFailure
        agent = resolved.agent
        if (employeeId !== undefined && !await attach(agent)) return "session_unavailable"
      } catch {
        return await rooms.canDispatch(room.id, employeeId) ? restoreFailure : "skipped"
      }
      while (live) {
        const names = { ...defaultLabels.zh, ...await labels.read() }
        if (!await rooms.canDispatch(roomId, employeeId)) {
          if (live) wakes.cancel(roomId, target)
          return "skipped"
        }
        if (!live) return "session_unavailable"
        if (unavailable.has(agent)) return restoreFailure
        wakes.bind(roomId, target, sessionId)
        const batch = wakes.next(roomId, target)
        if (!batch) return
        if (batch.sessionId !== sessionId) return "session_unavailable"
        // A crash after followup may leave the claim in Bureau. The native
         // append-only inbox receipt survives both consumption and restart.
        const received = batch.claimed && hasWakeReceipt(await agent.session.readEvents(), batch.id)
        if (!live) return "session_unavailable"
        if (unavailable.has(agent)) return restoreFailure
        if (!received) {
          const sender = batch.senderName ?? (batch.senderKind === "coordinator" ? names.coordinator : "用户")
          const cause = { mention: "点名了你", report: `发来${names.report}`, user: "发了消息", error: "遇到了任务错误" }[batch.reason]
          const text = `${sender}在${names.room}「${room.title}」${cause}。请用 bureau_read_room 读取任务群（roomId: ${room.id}）。`
          const handoff = await rooms.dispatchWake(roomId, target, () => {
            if (!live) return "session_unavailable"
            if (unavailable.has(agent)) return restoreFailure
            if (agent.status === "running") return "deferred"
            wakes.claim(batch.id)
            agent.followup({ id: batch.id, role: "user", source: { kind: "user" }, content: [{ type: "text", text }] })
            return "sent"
          })
          if (handoff === undefined) return "skipped"
          if (handoff === "deferred") return
          if (handoff !== "sent") return handoff
        }
        if (!await ctx.sessions.flush(agent.session)) throw new Error("DSH session has no durability listener")
        if (live) { wakes.acknowledge(batch.id); rooms.clearWakeWarning(roomId, target) }
      }
      return "session_unavailable"
    }
    deliver = (roomId, target) => {
      const key = JSON.stringify([roomId, target])
      const pending = draining.get(key)
      if (pending) return pending
      const work = drain(roomId, target).catch(error => {
        if (live) console.error("Bureau wake_failed", { roomId, target }, error)
        return "wake_failed" as const
      }).then(result => {
        if (live && result === "session_unavailable") console.warn("Bureau session_unavailable", { roomId, target })
        return result
      }).finally(() => { draining.delete(key) })
      draining.set(key, work)
      return work
    }
    async function recover(sessionId?: string) {
      if (!live) return
      const rooms = await bureau.rooms()
      if (!live) return
      await Promise.all(rooms.wakes.list(sessionId).map(({ roomId, target }) => rooms.recoverWake(roomId, target)))
    }

    ctx.on("agent/created", async ({ agent }) => { await attach(agent); return undefined })
    ctx.on("agent/disposed", ({ agent }) => { detach(agent) })
    const recoverSoon = (sessionId: string) => {
      void recover(sessionId).catch(error => { if (live) console.error("Bureau deferred wake failed", { sessionId }, error) })
    }
    // The turn boundary itself may precede driver quiescence; idle is the final gate.
    ctx.on("session/event", (session, event) => {
      if (event.type !== "turn/end" || !live) return
      const sessionId = session.header.id
      void bureau.handleTurnEnd(sessionId, event.data)
        .catch(() => { if (live) console.error("Bureau could not record task turn failure", { sessionId }) })
        .finally(() => recoverSoon(sessionId))
    })
    ctx.on("agent/status", ({ agent, status }) => { if (status === "idle") recoverSoon(agent.id) })
    ctx.effect(() => {
      void bureau.rooms().then(async () => {
        if (!live) return
        await Promise.all(ctx.agents.list().map(agent => attach(agent).catch(error => {
          if (live) console.error("Bureau could not restore a task session scope", error)
        })))
      })
        .then(() => recover())
        .catch(error => { if (live) console.error("Bureau could not restore task session scopes", error) })
      return () => {
        live = false
        deliver = undefined
        releaseSession = undefined
        for (const agent of attached.keys()) detach(agent)
      }
    }, "bureau: task session lifecycle")
  })
  return {
    wake: ({ room, target }: RoomWake): Promise<Result> => deliver?.(room.id, target) ?? Promise.resolve("session_unavailable"),
    release: (id: string) => releaseSession?.(id),
  }
}
