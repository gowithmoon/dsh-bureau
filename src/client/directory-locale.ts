import en from "./directory.en.json" with { type: "json" }
import zh from "./directory.zh.json" with { type: "json" }
import { defaultLabels, type Labels } from "../shared/coordinator.js"
import { directoryNameLimit, type Language } from "../shared/directory.js"

const dictionaries = { en, zh }
export interface PanelProps {
  labels?: Readonly<Partial<Labels>>
  lang?: Language
}

export function translator({ labels, lang = "zh" }: PanelProps) {
  const messages = dictionaries[lang]
  const names = { ...defaultLabels[lang], ...labels }
  return (key: keyof typeof en | "employee" | "department" | "direct", values?: Record<string, string | number>) => {
    if (key === "employee" || key === "department" || key === "direct") return names[key]
    const params: Record<string, string | number | undefined> = { ...names, limit: directoryNameLimit, ...values }
    return messages[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params[name] ?? placeholder))
  }
}

export type DirectoryTranslate = ReturnType<typeof translator>
