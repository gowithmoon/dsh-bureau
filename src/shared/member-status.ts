export const memberStates = ["not_started", "idle", "queued", "working", "awaiting_approval"] as const
export type MemberState = typeof memberStates[number]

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
