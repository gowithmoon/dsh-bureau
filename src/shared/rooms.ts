import type { MemberStatus } from "./member-status.js"

export const roomsPath = "/api/bureau/rooms"
export const roomEventsPath = `${roomsPath}/events`
export const sessionProgressPath = `${roomsPath}/session-progress`
export const maxMessageChars = 32_000
export interface Room {
  id: string
  title: string
  workspacePath: string
  ownerSessionId: string
  participantIds: string[]
  archived: boolean
  createdAt: number
  updatedAt: number
  lastMessageAt?: number
}

export interface RoomListItem extends Room {
  progressSummary: {
    current: Pick<ProgressCard["steps"][number], "title" | "status">
    counts: Record<ProgressStatus, number>
    total: number
    updatedAt: number
  } | null
}

export interface RoomDetails {
  room: Room
  participants: { id: string; name: string; title: string; departments: string[]; color?: string }[]
  progress: ProgressCard | null
  wakeWarnings?: { target: string; code: WakeWarning }[]
}

export type RoomMemberSummary = Pick<MemberStatus, "employeeId" | "sessionId" | "disabled" | "state" | "queuedWakes" | "stopped"> & {
  startedAt?: number
  pendingApprovalToolName?: string
  pendingApprovalAskedAt?: number
}
export type WebRoomDetails = RoomDetails & { memberStatus: RoomMemberSummary[]; stoppable: boolean }
export type WebRoomListItem = RoomListItem & { hasPendingApproval: boolean }

export type StopMemberResult = "stopped" | "nothing_to_stop" | "unavailable"
export interface StopRoomResult {
  stopped: boolean
  members: { employeeId: string; result: StopMemberResult }[]
  coordinator: "stopped" | "idle" | "unavailable"
  coordinatorWoken: boolean
}

export type WakeWarning = "wake_failed" | "session_unavailable"
export const progressStatuses = ["pending", "running", "done", "blocked", "failed"] as const
export type ProgressStatus = typeof progressStatuses[number]
export interface ProgressCard {
  roomId: string; updatedAt: number
  steps: { title: string; status: ProgressStatus; detail?: string }[]
}
export interface SessionProgress {
  kind: "coordinator" | "task" | "direct" | "unrelated"
  rooms: { id: string; title: string; progress: ProgressCard | null }[]
}

export interface RoomMessage {
  id: string; seq: number; createdAt: number
  senderKind: "user" | "coordinator" | "employee" | "system"
  senderEmployeeId?: string; senderName?: string; senderTitle?: string; senderDeleted?: boolean
  kind: "text" | "report" | "system" | "error"
  notice?: "silent"
  content: string; mentions: string[]
}
export interface MessagePage { messages: RoomMessage[]; nextAfterSeq: number; hasMore: boolean }
