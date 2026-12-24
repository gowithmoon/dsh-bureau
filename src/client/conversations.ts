import * as React from "react"
import type { CoordinatorSnapshot, Labels, Workspace } from "../shared/coordinator.js"
import type { RoomListItem } from "../shared/rooms.js"
import { conversationTitle, createConversation, groupConversationRooms, loadConversationRooms, openConversation } from "./conversation-data.js"
import { type Translate, useRequest } from "./coordinator.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"
import { StepIcon } from "./room-inspector.js"
import { SessionRoleIcon } from "./session-roles.js"
import { subscribeRoomUpdates } from "./room-updates.js"

const h = React.createElement

function useConversationRooms(enabled: boolean) {
  const [rooms, setRooms] = React.useState<RoomListItem[]>()
  const [failed, setFailed] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [revision, changed] = React.useReducer((x: number) => x + 1, 0)
  React.useEffect(() => enabled ? subscribeRoomUpdates(changed) : undefined, [enabled])
  React.useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setLoading(true)
    void loadConversationRooms(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => { if (!controller.signal.aborted) { setRooms(value); setFailed(false) } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [enabled, revision])
  return { rooms, failed, loading, retry: changed }
}

function ConversationIcon({ kind }: { kind: "open" | "plus" }) {
  return h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": true, fill: "none",
    stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
  h("path", { d: kind === "plus" ? "M8 3v10M3 8h10" : "M8.5 3H13v4.5M13 3 7 9m4.5 0v4h-9V4h4" }))
}

function ArchivedRoomIcon({ label }: { label: string }) {
  return h("svg", { width: 12, height: 12, viewBox: "0 0 24 24", role: "img", "aria-label": label, fill: "none",
    stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" },
  h("rect", { x: 3.5, y: 4.5, width: 17, height: 4.5, rx: 1 }), h("path", { d: "M5 9v10h14V9M10 13h4" }))
}

function WorkspacePicker({ workspaces, path, setPath, busy, t, onShow, onCreate }: {
  workspaces: readonly Workspace[]; path: string; setPath(path: string): void; busy: boolean; t: Translate
  onShow(): void; onCreate(path: string, close: () => void): void
}) {
  const id = React.useId()
  const [shown, setShown] = React.useState(false)
  const anchor = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const popover = React.useRef<HTMLDivElement>(null)
  const canCreate = workspaces.some(workspace => workspace.path === path)
  function dismiss() {
    if (anchor.current?.contains(document.activeElement)) trigger.current?.focus()
    setShown(false)
  }
  React.useLayoutEffect(() => {
    if (!shown) return
    const panel = popover.current
    const first = panel?.querySelector<HTMLInputElement>("input:checked") ?? panel?.querySelector<HTMLInputElement>("input")
    if (first) first.focus()
    else panel?.focus()
  }, [shown])
  React.useEffect(() => {
    if (!shown) return
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) dismiss()
    }
    document.addEventListener("pointerdown", outside)
    return () => document.removeEventListener("pointerdown", outside)
  }, [shown])
  return h("div", { className: "bureau-conversation-anchor", ref: anchor,
    onBlur: (event: React.FocusEvent<HTMLDivElement>) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setShown(false)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!shown || event.key !== "Escape") return
      event.preventDefault(); event.stopPropagation(); dismiss()
    } },
  h("button", { type: "button", className: "bureau-button bureau-button-primary", ref: trigger, "aria-expanded": shown,
    "aria-haspopup": "dialog", "aria-controls": shown ? id : undefined, "aria-disabled": busy || undefined,
    onClick: () => { if (!busy) { if (shown) dismiss(); else { setShown(true); onShow() } } } },
  h(ConversationIcon, { kind: "plus" }), t("newConversation")),
  shown && h("div", { id, ref: popover, role: "dialog", "aria-labelledby": `${id}-heading`, tabIndex: -1,
    className: "bureau-conversation-popover" },
  h("h3", { id: `${id}-heading` }, t("chooseWorkspace")),
  !workspaces.length ? h("p", { role: "status" }, t("noWorkspaces")) : h("form", { onSubmit: (event: React.FormEvent) => {
    event.preventDefault()
    if (canCreate && !busy) onCreate(path, dismiss)
  } },
  h("div", { className: "bureau-conversation-workspaces", role: "group", "aria-labelledby": `${id}-heading` },
    workspaces.map(workspace => h("label", { className: "bureau-conversation-workspace", key: workspace.path },
      h("input", { name: id, type: "radio", value: workspace.path, checked: workspace.path === path,
        onChange: () => { if (!busy) setPath(workspace.path) }, "aria-disabled": busy || undefined }),
      h("span", null, h("strong", null, workspace.name || workspace.path), h("small", null, workspace.path))))),
  h("div", { className: "bureau-conversation-picker-actions" },
    h("button", { type: "submit", className: "bureau-button bureau-button-primary", "aria-disabled": !canCreate || busy || undefined },
      t("conversationCreateOpen"))))))
}

