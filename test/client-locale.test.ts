import { describe, expect, it } from "vitest"
import panelEn from "../locale/en.json" with { type: "json" }
import panelZh from "../locale/zh.json" with { type: "json" }
import directoryEn from "../src/client/directory.en.json" with { type: "json" }
import directoryZh from "../src/client/directory.zh.json" with { type: "json" }
import { translator } from "../src/client/directory-locale.js"
import manifest from "../package.json" with { type: "json" }
import { defaultLabels } from "../src/shared/coordinator.js"

const catalogs = {
  panel: { en: panelEn.panel, zh: panelZh.panel },
  directory: { en: directoryEn, zh: directoryZh },
} satisfies Record<string, { en: Record<string, string>; zh: Record<string, string> }>

it("uses singular English defaults in directory actions and room references", () => {
  const t = translator({ lang: "en" })
  expect(t("newEmployee")).toBe("New Employee")
  expect(t("editDepartment", { name: "Operations" })).toBe("Edit Department: Operations")
  expect(t("directDisabled")).toBe("This Employee is disabled.")
  expect(t("taskSessionsEmpty")).toBe("No participation recorded for any Project group.")
})

it.each([
  ["en", "Squad", "No participation recorded for any Squad.", "This Crew member will be removed from every Squad"],
  ["zh", "小队", "没有小队参与记录。", "该Crew member将从所有小队移出"],
] as const)("renders the saved room label in %s directory copy", (lang, room, empty, removal) => {
  const t = translator({ lang, labels: { room, employee: "Crew member" } })
  expect(t("taskSessionsEmpty")).toBe(empty)
  expect(t("deleteEmployee", { name: "Alex" })).toContain(removal)
})

function placeholders(messages: Record<string, string>) {
  return Object.fromEntries(Object.entries(messages).map(([key, message]) => [key,
    [...new Set(Array.from(message.matchAll(/\{(\w+)\}/g), match => match[1]))].sort(),
  ]))
}

describe.each(Object.entries(catalogs))("%s locale catalog", (_, { en, zh }) => {
  it("offers the same messages with the same placeholders in both languages", () => {
    expect(placeholders(en)).toEqual(placeholders(zh))
  })
})

const settingsNames = new Set(["labelCoordinator", "labelEmployee", "labelRoom", "labelDirect"])
const roleKeys = ["coordinator", "employee", "room", "direct"] as const
const canonicalNames = {
  en: /\b(?:coordinators?|employees?|project groups?|task (?:rooms?|groups?)|direct (?:chats?|sessions?))\b/i,
  zh: /协调者|成员|任务群|直聊/u,
}

function usesFixedLabel(language: keyof typeof defaultLabels, text: string) {
  return canonicalNames[language].test(text) || roleKeys.some(key => {
    const label = defaultLabels[language][key]
    return language === "zh" ? text.includes(label) : new RegExp(`\\b${label}s?\\b`, "i").test(text)
  })
}

it.each(["en", "zh"] as const)("%s copy leaves role names to display labels, except canonical settings names", language => {
  const panel = Object.entries(catalogs.panel[language]).filter(([key]) => !settingsNames.has(key))
  const directory = Object.entries(catalogs.directory[language])
  const descriptions = language === "en"
    ? [["description", panelEn.meta.description], ["package description", manifest.description]] as const
    : [["description", panelZh.meta.description]] as const
  const hardcoded = [...panel, ...directory, ...descriptions]
    .filter(([, text]) => usesFixedLabel(language, text.replace(/\{\w+\}/g, "")))
  expect(hardcoded).toEqual([])
})
