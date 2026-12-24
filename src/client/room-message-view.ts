import type { EmployeeView } from "../shared/directory.js"
import { planRoomWakes } from "../shared/room-rules.js"
import type { Room, RoomMessage } from "../shared/rooms.js"

interface DayGroup { key: string; day: "today" | "yesterday" | "date"; date?: string; messages: RoomMessage[] }

export function groupRoomMessages(messages: readonly RoomMessage[], language: string, now: Date): DayGroup[] {
  const dayKey = (date: Date) => date.toDateString()
  const today = dayKey(now)
  const previous = new Date(now)
  previous.setDate(now.getDate() - 1)
  const yesterday = dayKey(previous)
  const format = new Intl.DateTimeFormat(language, { dateStyle: "medium" })
  const groups = new Map<string, DayGroup>()
  for (const message of messages) {
    const key = dayKey(new Date(message.createdAt))
    let group = groups.get(key)
    if (!group) {
      const day = key === today ? "today" : key === yesterday ? "yesterday" : "date"
      group = { key, day, date: day === "date" ? format.format(message.createdAt) : undefined, messages: [] }
      groups.set(key, group)
    }
    group.messages.push(message)
  }
  return [...groups.values()]
}

export function splitRoomMentions(content: string, names: readonly string[]): { text: string; mention: boolean }[] {
  const alternatives = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  if (!alternatives.length) return [{ text: content, mention: false }]
  const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_@])@(?:${alternatives.join("|")})(?![\\p{L}\\p{M}\\p{N}_])`, "gu")
  const parts: { text: string; mention: boolean }[] = []
  let offset = 0
  for (const match of content.matchAll(pattern)) {
    if (match.index > offset) parts.push({ text: content.slice(offset, match.index), mention: false })
    parts.push({ text: match[0], mention: true })
    offset = match.index + match[0].length
  }
  if (offset < content.length) parts.push({ text: content.slice(offset), mention: false })
  return parts
}

export function previewRoomWake(room: Pick<Room, "archived" | "participantIds">, mentions: readonly string[],
  employees: readonly Pick<EmployeeView, "id" | "disabled">[] | undefined) {
  if (!employees && mentions.some(id => id !== "coordinator" && room.participantIds.includes(id))) return undefined
  const participants = employees?.filter(({ id }) => room.participantIds.includes(id)) ?? []
  const { targets, disabled } = planRoomWakes({ archived: room.archived, participants }, { senderKind: "user", kind: "text", mentions })
  return { targets: targets.map(({ target }) => target), disabled }
}
