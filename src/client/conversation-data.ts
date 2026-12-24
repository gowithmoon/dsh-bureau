import type { Conversation } from "../shared/coordinator.js"
import { roomsPath, type RoomListItem } from "../shared/rooms.js"
import { coordinatorRequest } from "./coordinator-request.js"

export function conversationTitle({ title, workspace }: Pick<Conversation, "title" | "workspace">, created: string) {
  return title || `${workspace.name || workspace.path} · ${created}`
}

export function groupConversationRooms(rooms: readonly RoomListItem[]) {
  const grouped = new Map<string, RoomListItem[]>()
  for (const room of rooms) {
    const owned = grouped.get(room.ownerSessionId)
    if (owned) owned.push(room)
    else grouped.set(room.ownerSessionId, [room])
  }
  return grouped
}

export async function loadConversationRooms(signal: AbortSignal): Promise<RoomListItem[]> {
  const url = new URL(roomsPath, document.baseURI)
  url.searchParams.set("includeArchived", "true")
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store" })
  if (!response.ok) throw new Error("Room request failed")
  return response.json()
}

export async function createConversation(cwd: string, signal: AbortSignal): Promise<string> {
  const { sessionId } = await coordinatorRequest<{ sessionId: string }>(signal, { action: "create", cwd })
  return sessionId
}

export async function openConversation(sessionId: string, signal: AbortSignal,
  open: (id: string, signal: AbortSignal) => Promise<void>): Promise<void> {
  signal.throwIfAborted()
  await coordinatorRequest(signal, { action: "open", sessionId })
  signal.throwIfAborted()
  let onAbort!: () => void
  const aborted = new Promise<never>((_resolve, reject) => { onAbort = () => reject(signal.reason) })
  signal.addEventListener("abort", onAbort, { once: true })
  try {
    await Promise.race([open(sessionId, signal), aborted])
    signal.throwIfAborted()
  } finally { signal.removeEventListener("abort", onAbort) }
}
