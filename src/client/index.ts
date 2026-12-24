import * as React from "react"
import en from "../../locale/en.json" with { type: "json" }
import zh from "../../locale/zh.json" with { type: "json" }
import { defaultLabels, type CoordinatorSnapshot, type Labels } from "../shared/coordinator.js"
import { DepartmentPanel, EmployeePanel } from "./directory.js"
import { ConversationPanel, coordinatorRequest, SettingsPanel, type Translate } from "./coordinator.js"
import { RoomPanel, roomStyles } from "./rooms.js"
import { ProgressTab, type ProgressSlotProps } from "./progress-tab.js"
import { createSessionRoles, SessionRoleIcon } from "./session-roles.js"

const id = "bureau"
const progressId = "bureau-progress"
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
  sessions: { refresh(): Promise<void>; list: Parameters<typeof createSessionRoles>[0] }
  uiWorkspace: { openSession(sessionId: string): void }
  layout: { selectPanel(id: string): void }
  sidebarRightTabs: { register(definition: {
    id: string; kind: string; title(): string
    guide: readonly { id: string; order: number; title(): string; description(): string }[]
  }): () => void }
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

function useLocale(ctx: ClientContext) {
  const locale = React.useSyncExternalStore(fn => ctx.locale.subscribe(fn), () => ctx.locale.getSnapshot())
  return { language: locale.active, base: baseLanguage(locale) }
}

function baseLanguage(locale: LocaleSnapshot): "zh" | "en" {
  let base = locale.active
  const seen = new Set<string>()
  while (base !== "zh" && base !== "en") {
    if (seen.has(base)) return "en"
    seen.add(base)
    base = locale.locales.find(item => item.id === base)?.fallback ?? "en"
  }
  return base
}

function Page({ ctx, t, target, reportLabels }: { ctx: ClientContext; t: Translate; target?: string; reportLabels(value: Partial<Labels>): void }) {
  const [section, select] = React.useState<typeof sections[number]>(target ? "room" : "conversation")
  const [initialRoom, setInitialRoom] = React.useState(target)
  const [snapshot, setSnapshot] = React.useState<CoordinatorSnapshot>()
  const [failed, setFailed] = React.useState(false)
  const [attempt, refresh] = React.useReducer((x: number) => x + 1, 0)
  const { language, base } = useLocale(ctx)
  const defaults = defaultLabels[base]
  const labels = { ...defaults, ...snapshot?.labels }
  React.useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    void coordinatorRequest<CoordinatorSnapshot>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => { if (!controller.signal.aborted) { setSnapshot(value); reportLabels(value.labels) } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [attempt, reportLabels])
  function updateLabels(value: Partial<Labels>) {
    setSnapshot(previous => previous && { ...previous, labels: value })
    reportLabels(value)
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
      "aria-pressed": section === key, onClick: () => { if (key !== "room") setInitialRoom(undefined); select(key); refresh() } },
      key === "room" || key === "employee" || key === "department" ? labels[key] : t(key)))),
    failed && h("div", { role: "alert" }, t("unavailable"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    !snapshot && !failed && h("p", { role: "status" }, t("loading")),
    snapshot && (section === "conversation" ? h(ConversationPanel, { snapshot, t, labels, language, refresh,
      open: openNativeSession })
      : section === "settings" ? h(SettingsPanel, { current: snapshot.labels, defaults, setLabels: updateLabels, t })
      : section === "employee" ? h<NonNullable<Parameters<typeof EmployeePanel>[0]>>(EmployeePanel, { labels, lang: base, openNativeSession })
      : section === "department" ? h<NonNullable<Parameters<typeof DepartmentPanel>[0]>>(DepartmentPanel, { labels, lang: base })
      : h(RoomPanel, { snapshot, labels, t, language, initialRoomId: initialRoom, open: openNativeSession })))
}

