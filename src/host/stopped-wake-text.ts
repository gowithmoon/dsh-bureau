import { defaultLabels, type Labels } from "../shared/coordinator.js"
import type { Room } from "../shared/rooms.js"
import type { BureauLanguage } from "./silent-text.js"

export function stoppedWakeText(language: BureauLanguage | undefined, overrides: Partial<Labels>, room: Pick<Room, "id" | "title">, regular?: string) {
  const zh = overrides.room ?? defaultLabels.zh.room
  const en = overrides.room ?? defaultLabels.en.room
  const chinese = `用户停止了${zh}「${room.title}」。不要再给这个${zh}派活；请检查被打断前正在处理的其他${zh}。`
  const english = `The user stopped the ${en} “${room.title}”. Do not assign more work to it. Check the other active rooms (${en}) you were handling before the interruption.`
  const text = language === "zh" ? chinese : language === "en" ? english : `${chinese}\n\n${english}`
  return `${text}\n\n${regular ?? `roomId: ${room.id}`}`
}