export function ConversationPanel({ snapshot, labels, t, language, open, openRoom, refresh, path, setPath }: {
  snapshot: CoordinatorSnapshot; labels: Labels; t: Translate; language: string; open(id: string, signal: AbortSignal): Promise<void>
  openRoom(id: string): void; refresh(): void; path: string; setPath(path: string): void
}) {
  const headingId = React.useId()
  const request = useRequest(t)
  const { rooms, failed, loading, retry } = useConversationRooms(snapshot.conversations.length > 0)
  const grouped = React.useMemo(() => groupConversationRooms(rooms ?? []), [rooms])
  const [retrySession, setRetrySession] = React.useState<string>()
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })

  async function openSession(sessionId: string, signal: AbortSignal) {
    setRetrySession(sessionId)
    try { await openConversation(sessionId, signal, open) }
    catch (error) {
      if (error instanceof Error && error.message === "session_not_found") throw error
      throw new Error("open_failed", { cause: error })
    }
  }

  const avatar = h("span", { className: "bureau-conversation-avatar" },
    h(SessionRoleIcon, { kind: "coordinator", label: labels.coordinator, decorative: true }))
  return h("section", { className: "bureau-conversation-panel", "aria-labelledby": headingId },
    h("div", { className: "bureau-conversation-toolbar" },
      h("h2", { id: headingId }, t("conversationWith", { name: labels.coordinator })),
      h(WorkspacePicker, { workspaces: snapshot.workspaces, path, setPath, busy: request.busy, t, onShow: refresh,
        onCreate: (cwd, close) => void request.run(async signal => {
          setRetrySession(undefined)
          const sessionId = await createConversation(cwd, signal)
          signal.throwIfAborted()
          close()
          refresh()
          await openSession(sessionId, signal)
        }) })),
    request.error && (retrySession && request.errorCode !== "session_not_found" ? h(PageLoadFailure, { message: request.error, retryLabel: t("retry"), busy: request.busy,
      retry: () => void request.run(signal => openSession(retrySession, signal)) })
      : h("p", { className: "bureau-page-alert", role: "alert" }, request.error)),
    snapshot.conversations.length === 0 ? h("div", { className: "bureau-conversation-empty" }, avatar,
      h("p", null, t(snapshot.workspaces.length ? "noConversations" : "noWorkspaces"))) : h(React.Fragment, null,
      failed && h(PageLoadFailure, { message: t("conversationRoomsFailed", { room: labels.room }), retryLabel: t("retry"), retry, busy: loading }),
      loading && !rooms && !failed && h(PageLoading, { message: t("roomsLoading", { room: labels.room }) }),
      h("ul", { className: "bureau-conversation-list" }, snapshot.conversations.map(item => {
        const created = date.format(item.createdAt)
        const owned = grouped.get(item.sessionId)
        return h("li", { key: item.sessionId, className: "bureau-conversation-card" },
          h("button", { type: "button", className: "bureau-conversation-row", "aria-disabled": request.busy || undefined,
            onClick: () => void request.run(signal => openSession(item.sessionId, signal)) },
          avatar,
          h("span", { className: "bureau-conversation-identity" }, h("strong", null, conversationTitle(item, created)),
            h("span", { title: item.workspace.path, className: "bureau-conversation-path" }, item.workspace.path)),
          h("time", { dateTime: new Date(item.createdAt).toISOString() }, created), h(ConversationIcon, { kind: "open" })),
          owned?.length ? h("ul", { className: "bureau-conversation-rooms", "aria-label": labels.room }, owned.map(room => {
            const step = room.progressSummary?.current
            return h("li", { key: room.id }, h("button", { type: "button", className: "bureau-conversation-room",
              onClick: () => openRoom(room.id) },
             room.archived ? h(ArchivedRoomIcon, { label: t("roomArchived") })
               : step && h(StepIcon, { status: step.status, label: t(`progress_${step.status}`) }),
             h("span", null, room.title)))
          })) : null)
      }))))
}
