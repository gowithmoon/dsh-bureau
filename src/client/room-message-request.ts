import { roomsPath, type MessagePage, type RoomMessage } from "../shared/rooms.js"

export interface RoomMessageAuthorObservation { receivedAt: number; title?: string; deleted?: boolean }
export interface RoomMessageHistory {
  messages: RoomMessage[]; older: boolean; authors?: ReadonlyMap<string, RoomMessageAuthorObservation>
}

export async function readRoomMessagePage(roomId: string, signal: AbortSignal, boundary?: { beforeSeq: number } | { afterSeq: number }): Promise<MessagePage> {
  const url = new URL(roomsPath, document.baseURI)
  url.searchParams.set("id", roomId)
  url.searchParams.set("view", "messages")
  if (boundary) for (const [key, seq] of Object.entries(boundary)) url.searchParams.set(key, String(seq))
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store" })
  if (!response.ok) throw new Error("Message request failed")
  return response.json()
}

export async function readRoomMessageUpdates(roomId: string, signal: AbortSignal, history?: RoomMessageHistory): Promise<MessagePage> {
  if (!history) return readRoomMessagePage(roomId, signal)

  const messages: RoomMessage[] = []
  let afterSeq = history.messages.at(-1)?.seq ?? 0
  for (;;) {
    signal.throwIfAborted()
    const page = await readRoomMessagePage(roomId, signal, { afterSeq })
    messages.push(...page.messages)
    if (!page.hasMore) return { ...page, messages }
    if (page.nextAfterSeq <= afterSeq) throw new Error("Message cursor did not advance")
    afterSeq = page.nextAfterSeq
  }
}

export function mergeRoomMessagePage(history: RoomMessageHistory | undefined, page: MessagePage,
  direction: "append" | "prepend", receivedAt = performance.now()): RoomMessageHistory {
  let authors: Map<string, RoomMessageAuthorObservation> | undefined
  for (const message of page.messages) {
    if (!message.senderEmployeeId || message.senderDeleted === undefined) continue
    authors ??= new Map(history?.authors)
    authors.set(message.senderEmployeeId, { receivedAt, title: message.senderTitle, deleted: message.senderDeleted })
  }
  const context = authors || history?.authors ? { authors: authors ?? history?.authors } : undefined
  if (!history) return { messages: page.messages, older: page.hasMore, ...context }
  const prepend = direction === "prepend"
  const upper = prepend ? history.messages[0]?.seq ?? Infinity : Infinity
  let lower = prepend ? 0 : history.messages.at(-1)?.seq ?? 0
  const incoming = page.messages.filter(message => {
    if (message.seq <= lower || message.seq >= upper) return false
    lower = message.seq
    return true
  })
  const older = prepend ? page.hasMore : history.older
  if (!incoming.length && older === history.older) return authors ? { ...history, authors } : history
  return { messages: prepend ? [...incoming, ...history.messages] : [...history.messages, ...incoming], older, ...context }
}
