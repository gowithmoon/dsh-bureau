/** Only the live session's current turn is needed to project member status. */
export interface NativeEvent { type: string; data: unknown; time?: number; seq?: number }
interface StatusSession {
  header: { id: string }
  readonly seq: number
  readEvents(from?: number, to?: number): Promise<readonly NativeEvent[]>
}
interface StatusAgent { readonly status: "idle" | "running"; session: StatusSession }
interface PendingApproval { toolName: string; askedAt: number }
export interface TaskStatus { running: boolean; startedAt?: number; pendingApproval?: PendingApproval }

function projection() {
  let startedAt: number | undefined
  const approvals = new Map<string, PendingApproval>()
  return {
    apply(event: NativeEvent) {
      if (event.type === "turn/start" || event.type === "turn/end") {
        startedAt = event.type === "turn/start" ? event.time : undefined
        approvals.clear()
        return
      }
      if (event.type !== "approval/asked" && event.type !== "approval/decided") return
      const data = event.data as { id?: unknown; toolName?: unknown } | null
      if (typeof data?.id !== "string") return
      if (event.type === "approval/decided") approvals.delete(data.id)
      else if (typeof data.toolName === "string" && typeof event.time === "number")
        approvals.set(data.id, { toolName: data.toolName, askedAt: event.time })
    },
    read: (): Omit<TaskStatus, "running"> => ({ startedAt, pendingApproval: approvals.values().next().value }),
  }
}

// DSH may already be running when Bureau is enabled. Read the existing turn
// backwards in pages, then fold in the committed events received during seeding.
async function liveTail(session: StatusSession, cutoff: number, emit: (event: NativeEvent) => void) {
  const pages: (readonly NativeEvent[])[] = []
  for (let to = cutoff; to > 0;) {
    const from = Math.max(0, to - 128)
    const page = await session.readEvents(from, to)
    const boundary = page.findLastIndex(event => event.type === "turn/start" || event.type === "turn/end")
    if (boundary >= 0) { pages.push(page.slice(boundary)); break }
    pages.push(page)
    to = from
  }
  for (const page of pages.reverse()) for (const event of page) emit(event)
}

export function createTaskStatus() {
  type Entry = { agent: StatusAgent; state: ReturnType<typeof projection>; seed?: Promise<void>; buffered: NativeEvent[] }
  const sessions = new Map<string, Entry>()
  return {
    add(agent: StatusAgent) {
      const { session } = agent
      const id = session.header.id
      if (sessions.get(id)?.agent === agent) return
      const entry: Entry = { agent, state: projection(), buffered: [] }
      sessions.set(id, entry)
      if (agent.status !== "running") return
      const cutoff = session.seq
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
      if (!agent || sessions.get(id)?.agent === agent) sessions.delete(id)
    },
    async read(id: string): Promise<TaskStatus> {
      const entry = sessions.get(id)
      if (entry?.agent.status !== "running") return { running: false }
      await entry.seed
      if (sessions.get(id) !== entry || entry.agent.status !== "running") return { running: false }
      return { running: true, ...entry.state.read() }
    },
  }
}
