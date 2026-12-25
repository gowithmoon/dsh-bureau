export const memberStates = ["not_started", "idle", "queued", "working", "awaiting_approval"] as const
export type MemberState = typeof memberStates[number]

export interface MemberDiagnostics {
  lastActivity?: { at: number; kind: "model" | "tool_call" | "tool_result" | "approval" }
  activeTool?: { name: string; arguments: string; argumentsTruncated: boolean; runningMs: number }
  lastOutput?: { text: string; truncated: boolean; at: number }
  lastTurn?: { endedAt: number; outcome: "completed" | "error" | "stopped" | "other" }
}

export interface MemberBackground {
  jobs: { id: string; label?: string }[]
  subagents: { id: string; label?: string }[]
}

export interface MemberStatus extends MemberDiagnostics {
  employeeId: string
  name: string
  disabled: boolean
  state: MemberState
  sessionId?: string
  queuedWakes: number
  stopped?: true
  turn?: { startedAt: number; runningMs: number }
  pendingApproval?: { toolName: string; askedAt: number }
  background: MemberBackground
}

export interface RoomMemberStatus { roomId: string; members: MemberStatus[] }
