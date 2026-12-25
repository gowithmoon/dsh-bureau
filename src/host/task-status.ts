import type { MemberBackground, MemberDiagnostics } from "../shared/member-status.js"

export interface NativeEvent { type: string; data: unknown; time?: number; seq?: number }
interface StatusSession {
  header: { id: string }
  readonly seq: number
  readEvents(from?: number, to?: number): Promise<readonly NativeEvent[]>
}
interface StatusAgent { readonly status: "idle" | "running"; session: StatusSession }
interface PendingApproval { toolName: string; askedAt: number }
export interface TaskStatus extends MemberDiagnostics {
  running: boolean
  stopped?: true
  startedAt?: number
  pendingApproval?: PendingApproval
  background?: MemberBackground
}
type ActiveCall = Omit<NonNullable<MemberDiagnostics["activeTool"]>, "runningMs"> & { at: number }

function prefix(text: string, limit: number) {
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, ""), truncated: true }
}

function output(content: unknown, at: number): MemberDiagnostics["lastOutput"] {
  if (!Array.isArray(content)) return
  const limit = 2000
  let text = ""
  for (const block of content) {
    if (block?.type !== "text" || typeof block.text !== "string" || !block.text) continue
    if (text) text += "\n"
    text += block.text.slice(0, limit + 1 - text.length)
    if (text.length > limit) break
  }
  if (text) return { ...prefix(text, limit), at }
}

function outcome(kind: unknown): NonNullable<MemberDiagnostics["lastTurn"]>["outcome"] {
  if (kind === "completed" || kind === "error") return kind
  return kind === "aborted" ? "stopped" : "other"
}

function projection() {
  let startedAt: number | undefined
  let turnOpen = false
  let lastActivity: MemberDiagnostics["lastActivity"]
  let lastOutput: MemberDiagnostics["lastOutput"]
  let lastTurn: MemberDiagnostics["lastTurn"]
  const approvals = new Map<string, PendingApproval>()
  const calls = new Map<string, ActiveCall>()
  return {
    apply(event: NativeEvent) {
      if (event.type === "turn/start" || event.type === "turn/end") {
        turnOpen = event.type === "turn/start"
        startedAt = turnOpen ? event.time : undefined
        if (turnOpen) {
          lastActivity = undefined
          lastOutput = undefined
        } else if (typeof event.time === "number") {
          const data = event.data as { reason?: { kind?: unknown } } | null
          lastTurn = { endedAt: event.time, outcome: outcome(data?.reason?.kind) }
        }
        approvals.clear()
        calls.clear()
        return
      }
      const { type, time: at } = event
      const data = event.data as { id?: unknown; toolName?: unknown; callId?: unknown; name?: unknown;
        arguments?: unknown; message?: { toolCallId?: unknown; content?: unknown } } | null
      if (type === "tool/result" && typeof data?.message?.toolCallId === "string") calls.delete(data.message.toolCallId)
      if (type === "approval/decided" && typeof data?.id === "string") approvals.delete(data.id)
      if (typeof at !== "number") return
      switch (type) {
        case "step/start":
        case "assistant/attempt":
        case "assistant/message":
          lastActivity = { at, kind: "model" }
          if (type === "assistant/message") lastOutput = output(data?.message?.content, at) ?? lastOutput
          break
        case "tool/call": {
          lastActivity = { at, kind: "tool_call" }
          if (!turnOpen || typeof data?.callId !== "string" || typeof data.name !== "string" || typeof data.arguments !== "string") break
          const { text, truncated } = prefix(data.arguments, 500)
          calls.set(data.callId, { name: data.name, arguments: text, argumentsTruncated: truncated, at })
          break
        }
        case "tool/result":
          lastActivity = { at, kind: "tool_result" }
          lastOutput = output(data?.message?.content, at) ?? lastOutput
          break
        case "approval/asked":
        case "approval/decided":
          lastActivity = { at, kind: "approval" }
          if (type === "approval/asked" && typeof data?.id === "string" && typeof data.toolName === "string")
            approvals.set(data.id, { toolName: data.toolName, askedAt: at })
          break
      }
    },
    read(running: boolean, diagnostics: boolean): TaskStatus {
      const base = { running, ...(running && { startedAt, pendingApproval: approvals.values().next().value }),
        ...(!running && lastTurn?.outcome === "stopped" && { stopped: true as const }) }
      if (!diagnostics) return base
      const active = running ? Array.from(calls.values()).at(-1) : undefined
      if (!active) return { ...base, lastActivity, lastOutput, lastTurn }
      const { at, ...tool } = active
      return { ...base, lastActivity, lastOutput, lastTurn, activeTool: { ...tool, runningMs: Math.max(0, Date.now() - at) } }
    },
  }
}

