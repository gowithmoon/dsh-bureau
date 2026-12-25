import type { Labels } from "../shared/coordinator.js"

export type BureauLanguage = "en" | "zh"

export function silentText(language: BureauLanguage, { room, report }: Labels) {
  return language === "en" ? {
    message: (name: string) => `${name} finished the turn without a ${report}.`,
    wake: (name: string, title: string, roomId: string) =>
      `${name} finished the turn in ${room} “${title}” without a ${report}. Use bureau_read_room to read the ${room} (roomId: ${roomId}).`,
  } : {
    message: (name: string) => `${name}本轮结束但没有${report}。`,
    wake: (name: string, title: string, roomId: string) =>
      `${name}在${room}「${title}」本轮结束但没有${report}。请用 bureau_read_room 读取${room}（roomId: ${roomId}）。`,
  }
}
