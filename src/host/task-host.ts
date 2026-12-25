import { randomUUID } from "node:crypto"
import { defaultLabels } from "../shared/coordinator.js"
import type { MemberBackground } from "../shared/member-status.js"
import type { createBureau } from "./bureau.js"
import { coordinatorBindings, coordinatorLabels } from "./coordinator.js"
import type { MemberAgent } from "./member-access.js"
import { installRoomTools } from "./room-tools.js"
import type { RoomWake, TaskSessionIdentity, TaskStopOutcome, WakeWarning } from "./rooms.js"
import type { StopRoomResult } from "../shared/rooms.js"
import { silentText, type BureauLanguage } from "./silent-text.js"
import { stoppedWakeText } from "./stopped-wake-text.js"
import { createTaskStatus, type NativeEvent } from "./task-status.js"

type Bureau = ReturnType<typeof createBureau>
type NativeInboxMessage = { id: string; source?: { kind: string; form?: string; senderSessionId?: string } }
interface SessionAgent extends MemberAgent {
  session: { header: { id: string; cwd?: string }; readonly seq: number; readEvents(from?: number, to?: number): Promise<readonly NativeEvent[]> }
  readonly status: "idle" | "running"
  readonly inbox: { readonly nextTurn: readonly unknown[]; readonly nextStep: readonly unknown[]; remove(id: string): boolean }
  cancel(cause: { kind: "user" }, options?: { keepInbox?: boolean }): void
  ctx: MemberAgent["ctx"] & { tools: { register(options: object): () => void } }
  followup(message: { id: string; role: "user"; source: { kind: "user" }; content: { type: "text"; text: string }[] }): void
}
function hasWakeReceipt(events: readonly NativeEvent[], id: string) {
  return events.some(event => event.type === "agent/inbox/spliced" &&
    (event.data as { inserted?: { id: string }[] } | null)?.inserted?.some(item => item.id === id))
}
function isConfirmedNativeLoss(error: unknown) {
  const code = (error as { code?: string } | null)?.code
  if (code === "SESSION_QUERY_CORRUPT_SESSION" || code === "SESSION_QUERY_SESSION_NOT_FOUND") return true
  // rc.4 readSession propagates these deterministic surface range violations
  // from the store's replay validator without an error code. Other errors under
  // the same replay wrapper (e.g. missing projections) are not proof of loss.
  return code === undefined && error instanceof Error && (
    /^invalid seed event at index \d+: surface replace: (?:start|end) seq \d+ not found in surface$/.test(error.message) ||
    /^invalid seed event at index \d+: surface replace: start seq \d+ \(index \d+\) is after end seq \d+ \(index \d+\)$/.test(error.message)
  )
}
interface BackgroundRow { id: string; label?: string }
interface Jobs {
  list(owner: string): readonly (BackgroundRow & { owner?: string; status: string })[]
  kill(id: string, owner: string, reason: string): "requested" | "already-finished"
  wait(id: string, timeoutMs: number, owner: string, signal: AbortSignal): Promise<unknown>
}
// Match DSH tool-jobs' default maximum wait as a cleanup bound for producers
// that never settle. The stop itself never waits for settlement or a timer.
const stoppedJobWaitLimit = 600_000
const runningJobs = (jobs: Jobs | undefined, id: string) =>
  (jobs?.list(id) ?? []).filter(job => job.owner === id && job.status === "running")