export const inject = ["slots", "locale", "uiWorkspace", "sessions", "layout", "sidebarRightTabs"]

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(id, { en: en.panel, zh: zh.panel }), "bureau: dictionaries")
  const t = ctx.locale.bind(id)
  const sessionRoles = createSessionRoles(ctx.sessions.list)
  let names: Partial<Labels> = {}
  let labelVersion = 0
  const labelListeners = new Set<() => void>()
  const reportLabels = (value: Partial<Labels>) => {
    labelVersion++
    if (Object.keys(defaultLabels.en).every(key => names[key as keyof Labels] === value[key as keyof Labels])) return
    names = value
    for (const listener of labelListeners) listener()
  }
  const useLabels = () => React.useSyncExternalStore(listener => {
    labelListeners.add(listener); return () => { labelListeners.delete(listener) }
  }, () => names)
  ctx.effect(() => {
    const controller = new AbortController()
    const version = labelVersion
    void coordinatorRequest<CoordinatorSnapshot>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => { if (!controller.signal.aborted && version === labelVersion) reportLabels(value.labels) })
      .catch(() => {})
    return () => controller.abort()
  }, "bureau: initial display labels")

  let destination: { revision: number; roomId?: string } = { revision: 0 }
  const navigationListeners = new Set<() => void>()
  function openRoom(roomId: string) {
    ctx.layout.selectPanel(id)
    destination = { revision: destination.revision + 1, roomId }
    for (const listener of navigationListeners) listener()
  }
  function Main() {
    const target = React.useSyncExternalStore(listener => {
      navigationListeners.add(listener); return () => { navigationListeners.delete(listener) }
    }, () => destination)
    return h(Page, { ctx, t, key: target.revision, target: target.roomId, reportLabels })
  }
  const tabTitle = () => t("progressTab", { progress: names.progress ?? defaultLabels[baseLanguage(ctx.locale.getSnapshot())].progress })
  function ProgressTitle() {
    useLocale(ctx)
    useLabels()
    return tabTitle()
  }
  function ProgressBody({ sessionId, useTabInfo }: ProgressSlotProps) {
    const { tab } = useTabInfo()
    const { base } = useLocale(ctx)
    const labels = { ...defaultLabels[base], ...useLabels() }
    return tab.visible && h(ProgressTab, { key: sessionId, sessionId, signal: tab.signal, t, labels, reportLabels, openRoom })
  }
  function useSessionRole(sessionId: string) {
    const snapshot = sessionRoles.useSnapshot()
    const { base } = useLocale(ctx)
    if (!snapshot || !Object.hasOwn(snapshot.roles, sessionId)) return
    const role = snapshot.roles[sessionId]
    const label = snapshot.labels[role.kind] ?? defaultLabels[base][role.kind]
    return { kind: role.kind, label: role.kind === "employee" && role.name ? `${label} · ${role.name}` : label }
  }
  function RoleMark({ sessionId }: { sessionId: string }) {
    const role = useSessionRole(sessionId)
    return role ? h(SessionRoleIcon, role) : null
  }
  function RoleHint({ sessionId }: { sessionId: string }) {
    const role = useSessionRole(sessionId)
    return role ? h("span", { "data-bureau-session-role-hint": role.kind,
      style: { display: "inline-flex", alignItems: "center", gap: 4 } },
    h(SessionRoleIcon, { ...role, decorative: true }), role.label) : null
  }
  ctx.effect(sessionRoles.start, "bureau: sidebar role snapshot")
  ctx.effect(() => ctx.slots.inject("sidebar.session.row.trailing", () => ctx.slots.register({
    name: "sidebar.session.row.trailing", id: "bureau.session-role", locale: id,
  }, RoleMark)), "bureau: sidebar role icon")
  ctx.effect(() => ctx.slots.inject("sidebar.session.row.hover", () => ctx.slots.register({
    name: "sidebar.session.row.hover", id: "bureau.session-role", locale: id,
  }, RoleHint)), "bureau: sidebar role hint")
  ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: id, locale: id },
    Main)), "bureau: main page")
  ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
    name: "sidebar.panellist", id, locale: id, label: () => t("title"),
  }, Icon)), "bureau: sidebar entry")
  ctx.effect(() => ctx.sidebarRightTabs.register({ id: progressId, kind: progressId, title: tabTitle,
    guide: [{ id: progressId, order: 55, title: tabTitle, description: () => t("progressGuide") }],
  }), "bureau: progress tab type")
  ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab",
    key: progressId, locale: id }, ProgressBody)), "bureau: progress tab body")
  ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({ name: "sidebar.right.pane.tab.title",
    key: progressId, locale: id }, ProgressTitle)), "bureau: progress tab title")
}
