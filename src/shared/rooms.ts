export const roomsPath = "/api/bureau/rooms"
export interface Room {
  id: string
  title: string
  workspacePath: string
  ownerSessionId: string
  participantIds: string[]
  archived: boolean
  createdAt: number
  updatedAt: number
}

export interface RoomDetails {
  room: Room
  participants: { id: string; name: string; title: string; departments: string[] }[]
}