interface SubagentRun { runId: string; parentSessionId: string; id: string; local: boolean }
interface Subagents {
  listDescendants(owner: string): Promise<readonly (BackgroundRow & { kind: string; activity?: string; mode?: string; parentId?: string })[]>
  interrupt(id: string, authority: { kind: "user" }): void
}
const backgroundIdentity = ({ id, label }: BackgroundRow) => ({ id, ...(label !== undefined && { label }) })
type RunningChild = BackgroundRow & { parentId?: string }
async function runningSubagents(subagents: Subagents | undefined, id: string, externalRuns: ReadonlyMap<string, SubagentRun>, tolerateFailure: boolean): Promise<RunningChild[]> {
  let children: Awaited<ReturnType<Subagents["listDescendants"]>> = []
  try { children = await subagents?.listDescendants(id) ?? [] }
  catch (error) { if (!tolerateFailure) throw error }
  const catalog = new Map(children.filter(child => child.kind === "child").map(child => [child.id, child]))
  const running = new Map<string, RunningChild>()
  for (const child of catalog.values()) {
    if (child.mode !== "external" && child.activity === "running") running.set(child.id, child)
  }
  for (const run of externalRuns.values()) {
    const parent = catalog.get(run.parentSessionId)
    if (run.parentSessionId !== id && !parent) continue
    const child = catalog.get(run.id)
    if (child && child.parentId !== run.parentSessionId) continue
    running.set(run.id, { ...backgroundIdentity(child ?? run), parentId: run.parentSessionId })
  }
  return [...running.values()]
}
interface TaskContext {
  get(key: string): unknown
  inject(deps: string[], apply: (ctx: TaskContext) => void): unknown
  effect(acquire: () => () => void, label: string): unknown
  on(event: "agent/created" | "agent/disposed", callback: (event: { agent: SessionAgent }) => void | Promise<undefined>): unknown
  on(event: "agent/status", callback: (event: { agent: SessionAgent; status: SessionAgent["status"] }) => void): unknown
  on(event: "agent/inbox/inserted", callback: (event: { agent: SessionAgent; message: NativeInboxMessage }) => void): unknown
  on(event: "agent/inbox/claimed", callback: (event: { agent: SessionAgent; message: { id: string }; turn: number }) => void): unknown
  on(event: "agent/inbox/discarded", callback: (event: { agent: SessionAgent; message: { id: string } }) => void): unknown
  on(event: "subagent/start" | "subagent/end", callback: (event: SubagentRun) => void): unknown
  on(event: "session/event", callback: (session: SessionAgent["session"], event: NativeEvent) => void): unknown
  sessions: { flush(session: SessionAgent["session"]): Promise<boolean> }
  agents: { list(): readonly SessionAgent[] }
  sessionQuery: { readSession(id: string): Promise<{ events: readonly NativeEvent[] }> }
  sessionController: {
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string; agentPreset?: string }>
    resolveAgent(id: string): Promise<{ agent: SessionAgent } | { error: unknown }>
  }
  workspaceRegistry: { list(): readonly { id: string; path: string }[] }
}

