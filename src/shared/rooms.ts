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

export interface RoomDetails {
  room: Room
  participants: { id: string; name: string; title: string; departments: string[] }[]
  progress: ProgressCard | null
  wakeWarnings?: { target: string; code: WakeWarning }[]
}
export type WakeWarning = "wake_failed" | "session_unavailable"
export const progressStatuses = ["pending", "running", "done", "blocked", "failed"] as const
export interface ProgressCard {
  roomId: string; updatedAt: number
  steps: { title: string; status: typeof progressStatuses[number]; detail?: string }[]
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
  content: string; mentions: string[]
}
export interface MessagePage { messages: RoomMessage[]; nextAfterSeq: number; hasMore: boolean }