// Find the last ended turn and any later turn. Replaying that tail preserves
// the previous outcome during a running turn without replaying older history.
function recentBoundary(events: readonly NativeEvent[], cursor: { ended: boolean }) {
  for (let i = events.length - 1; i >= 0; i--) {
    const { type } = events[i]!
    if (type === "turn/end") cursor.ended = true
    if (type === "turn/start" && cursor.ended) return i
  }
  return -1
}

async function liveTail(session: StatusSession, cutoff: number, emit: (event: NativeEvent) => void) {
  const pages: (readonly NativeEvent[])[] = []
  const cursor = { ended: false }
  for (let to = cutoff; to > 0;) {
    const from = Math.max(0, to - 128)
    const page = await session.readEvents(from, to)
    const boundary = recentBoundary(page, cursor)
    if (boundary >= 0) { pages.push(page.slice(boundary)); break }
    pages.push(page)
    to = from
  }
  for (const page of pages.reverse()) for (const event of page) emit(event)
}

export function createTaskStatus(readCold: (id: string) => Promise<readonly NativeEvent[]>) {
  type Snapshot = ReturnType<typeof projection>
  type Entry = { agent: StatusAgent; state: Snapshot; seed?: Promise<void>; buffered: NativeEvent[] }
  type Cold = Promise<Snapshot | undefined>
  const sessions = new Map<string, Entry>()
  const cold = new Map<string, Cold>()
  function readUnloaded(id: string) {
    const cached = cold.get(id)
    if (cached) return cached
    const entry: Cold = Promise.resolve().then(() => readCold(id)).then(events => {
      const state = projection()
      const boundary = recentBoundary(events, { ended: false })
      for (let i = Math.max(0, boundary); i < events.length; i++) state.apply(events[i]!)
      return state
    }).catch(() => {
      if (cold.get(id) === entry) cold.delete(id)
      return undefined
    })
    cold.set(id, entry)
    return entry
  }
  return {
    add(agent: StatusAgent) {
      const { session } = agent
      const id = session.header.id
      if (sessions.get(id)?.agent === agent) return
      cold.delete(id)
      const entry: Entry = { agent, state: projection(), buffered: [] }
      sessions.set(id, entry)
      const cutoff = session.seq
      if (!cutoff) return
      entry.seed = liveTail(session, cutoff, entry.state.apply).catch(() => {
        console.warn("Bureau could not read current task turn", { sessionId: id })
      }).finally(() => {
        for (const event of entry.buffered) if (event.seq === undefined || event.seq >= cutoff) entry.state.apply(event)
        entry.buffered = []
        entry.seed = undefined
      })
    },
    update(session: StatusSession, event: NativeEvent) {
      const entry = sessions.get(session.header.id)
      if (entry?.agent.session !== session) return
      if (entry.seed) entry.buffered.push(event)
      else entry.state.apply(event)
    },
    remove(id: string, agent?: StatusAgent) {
      const entry = sessions.get(id)
      if (!agent) { sessions.delete(id); cold.delete(id) }
      else if (entry?.agent === agent) {
        sessions.delete(id)
        cold.set(id, Promise.resolve(entry.seed).then(() => entry.state))
      }
    },
    async read(id: string, diagnostics = true): Promise<TaskStatus> {
      for (;;) {
        const entry = sessions.get(id)
        if (entry) {
          if (!diagnostics && entry.agent.status !== "running") return entry.state.read(false, false)
          await entry.seed
          if (sessions.get(id) !== entry) continue
          return entry.state.read(entry.agent.status === "running", diagnostics)
        }
        if (!diagnostics && !cold.has(id)) return { running: false }
        const pending = readUnloaded(id)
        const state = await pending
        if (sessions.has(id) || (cold.has(id) && cold.get(id) !== pending)) continue
        return state?.read(false, diagnostics) ?? { running: false }
      }
    },
  }
}
