import type { RoomMessage } from "./rooms.js"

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
