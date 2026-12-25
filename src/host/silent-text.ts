import { defaultLabels, type Labels } from "../shared/coordinator.js"

export type BureauLanguage = "en" | "zh"

export function silentText(language: BureauLanguage | undefined, overrides: Partial<Labels>) {
  const zh = { ...defaultLabels.zh, ...overrides }
  const en = { ...defaultLabels.en, ...overrides }
  const localized = (chinese: string, english: string) => language === "zh" ? chinese : language === "en" ? english : `${chinese} ${english}`
  return {
    message: (name: string) => localized(`${name}本轮结束但没有${zh.report}。`, `${name} finished the turn without a ${en.report}.`),
    wake: (name: string, title: string, roomId: string, multiple = false) => {
      const chinese = `${multiple ? `${zh.room}「${title}」有多个回合结束` : `${name}在${zh.room}「${title}」本轮结束`}但没有${zh.report}。`
      const english = `${multiple ? "Multiple turns finished" : `${name} finished the turn`} in ${en.room} “${title}” without a ${en.report}.`
      if (language === "zh") return `${chinese}请用 bureau_read_room 读取${zh.room}（roomId: ${roomId}）。`
      if (language === "en") return `${english} Use bureau_read_room to read the ${en.room} (roomId: ${roomId}).`
      return `${chinese} ${english} 读取 / Read: bureau_read_room (roomId: ${roomId}).`
    },
  }
}