export function installTaskHost(host: Pick<TaskContext, "inject">, bureau: Bureau, options: {
  language?: () => BureauLanguage | undefined
  memberStatusChanged?: (roomId: string) => void
} = {}) {
  const { language, memberStatusChanged } = options
  type Result = WakeWarning | "skipped" | undefined
  let deliver: ((roomId: string, target: string) => Promise<Result>) | undefined
  let releaseSession: ((id: string) => void) | undefined
  let readWakeReceipt: ((id: string, sessionId: string) => Promise<boolean>) | undefined
  let readStatus: ReturnType<typeof createTaskStatus>["read"] | undefined
  let stopTask: ((target: TaskSessionIdentity) => Promise<TaskStopOutcome>) | undefined
  let taskHasWork: ((target: TaskSessionIdentity) => Promise<boolean>) | undefined
  let stopCoordinator: ((id: string) => StopRoomResult["coordinator"]) | undefined
  const handedOff = new Map<string, string>()
  host.inject(["agents", "sessions", "sessionController", "sessionQuery", "workspaceRegistry"], ctx => {
    const coordinators = coordinatorBindings(bureau.storage)
    const labels = coordinatorLabels(bureau.storage)
    const attaching = new Map<SessionAgent, Promise<boolean>>()
    const attached = new Map<SessionAgent, { member(): void; room(): void }>()
    const unavailable = new WeakSet<SessionAgent>()
    const draining = new Map<string, Promise<Result>>()
    const coldReceipts = new Map<string, { until: number; result: Promise<boolean> }>()
    type Rooms = Awaited<ReturnType<Bureau["rooms"]>>
    type Task = { rooms: Rooms; roomId: string; employeeId: string }
    type Round = { turn: number; started: boolean; signal: number }
    const tasks = new WeakMap<SessionAgent["session"], Task>()
    const rounds = new WeakMap<SessionAgent["session"], Round>()
    const pendingScopes = new WeakMap<SessionAgent["session"], SessionAgent>()
    // External providers do not have a local Session, so the catalog cannot
    // determine their activity. Keep only the currently observed run epochs.
    const externalRuns = new Map<string, SubagentRun>()
    // DSH remains running while a cancelled driver unwinds. Signal each live
    // turn only once, without waiting inside the membership queue.
    const cancelled = new WeakSet<SessionAgent>()
    // Keep interrupted IDs through the end event, not merely while catalogued.
    // An unloaded child can still have a settlement notice on its way.
    const interrupted = new Map<string, { owner: SessionAgent; parent: SessionAgent | undefined }>()
    const idleNotice = new WeakMap<SessionAgent, string>()
    const stoppedJobWaits = new Set<AbortController>()
    let observingRooms: Rooms | undefined
    let live = true
    async function openRooms() {
      const rooms = await bureau.rooms()
      if (live) observingRooms = rooms
      return rooms
    }
    function provenanceTask(session: SessionAgent["session"]): Task | undefined {
      const attached = tasks.get(session)
      if (attached) return attached
      const agent = pendingScopes.get(session)
      if (!agent || unavailable.has(agent) || agent.id !== session.header.id) return
      const rooms = observingRooms
      const binding = rooms?.taskScopeSnapshot(session.header.id, session.header.cwd)
      if (rooms && binding) return { rooms, roomId: binding.roomId, employeeId: binding.employeeId }
    }
    const coldReads = new Map<string, { until: number; result: Promise<readonly NativeEvent[]> }>()
    let readingCold: Promise<unknown> = Promise.resolve()
    function readCold(id: string) {
      const now = Date.now()
      const pending = coldReads.get(id)
      if (pending && now < pending.until) return pending.result
      for (const [key, read] of coldReads) if (read.until <= now) coldReads.delete(key)
      // DSH's JSONL backend reads the whole log even with a ranged read.
      // Serialize reads and share both in-flight reads and the failure cooldown
      // across all consumers. A cache hit does not extend the cooldown.
      const read = { until: Infinity, result: readingCold.then(async () => {
        if (!live) throw new Error("Task host is unavailable")
        return (await ctx.sessionQuery.readSession(id)).events
      }).then(events => {
        coldReads.delete(id)
        return events
      }, error => {
        read.until = Date.now() + 15_000
        throw error
      }) }
      readingCold = read.result.catch(() => {})
      coldReads.set(id, read)
      return read.result
    }
    const status = createTaskStatus(readCold)
    readStatus = async (id, diagnostics = true) => {
      if (!diagnostics) return status.read(id, false)
      const subagentService = ctx.get("subagents") as Subagents | undefined
      const [snapshot, subagents] = await Promise.all([status.read(id), runningSubagents(subagentService, id, externalRuns, true)])
      const jobs = ctx.get("jobs") as Jobs | undefined
      return { ...snapshot, background: { subagents: subagents.map(backgroundIdentity), jobs: runningJobs(jobs, id).map(backgroundIdentity) } }
    }
    const liveAgent = (id: string) => ctx.agents.list().find(item => item.id === id)
    const idleInbox = (agent: SessionAgent) => !agent.inbox.nextTurn.length && !agent.inbox.nextStep.length
    const liveTask = (agent: SessionAgent, sessionId: string, workspacePath: string) =>
      !unavailable.has(agent) && agent.session.header.id === sessionId && agent.session.header.cwd === workspacePath
    async function activeChildren(agent: SessionAgent, service: Subagents | undefined, tolerateFailure: boolean) {
      const children = await runningSubagents(service, agent.id, externalRuns, tolerateFailure)
      return children.filter(child => !interrupted.has(child.id))
    }
    function stopJob(jobs: Jobs, id: string, owner: string) {
      // DSH tool-jobs treats a settlement that released a live wait as already
      // delivered, so only the job we kill loses its automatic notice. A wait
      // does not consume its output. Install it before kill can settle the job.
      const waiter = new AbortController()
      stoppedJobWaits.add(waiter)
      try {
        void jobs.wait(id, stoppedJobWaitLimit, owner, waiter.signal).catch(error => {
          if (live && !waiter.signal.aborted) console.warn("Bureau could not observe a stopped job", { id, owner }, error)
        }).finally(() => { stoppedJobWaits.delete(waiter) })
        const outcome = jobs.kill(id, owner, "User stopped task")
        if (outcome !== "requested") waiter.abort()
        return outcome
      } catch (error) {
        stoppedJobWaits.delete(waiter)
        waiter.abort()
        throw error
      }
    }
    taskHasWork = async ({ sessionId, workspacePath }) => {
      const agent = liveAgent(sessionId)
      if (!agent || !liveTask(agent, sessionId, workspacePath)) return false
      if ((agent.status === "running" && !cancelled.has(agent)) || !idleInbox(agent)) return true
      const jobs = ctx.get("jobs") as Jobs | undefined
      try { if (runningJobs(jobs, sessionId).length) return true } catch { /* still check subagents */ }
      const subagents = ctx.get("subagents") as Subagents | undefined
      return (await activeChildren(agent, subagents, true)).length > 0
    }
    stopTask = async ({ sessionId, workspacePath }) => {
      const agent = liveAgent(sessionId)
      if (!agent) return { stopped: false }
      if (!liveTask(agent, sessionId, workspacePath))
        return { stopped: false, unavailable: true }
      let stopped = false
      let failed = false
      const running = agent.status === "running" && !cancelled.has(agent)
      let active = running || !idleInbox(agent)
      if (active) {
        try {
          if (running) cancelled.add(agent)
          agent.cancel({ kind: "user" }, { keepInbox: false }); stopped = true
        }
        catch { cancelled.delete(agent); failed = true }
      }
      try {
        const jobs = ctx.get("jobs") as Jobs | undefined
        for (const job of runningJobs(jobs, sessionId)) {
          active = true
          try { if (stopJob(jobs!, job.id, sessionId) === "requested") stopped = true }
          catch { failed = true }
        }
      } catch { failed = true }
      try {
        const service = ctx.get("subagents") as Subagents | undefined
        for (const child of await activeChildren(agent, service, false)) {
          active = true
          try {
            interrupted.set(child.id, { owner: agent, parent: liveAgent(child.parentId ?? agent.id) })
            service!.interrupt(child.id, { kind: "user" }); stopped = true
          } catch { interrupted.delete(child.id); failed = true }
        }
      } catch { failed = true }
      return { stopped, active, unavailable: failed }
    }
    stopCoordinator = id => {
      const agent = liveAgent(id)
      if (!agent) return "idle"
      if (unavailable.has(agent) || agent.session.header.id !== id) return "unavailable"
      if (agent.status !== "running" || cancelled.has(agent)) return "idle"
      try {
        cancelled.add(agent)
        agent.cancel({ kind: "user" }, { keepInbox: true })
        return "stopped"
      } catch { cancelled.delete(agent); return "unavailable" }
    }
    readWakeReceipt = async (id, sessionId) => {
      if (handedOff.get(id) === sessionId) return true
      const agent = ctx.agents.list().find(item => item.id === sessionId && item.session.header.id === sessionId && !unavailable.has(item))
      if (agent) return hasWakeReceipt(await agent.session.readEvents().catch(() => []), id)

      // An unacknowledged claim can survive the process. The read-only DSH
      // query replays the whole cold log, so only ambiguous claims reach it.
      // Cache confirmed reads; readCold owns the shared failure cooldown.
      const key = JSON.stringify([sessionId, id])
      const now = Date.now()
      const previous = coldReceipts.get(key)
      if (previous && previous.until > now) return previous.result
      coldReceipts.delete(key)
      if (coldReceipts.size >= 256) coldReceipts.delete(coldReceipts.keys().next().value!)
      const receipt = { until: Infinity, result: readCold(sessionId)
        .then(events => {
          receipt.until = Date.now() + 15_000
          return hasWakeReceipt(events, id)
        }, () => {
          if (coldReceipts.get(key) === receipt) coldReceipts.delete(key)
          return false
        }) }
      coldReceipts.set(key, receipt)
      return receipt.result
    }
    const detach = (agent: SessionAgent) => {
      unavailable.add(agent)
      const roomId = tasks.get(agent.session)?.roomId
      tasks.delete(agent.session)
      rounds.delete(agent.session)
      status.remove(agent.id, agent)
      if (live && roomId) memberStatusChanged?.(roomId)
      const dispose = attached.get(agent)
      attached.delete(agent)
      dispose?.room(); dispose?.member()
    }
    releaseSession = id => {
      status.remove(id)
      for (const [agent, release] of attached) if (agent.id === id) {
        tasks.delete(agent.session)
        rounds.delete(agent.session)
        release.room()
      }
    }
    function attach(agent: SessionAgent) {
      if (!live || unavailable.has(agent)) return Promise.resolve(false)
      if (attached.has(agent)) return Promise.resolve(true)
      const pending = attaching.get(agent)
      if (pending) return pending
      pendingScopes.set(agent.session, agent)
      const task = (async () => {
        const rooms = await openRooms()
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
        tasks.set(agent.session, { rooms, roomId: binding.roomId, employeeId: binding.employeeId })
        status.add(agent)
        if (agent.status === "running") memberStatusChanged?.(binding.roomId)
        return true
      })().finally(() => {
        attaching.delete(agent)
        if (pendingScopes.get(agent.session) === agent) pendingScopes.delete(agent.session)
      })
      attaching.set(agent, task)
      return task
    }

    async function openTask(rooms: Awaited<ReturnType<Bureau["rooms"]>>, roomId: string, employeeId: string, workspacePath: string) {
      const matches = (agent: SessionAgent, id: string) => live && !unavailable.has(agent) &&
        agent.id === id && agent.session.header.id === id && agent.session.header.cwd === workspacePath
      const bound = await rooms.taskSessionFor(roomId, employeeId)
      if (bound) {
        const resolved = await ctx.sessionController.resolveAgent(bound.sessionId)
        if ("agent" in resolved) {
          const { agent } = resolved
          if (!live || unavailable.has(agent) || agent.id !== bound.sessionId || agent.session.header.id !== bound.sessionId)
            throw new Error("Task session unavailable")
          if (agent.session.header.cwd === workspacePath) {
            if (!await attach(agent)) throw new Error("Task session unavailable")
            return agent
          }
          // A session scoped to another workspace cannot serve this room.
        } else {
          const code = (resolved.error as { code?: string } | null)?.code
          if (code === "gateway/internal") {
            // The controller flattens persistence corruption and temporary setup errors
            // into the same response. Confirm native loss without trying to attach again.
            try { await ctx.sessionQuery.readSession(bound.sessionId) }
            catch (error) {
              if (!isConfirmedNativeLoss(error)) throw error
              return createTask(bound.sessionId)
            }
          }
          if (code !== "session/not-found") throw new Error("Task session unavailable")
        }
      }
      return createTask(bound?.sessionId)

      async function createTask(replaces?: string) {
        const workspace = ctx.workspaceRegistry.list().find(item => item.path === workspacePath)
        if (!live || !workspace || !await rooms.canDispatch(roomId, employeeId)) throw new Error("Task session unavailable")
        const sessionId = `session-${randomUUID()}`
        const created = await ctx.sessionController.create({ workspaceId: workspace.id, sessionId })
        if (created.sessionId !== sessionId || !created.agentPreset || !live) throw new Error("Task session unavailable")
        const resolved = await ctx.sessionController.resolveAgent(sessionId)
        if (!("agent" in resolved) || !matches(resolved.agent, sessionId)) throw new Error("Task session unavailable")
        await rooms.bindRoomSession(roomId, employeeId, sessionId, replaces)
        if (!await attach(resolved.agent)) throw new Error("Task session unavailable")
        return resolved.agent
      }
    }

    async function drain(roomId: string, target: string): Promise<Result> {
      const rooms = await bureau.rooms()
      const { wakes } = rooms
      const employeeId = target === "coordinator" ? undefined : target
      const restoreFailure = employeeId === undefined ? "wake_failed" : "session_unavailable"
      if (!live) return "session_unavailable"
      const initialWake = wakes.next(roomId, target)
      if (!initialWake) return
      if (!await rooms.canDispatchWake(roomId, target)) return "skipped"
      if (!wakes.next(roomId, target)) return "skipped"
      const { room } = await rooms.details(roomId)
      let agent: SessionAgent
      let sessionId = room.ownerSessionId
      try {
        if (!live) return "session_unavailable"
        if (employeeId !== undefined) {
          agent = await openTask(rooms, room.id, employeeId, room.workspacePath)
          sessionId = agent.id
        } else {
          // The owner is already known even if native resolution fails. Associate
          // the pending wake so this owner's next turn boundary can recover it.
          wakes.bind(roomId, target, sessionId)
          if (!(await coordinators.read()).some(binding => binding.sessionId === sessionId)) throw new Error("Owner unavailable")
          const resolved = await ctx.sessionController.resolveAgent(sessionId)
          if (!("agent" in resolved) || resolved.agent.id !== sessionId) throw new Error("Owner unavailable")
          agent = resolved.agent
        }
      } catch {
        if (!live) return restoreFailure
        if (!await rooms.canDispatchWake(roomId, target)) return "skipped"
        const pending = wakes.next(roomId, target)
        if (!pending) return "skipped"
        if (pending.id !== initialWake.id) return drain(roomId, target)
        if (employeeId !== undefined && live && !await rooms.notifyTaskError(roomId, employeeId, "session_unavailable", pending.id)) {
          const current = wakes.next(roomId, target)
          if (!current) return "skipped"
          if (current.id !== pending.id) return drain(roomId, target)
        }
        return restoreFailure
      }
      while (live) {
        const overrides = await labels.read()
        if (!await rooms.canDispatchWake(roomId, target)) return "skipped"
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
        if (received) handedOff.set(batch.id, sessionId)
        if (!received) {
          const handoff = await rooms.dispatchWake(roomId, target, () => {
            if (!live) return "session_unavailable"
            if (unavailable.has(agent)) return restoreFailure
            if (agent.status === "running") return "deferred"
            // An unclaimed batch may have merged new intents while we waited
            // for the room mutation queue; render the version being claimed.
            const current = wakes.next(roomId, target)
            if (current?.id !== batch.id || current.sessionId !== sessionId) return "retry"
            const names = { ...defaultLabels.zh, ...overrides }
            const sender = current.senderName ?? (current.senderKind === "coordinator" ? names.coordinator : "用户")
            const regular = current.reason === "stopped" ? undefined :
              current.reason === "silent" ? silentText(language?.(), overrides).wake(sender, room.title, room.id, !!current.multipleSilent) :
              `${sender}在${names.room}「${room.title}」${{ mention: "点名了你", report: `发来${names.report}`, user: "发了消息", error: "遇到了任务错误" }[current.reason]}。请用 bureau_read_room 读取任务群（roomId: ${room.id}）。`
            const text = current.hasStopped ? stoppedWakeText(language?.(), overrides, room, regular) : regular!
            wakes.claim(batch.id)
            // followup can start the driver synchronously. The exact ID must be
            // available before the claim, and survive native enqueue + restart.
            if (employeeId !== undefined) rooms.taskWakeOrigins.remember(batch.id, sessionId)
            agent.followup({ id: batch.id, role: "user", source: { kind: "user" }, content: [{ type: "text", text }] })
            handedOff.set(batch.id, sessionId)
            return "sent"
          })
          if (handoff === undefined) return "skipped"
          if (handoff === "deferred") return
          if (handoff === "retry") continue
          if (handoff !== "sent") return handoff
        }
        // A handed-off batch is no longer pending, even before the flush completes.
        if (live && employeeId !== undefined) memberStatusChanged?.(roomId)
        if (!await ctx.sessions.flush(agent.session)) throw new Error("DSH session has no durability listener")
        if (live) { wakes.acknowledge(batch.id); handedOff.delete(batch.id); rooms.clearWakeWarning(roomId, target) }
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

    const attachOnLifecycle = (agent: SessionAgent) => attach(agent).catch(() => {
      if (live) console.error("Bureau could not restore a task session scope", { sessionId: agent.id })
    })
    ctx.on("agent/created", async ({ agent }) => { await attachOnLifecycle(agent); return undefined })
    ctx.on("agent/disposed", ({ agent }) => {
      for (const [id, { owner }] of interrupted) if (owner === agent) interrupted.delete(id)
      detach(agent)
    })
    ctx.on("subagent/start", ({ runId, parentSessionId, id, local }) => {
      interrupted.delete(id)
      if (live && !local) externalRuns.set(runId, { runId, parentSessionId, id, local })
      if (live) {
        const parent = liveAgent(parentSessionId)
        const roomId = parent && provenanceTask(parent.session)?.roomId
        if (roomId) memberStatusChanged?.(roomId)
      }
    })
    ctx.on("subagent/end", ({ runId, parentSessionId, id }) => {
      externalRuns.delete(runId)
      const parent = interrupted.get(id)?.parent
      if (parent && idleNotice.get(parent) === id) idleNotice.delete(parent)
      interrupted.delete(id)
      if (live) {
        const liveParent = liveAgent(parentSessionId)
        const roomId = liveParent && provenanceTask(liveParent.session)?.roomId
        if (roomId) memberStatusChanged?.(roomId)
      }
    })
    const recoverSoon = (sessionId: string) => {
      void recover(sessionId).catch(error => { if (live) console.error("Bureau deferred wake failed", { sessionId }, error) })
    }
    ctx.on("agent/inbox/inserted", ({ agent, message }) => {
      if (!live) return
      const source = message.source
      if (source?.kind !== "subagent-settled" || source.form !== "notice" || !source.senderSessionId ||
        interrupted.get(source.senderSessionId)?.parent !== agent) {
        // A reentrant insertion may have its own wake. The Host does not
        // expose wake intent here, so defer to any newly arriving input.
        idleNotice.delete(agent)
        return
      }
      // rc.4 sends the waking notice before publishing subagent/end, even
      // when the child's Session has already left the descendant catalog.
      const child = source.senderSessionId
      if (agent.status === "idle") idleNotice.set(agent, child)
      // Arm before removal, which can synchronously notify other listeners.
      if (!agent.inbox.remove(message.id) && idleNotice.get(agent) === child) idleNotice.delete(agent)
    })
    ctx.on("agent/inbox/claimed", ({ agent, message, turn }) => {
      if (!live || unavailable.has(agent) || agent.id !== agent.session.header.id) return
      const task = provenanceTask(agent.session)
      const round = rounds.get(agent.session)
      if (task && round?.turn === turn && !round.started)
        task.rooms.taskWakeOrigins.claim(agent.id, turn, message.id, round.signal)
    })
    ctx.on("agent/inbox/discarded", ({ agent, message }) => {
      if (live && !unavailable.has(agent)) provenanceTask(agent.session)?.rooms.taskWakeOrigins.forget(message.id, agent.id)
    })
    // The turn boundary itself may precede driver quiescence; idle is the final gate.
    ctx.on("session/event", (session, event) => {
      if (!live) return
      status.update(session, event)
      const attached = tasks.get(session)
      if (attached && (event.type === "turn/start" || event.type === "turn/end" || event.type === "approval/asked" || event.type === "approval/decided" ||
        event.type === "job/registered" || event.type === "job/settled" || event.type === "agent/inbox/spliced"))
        memberStatusChanged?.(attached.roomId)
      if (event.type !== "turn/start" && event.type !== "step/start" && event.type !== "turn/end") return
      const task = attached ?? provenanceTask(session)
      const data = event.data as { turn?: number; reason?: { kind?: string } } | null
      const turn = data?.turn
      if (event.type === "turn/start" && task && typeof turn === "number" && Number.isSafeInteger(turn)) {
        task.rooms.taskStarted(session.header.id)
        task.rooms.taskWakeOrigins.start(session.header.id)
        rounds.set(session, { turn, started: false, signal: task.rooms.taskSignal(task.roomId, task.employeeId) })
      }
      const round = rounds.get(session)
      if (event.type === "step/start" && task && typeof turn === "number" && Number.isSafeInteger(turn)) {
        if (round?.turn === turn) round.started = true
        task.rooms.taskWakeOrigins.step(session.header.id, turn)
      }
      if (event.type !== "turn/end") return
      const sessionId = session.header.id
      rounds.delete(session)
      const claimed = task && typeof turn === "number" && Number.isSafeInteger(turn) && task.rooms.taskWakeOrigins.end(sessionId, turn)
      if (task && claimed) {
        const outcome = data?.reason?.kind
        // Errors and stops can return an unopened claim to the native inbox;
        // a completed or blocked turn cannot, even when no model step opened.
        if (outcome === "completed" || outcome === "blocked") task.rooms.taskWakeOrigins.forget(claimed.wakeId, sessionId)
        if (outcome === "completed" && task.rooms.taskSignal(task.roomId, task.employeeId) === claimed.signal) {
          void labels.read().then(overrides => {
            if (!live) return
            return task.rooms.notifyTaskSilence(sessionId, task.roomId, task.employeeId, silentText(language?.(), overrides).message)
          }).catch(() => { if (live) console.error("Bureau could not record a silent task turn", { sessionId }) })
        }
      }
      void bureau.handleTurnEnd(sessionId, event.data)
        .catch(() => { if (live) console.error("Bureau could not record task turn failure", { sessionId }) })
        .finally(() => recoverSoon(sessionId))
    })
    ctx.on("agent/status", ({ agent, status }) => {
      if (!live) return
      // Removing a waking message does not prevent an idle rc.4 Agent from
      // reserving a driver. Do not let that reservation claim parked input.
      if (status === "running" && idleNotice.delete(agent)) {
        cancelled.add(agent)
        agent.cancel({ kind: "user" }, { keepInbox: true })
      }
      const roomId = tasks.get(agent.session)?.roomId
      if (roomId) memberStatusChanged?.(roomId)
      if (status === "idle") { cancelled.delete(agent); recoverSoon(agent.id) }
    })
    ctx.effect(() => {
      void openRooms().then(async () => {
        if (!live) return
        await Promise.all(ctx.agents.list().map(attachOnLifecycle))
      })
        .then(() => recover())
        .catch(error => { if (live) console.error("Bureau could not restore task session scopes", error) })
      return () => {
        live = false
        deliver = undefined
        releaseSession = undefined
        readWakeReceipt = undefined
        readStatus = undefined
        stopTask = undefined
        taskHasWork = undefined
        stopCoordinator = undefined
        coldReads.clear()
        coldReceipts.clear()
        externalRuns.clear()
        interrupted.clear()
        for (const wait of stoppedJobWaits) wait.abort()
        stoppedJobWaits.clear()
        handedOff.clear()
        for (const agent of attached.keys()) detach(agent)
      }
    }, "bureau: task session lifecycle")
  })
  return {
    status: (id: string, diagnostics?: boolean) => readStatus?.(id, diagnostics) ?? Promise.resolve({ running: false }),
    stop: (target: TaskSessionIdentity) => stopTask?.(target) ?? Promise.resolve({ stopped: false, unavailable: true }),
    hasWork: (target: TaskSessionIdentity) => taskHasWork?.(target) ?? Promise.resolve(false),
    stopCoordinator: (id: string) => stopCoordinator?.(id) ?? "unavailable",
    wasWakeHandedOff: (wakeId: string, sessionId: string) => readWakeReceipt?.(wakeId, sessionId) ?? false,
    wake: ({ room, target }: RoomWake): Promise<Result> => deliver?.(room.id, target) ?? Promise.resolve("session_unavailable"),
    release: (id: string) => releaseSession?.(id),
  }
}
