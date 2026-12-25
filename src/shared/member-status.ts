export type MemberState = "not_started" | "idle" | "queued" | "working" | "awaiting_approval"

export interface MemberStatus {
  employeeId: string
  name: string
  disabled: boolean
  state: MemberState
  sessionId?: string
  queuedWakes: number
  turn?: { startedAt: number; runningMs: number }
  pendingApproval?: { toolName: string; askedAt: number }
}

export interface RoomMemberStatus { roomId: string; members: MemberStatus[] }
