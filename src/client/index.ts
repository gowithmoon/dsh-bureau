import * as React from "react"
import en from "../../locale/en.json" with { type: "json" }
import zh from "../../locale/zh.json" with { type: "json" }
import { defaultLabels, type CoordinatorPersona, type CoordinatorSnapshot, type Labels } from "../shared/coordinator.js"
import { EmployeePanel } from "./directory.js"
import { DepartmentPanel } from "./departments.js"
import type { Translate } from "./coordinator.js"
import { ConversationPanel } from "./conversations.js"
import { coordinatorRequest } from "./coordinator-request.js"
import { bureauStyles } from "./bureau-styles.js"
import { BureauHeader, type BureauSection } from "./bureau-header.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"
import { SettingsPanel } from "./settings.js"
import { RoomPanel } from "./rooms.js"
import type { RoomThreadMemory } from "./room-activity.js"
import { ProgressTab, type ProgressSlotProps } from "./progress-tab.js"
import { createSessionRoles, mountSessionRoleStyles, SessionRoleIcon } from "./session-roles.js"

const id = "bureau"
const progressId = "bureau-progress"
const h = React.createElement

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

interface RoomDestination { revision: number; roomId?: string }

const conversationWorkspaceKey = "bureau:conversation-workspace"
function readConversationWorkspace(): string {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(conversationWorkspaceKey) ?? "null")
    return typeof value === "string" ? value : ""
  } catch { return "" }
}

