import type { EmployeeView } from "../shared/directory.js"
import { planRoomWakes } from "../shared/room-rules.js"
import type { Room, RoomMessage } from "../shared/rooms.js"
import type { RoomMessageAuthorObservation } from "./room-message-request.js"

const mentionWord = "\\p{L}\\p{M}\\p{N}_"
const beforeMention = new RegExp(`[${mentionWord}@]$`, "u")
const afterMention = new RegExp(`^[${mentionWord}]`, "u")

export function roomMessageAuthor(message: Pick<RoomMessage, "senderEmployeeId" | "senderTitle" | "senderDeleted">,
  host: RoomMessageAuthorObservation | undefined,
  directory: { requestedAt: number; employee?: Pick<EmployeeView, "title"> } | undefined): { title?: string; deleted: boolean } {
  if (!message.senderEmployeeId) return { deleted: false }
  // Only a directory read started after the host response can supersede that author projection.
  if (directory && host && directory.requestedAt > host.receivedAt)
    return directory.employee ? { title: directory.employee.title, deleted: false } : { deleted: true }
  if (host?.deleted ?? message.senderDeleted) return { deleted: true }
  return { title: host?.title ?? message.senderTitle ?? directory?.employee?.title, deleted: false }
}

export function roomMentionQuery(text: string, caret: number) {
  const prefix = text.slice(0, caret)
  const start = prefix.lastIndexOf("@")
  if (start < 0 || beforeMention.test(prefix.slice(0, start))) return undefined
  const query = prefix.slice(start + 1)
  if (!/[\r\n]/u.test(query)) return { start, query }
}

export function hasRoomMentionBoundaries(text: string, start: number, end: number) {
  return !beforeMention.test(text.slice(0, start)) && !afterMention.test(text.slice(end))
}

export function splitRoomMentions({ content, mentions }: Pick<RoomMessage, "content" | "mentions">,
  people: ReadonlyMap<string, string>): { text: string; mention: boolean }[] {
  const mentioned = new Set(mentions.flatMap(id => { const name = people.get(id); return name ? [name] : [] }))
  if (!mentioned.size) return [{ text: content, mention: false }]
  const alternatives = [...new Set([...people.values()].filter(Boolean))].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const pattern = new RegExp(`(?<![${mentionWord}@])@(${alternatives.join("|")})(?![${mentionWord}])`, "gu")
  const matches = [...content.matchAll(pattern)].filter(match => mentioned.has(match[1]!))
  const occurrences = new Map<string, number>()
  for (const [name] of matches) occurrences.set(name, (occurrences.get(name) ?? 0) + 1)
  const parts: { text: string; mention: boolean }[] = []
  let offset = 0
  for (const match of matches) {
    // Stored IDs do not identify which occurrence was selected when identical text repeats.
    if (occurrences.get(match[0]) !== 1) continue
    if (match.index > offset) parts.push({ text: content.slice(offset, match.index), mention: false })
    parts.push({ text: match[0], mention: true })
    offset = match.index + match[0].length
  }
  if (offset < content.length || !parts.length) parts.push({ text: content.slice(offset), mention: false })
  return parts
}

export function previewRoomWake(room: Pick<Room, "archived" | "participantIds">, mentions: readonly string[],
  employees: readonly Pick<EmployeeView, "id" | "disabled">[] | undefined) {
  if (!employees && mentions.some(id => id !== "coordinator" && room.participantIds.includes(id))) return undefined
  const participants = employees?.filter(({ id }) => room.participantIds.includes(id)) ?? []
  const { targets, disabled } = planRoomWakes({ archived: room.archived, participants }, { senderKind: "user", kind: "text", mentions })
  return { targets: targets.map(({ target }) => target), disabled }
}
