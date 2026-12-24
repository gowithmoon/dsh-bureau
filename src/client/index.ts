import * as React from "react"
import en from "../../locale/en.json" with { type: "json" }
import zh from "../../locale/zh.json" with { type: "json" }
import { defaultLabels, type CoordinatorSnapshot, type Labels } from "../shared/coordinator.js"
import { DepartmentPanel, EmployeePanel } from "./directory.js"
import { ConversationPanel, coordinatorRequest, SettingsPanel, type Translate } from "./coordinator.js"
import { RoomPanel, roomStyles } from "./rooms.js"

const id = "bureau"
const h = React.createElement
const sections = ["conversation", "room", "employee", "department", "settings"] as const
const style = `
.bureau {height:100%;overflow:auto;padding:24px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.bureau nav {display:flex;gap:8px;overflow-x:auto;padding:4px 2px 12px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.bureau nav button {flex:none;white-space:nowrap}
.bureau button,.bureau input,.bureau select {font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:6px 12px}
.bureau button[aria-pressed=true] {font-weight:700;border-color:currentColor}
.bureau button:disabled {opacity:.55}
.bureau label input,.bureau label select {display:block;margin:4px 0 10px;max-width:100%}
.bureau-labels {display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:8px;max-width:42rem;margin-bottom:8px}
.bureau form button + button {margin-inline-start:8px}
.bureau-conversations {list-style:none;padding:0;max-width:52rem}
.bureau-conversations li {padding:12px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.bureau-detail {margin-top:6px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
${roomStyles}
`

interface LocaleSnapshot { active: string; locales: readonly { id: string; fallback?: string }[] }
interface ClientContext {
  effect(acquire: () => () => void, label: string): unknown
  locale: {
    register(ns: string, messages: Record<"en" | "zh", typeof en.panel>): () => void
    subscribe(fn: () => void): () => void
    getSnapshot(): LocaleSnapshot
    bind(ns: string): Translate
  }
  sessions: { refresh(): Promise<void> }
  uiWorkspace: { openSession(sessionId: string): void }
  slots: {
    inject(name: string, register: () => () => void): () => void
    register<T>(options: { name: string; id?: string; key?: string; locale?: string; label?: () => string }, view: React.ComponentType<T>): () => void
  }
}

function Icon({ size }: { size: number }) {
  return h("svg", { width: size, height: size, viewBox: "0 0 36 36", "aria-hidden": true },
    h("path", { d: "M8 28h20M10 28V15l8-7 8 7v13M14 17v6m4-6v6m4-6v6",
      fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" }))
}

function Page({ ctx, t }: { ctx: ClientContext; t: Translate }) {
  const [section, select] = React.useState<typeof sections[number]>("conversation")
  const [snapshot, setSnapshot] = React.useState<CoordinatorSnapshot>()
  const [failed, setFailed] = React.useState(false)
  const [attempt, refresh] = React.useReducer((x: number) => x + 1, 0)
  const locale = React.useSyncExternalStore(fn => ctx.locale.subscribe(fn), () => ctx.locale.getSnapshot())
  const language = locale.active
  let base = language
  while (base !== "zh" && base !== "en") base = locale.locales.find(item => item.id === base)?.fallback ?? "en"
  const defaults = defaultLabels[base]
  const labels = { ...defaults, ...snapshot?.labels }
  React.useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    void coordinatorRequest<CoordinatorSnapshot>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => { if (!controller.signal.aborted) setSnapshot(value) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [attempt])
  function updateLabels(value: Partial<Labels>) {
    setSnapshot(previous => previous && { ...previous, labels: value })
    refresh()
  }
  async function openNativeSession(sessionId: string, signal: AbortSignal) {
    try {
      await ctx.sessions.refresh()
      if (!signal.aborted) ctx.uiWorkspace.openSession(sessionId)
    } catch { throw new Error("open_failed") }
  }
  return h("section", { className: "bureau" }, h("style", null, style), h("h1", null, t("title")),
    h("nav", { "aria-label": t("sections") }, sections.map(key => h("button", { key, type: "button",
      "aria-pressed": section === key, onClick: () => { select(key); refresh() } },
      key === "room" || key === "employee" || key === "department" ? labels[key] : t(key)))),
    failed && h("div", { role: "alert" }, t("unavailable"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    !snapshot && !failed && h("p", { role: "status" }, t("loading")),
    snapshot && (section === "conversation" ? h(ConversationPanel, { snapshot, t, labels, language, refresh,
      open: openNativeSession })
      : section === "settings" ? h(SettingsPanel, { current: snapshot.labels, defaults, setLabels: updateLabels, t })
      : section === "employee" ? h<NonNullable<Parameters<typeof EmployeePanel>[0]>>(EmployeePanel, { labels, lang: base, openNativeSession })
      : section === "department" ? h<NonNullable<Parameters<typeof DepartmentPanel>[0]>>(DepartmentPanel, { labels, lang: base })
      : h(RoomPanel, { snapshot, labels, t, language, open: openNativeSession })))
}

export const inject = ["slots", "locale", "uiWorkspace", "sessions"]

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(id, { en: en.panel, zh: zh.panel }), "bureau: dictionaries")
  const t = ctx.locale.bind(id)
  ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: id, locale: id },
    () => h(Page, { ctx, t }))), "bureau: main page")
  ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
    name: "sidebar.panellist", id, locale: id, label: () => t("title"),
  }, Icon)), "bureau: sidebar entry")
}