function Page({ ctx, t, target, reportLabels, openRoom }: {
  ctx: ClientContext; t: Translate; target: RoomDestination; reportLabels(value: Partial<Labels>): void; openRoom(id: string): void
}) {
  const [section, select] = React.useState<BureauSection>(target.roomId ? "room" : "conversation")
  const [destination, setDestination] = React.useState(target)
  const consumeRoomDestination = React.useCallback(() => setDestination(value => ({ revision: value.revision })), [])
  const [roomId, selectRoom] = React.useState(target.roomId)
  const [threads] = React.useState(() => new Map<string, RoomThreadMemory>())
  const [includeArchived, showArchived] = React.useState(false)
  const [showThread, showMobileThread] = React.useState(!!target.roomId)
  const [workspacePath, rememberWorkspace] = React.useState(readConversationWorkspace)
  const [workspaceNeedsSelection, setWorkspaceNeedsSelection] = React.useState(false)
  const setWorkspacePath = React.useCallback((path: string) => {
    rememberWorkspace(path)
    setWorkspaceNeedsSelection(!path)
    try {
      if (path) localStorage.setItem(conversationWorkspaceKey, JSON.stringify(path))
      else localStorage.removeItem(conversationWorkspaceKey)
    } catch { /* The current page can still use the selection. */ }
  }, [])
  const [labelEdits, setLabelEdits] = React.useState<Partial<Labels>>({})
  const [personaDraft, setPersonaDraft] = React.useState<string>()
  const lastDestination = React.useRef(target.revision)
  React.useEffect(() => {
    if (lastDestination.current === target.revision) return
    lastDestination.current = target.revision
    select("room")
    setDestination(target)
    selectRoom(target.roomId)
    showArchived(false)
    showMobileThread(!!target.roomId)
  }, [target])
  const [snapshot, setSnapshot] = React.useState<CoordinatorSnapshot>()
  React.useEffect(() => {
    if (snapshot && workspacePath && !snapshot.workspaces.some(item => item.path === workspacePath)) setWorkspacePath("")
  }, [snapshot, workspacePath, setWorkspacePath])
  const lastSavedLabels = React.useRef<Partial<Labels> | undefined>(undefined)
  const lastSavedPersona = React.useRef<CoordinatorPersona | undefined>(undefined)
  const [readError, setReadError] = React.useState<"unavailable" | "pageReadFailed">()
  const [reading, setReading] = React.useState(true)
  const [attempt, refresh] = React.useReducer((x: number) => x + 1, 0)
  const { language, base } = useLocale(ctx)
  const defaults = defaultLabels[base]
  const labels = { ...defaults, ...snapshot?.labels }
  React.useEffect(() => {
    const controller = new AbortController()
    const labelsAtRead = lastSavedLabels.current
    const personaAtRead = lastSavedPersona.current
    setReading(true)
    void coordinatorRequest<CoordinatorSnapshot>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => {
        if (controller.signal.aborted) return
        const savedLabels = lastSavedLabels.current !== labelsAtRead ? lastSavedLabels.current : undefined
        const savedPersona = lastSavedPersona.current !== personaAtRead ? lastSavedPersona.current : undefined
        setSnapshot({ ...value, labels: savedLabels ?? value.labels, persona: savedPersona ?? value.persona })
        if (!savedLabels) reportLabels(value.labels)
        setReadError(undefined)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setReadError(error instanceof Error && error.message === "bureau_unavailable"
          ? "unavailable" : "pageReadFailed")
      })
      .finally(() => { if (!controller.signal.aborted) setReading(false) })
    return () => controller.abort()
  }, [attempt, reportLabels])
  function updateLabels(value: Partial<Labels>) {
    lastSavedLabels.current = value
    setSnapshot(previous => previous && { ...previous, labels: value })
    reportLabels(value)
  }
  function updatePersona(value: CoordinatorPersona) {
    lastSavedPersona.current = value
    setSnapshot(previous => previous && { ...previous, persona: value })
  }
  async function openNativeSession(sessionId: string, signal: AbortSignal) {
    try {
      await ctx.sessions.refresh()
      if (!signal.aborted) ctx.uiWorkspace.openSession(sessionId)
    } catch { throw new Error("open_failed") }
  }
  function changeSection(next: BureauSection) {
    if (section === next) return
    select(next)
    refresh()
  }
  return h("section", { className: "bureau-workbench" }, h("style", null, bureauStyles),
    h(BureauHeader, { t, labels, section, onSelect: changeSection, icon: h(Icon, { size: 24 }) }),
    h("div", { className: "bureau-workbench-body" },
      readError && h(PageLoadFailure, { message: t(readError), retryLabel: t("retry"), retry: refresh, busy: reading }),
      reading && (!snapshot || readError) && h(PageLoading, { message: t(readError ? "pageLoading" : "loading") }),
      snapshot && (section === "settings" ? h(SettingsPanel, { current: snapshot.labels, defaults, edits: labelEdits,
        setEdits: setLabelEdits, setLabels: updateLabels, persona: snapshot.persona, setPersona: updatePersona,
        personaDraft, setPersonaDraft, t })
        : section === "room" ? h(RoomPanel, { key: destination.revision, snapshot, labels, t, language, base, threads, initialRoomId: destination.roomId,
          consumeDestination: consumeRoomDestination, roomId, selectRoom, includeArchived, showArchived, showThread, showMobileThread,
          open: openNativeSession })
        : section === "conversation" ? h(ConversationPanel, { snapshot, t, labels, language, refresh, path: workspacePath,
          setPath: setWorkspacePath, workspaceNeedsSelection, open: openNativeSession, openRoom })
        : h("div", null, section === "employee"
          ? h<NonNullable<Parameters<typeof EmployeePanel>[0]>>(EmployeePanel, { labels, lang: base, openNativeSession })
          : h<NonNullable<Parameters<typeof DepartmentPanel>[0]>>(DepartmentPanel, { labels, lang: base })))))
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

  let destination: RoomDestination = { revision: 0 }
  const navigationListeners = new Set<() => void>()
  function openRoom(roomId: string) {
    destination = { revision: destination.revision + 1, roomId }
    ctx.layout.selectPanel(id)
    for (const listener of navigationListeners) listener()
  }
  function Main() {
    const target = React.useSyncExternalStore(listener => {
      navigationListeners.add(listener); return () => { navigationListeners.delete(listener) }
    }, () => destination)
    React.useEffect(() => () => {
      // The destination is a one-shot navigation, not a preference for the next mount.
      if (destination === target && target.roomId) destination = { revision: target.revision }
    }, [target])
    return h(Page, { ctx, t, target, reportLabels, openRoom })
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
    return role ? h("span", { "data-bureau-session-role-hint": role.kind },
      h(SessionRoleIcon, { ...role, decorative: true }), role.label) : null
  }
  ctx.effect(mountSessionRoleStyles, "bureau: sidebar role styles")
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
