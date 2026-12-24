import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { Translate } from "./coordinator.js"

const h = React.createElement
export const bureauSections = ["conversation", "room", "employee", "department", "settings"] as const
export type BureauSection = typeof bureauSections[number]

export function sectionLabel(section: BureauSection, labels: Labels, t: Translate) {
  return section === "conversation" || section === "settings" ? t(section) : labels[section]
}

export function BureauHeader({ t, labels, section, onSelect, icon }: {
  t: Translate; labels: Labels; section: BureauSection; onSelect(section: BureauSection): void; icon: React.ReactNode
}) {
  const buttons = React.useRef<(HTMLButtonElement | null)[]>([])
  return h("header", { className: "bureau-topbar" },
    h("h1", { className: "bureau-wordmark", "aria-label": t("title") }, icon,
      h("span", { className: "bureau-wordmark-name" }, t("title"))),
    h("nav", { className: "bureau-sections", "aria-label": t("sections") }, bureauSections.map((key, index) =>
      h("button", { key, type: "button", className: "bureau-section-tab", "aria-current": section === key ? "page" : undefined,
        ref: (node: HTMLButtonElement | null) => { buttons.current[index] = node },
        onClick: () => onSelect(key),
        onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
          const last = bureauSections.length - 1
          const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
          const step = event.key === "ArrowRight" ? (rtl ? -1 : 1) : event.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0
          const next = step ? (index + step + last + 1) % (last + 1) : event.key === "Home" ? 0 : event.key === "End" ? last : -1
          if (next >= 0) { event.preventDefault(); buttons.current[next]?.focus() }
        },
      }, sectionLabel(key, labels, t)))))
}
