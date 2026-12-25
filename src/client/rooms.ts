import * as React from "react"
import type { Labels, CoordinatorSnapshot } from "../shared/coordinator.js"
import type { DirectorySnapshot, Language } from "../shared/directory.js"
import type { Room, StopRoomResult, WebRoomDetails, WebRoomListItem } from "../shared/rooms.js"
import { RoomMessages, type RoomDirectory, type RoomThreadMemory } from "./room-activity.js"
import type { Translate } from "./coordinator.js"
import { openRoomOwner, openRoomTask, type RoomOwnerOpenError } from "./coordinator-request.js"
import { directoryRequest } from "./directory-request.js"
import { InlineStatus, PageLoadFailure, PageLoading } from "./page-status.js"
import { approvalKey, MemberStatusIcon, RoomInspector, StepIcon } from "./room-inspector.js"
import { subscribeRoomUpdates } from "./room-updates.js"
import { createRoomEscape } from "./room-escape.js"
import { RoomEscapeContext } from "./room-escape-context.js"
import { button, EmptyState, SegmentedFilter } from "./workbench-controls.js"
import { createRoomRefresh, readRoomDetails, requestRoom, type RoomAction } from "./room-request.js"

const h = React.createElement
type RoomUpdate = [room: Room, action: RoomAction["action"]] | [room: Pick<Room, "id" | "archived">, action: "send-rejected"]

interface Props {
  labels: Labels; t: Translate; language: string; base: Language; snapshot: CoordinatorSnapshot
  threads: Map<string, RoomThreadMemory>
  initialRoomId?: string; consumeDestination(): void
  roomId?: string; selectRoom(id: string | undefined): void
  includeArchived: boolean; showArchived(value: boolean): void
  showThread: boolean; showMobileThread(value: boolean): void
  open(id: string, signal: AbortSignal): Promise<void>
}

export function RoomPanel(props: Props) {
  const { labels, t, language, roomId: selected, selectRoom: select, includeArchived, showArchived, showThread, showMobileThread } = props
  const directory = useRoomDirectory(props.base)
  const [rooms, setRooms] = React.useState<WebRoomListItem[]>()
  const [announcement, announce] = React.useState<{ action: "archive" | "restore"; id: string; title: string }>()
  const activeFilter = React.useRef<HTMLButtonElement>(null)
  const archiveFilter = React.useRef<HTMLButtonElement>(null)
  const list = React.useRef<HTMLUListElement>(null)
  const focusThread = React.useRef(false)
  const [failed, setFailed] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [listRefresh] = React.useState(createRoomRefresh)
  const [revision, refresh] = React.useReducer((x: number) => x + 1, 0)
  const [activity, changed] = React.useReducer((x: number) => x + 1, 0)
  React.useEffect(() => subscribeRoomUpdates(changed), [])
  React.useEffect(() => listRefresh.read(signal => requestRoom<WebRoomListItem[]>(signal, { includeArchived: true }),
    value => { setRooms(value); setFailed(false) }, () => setFailed(true), () => setLoading(false)).dispose, [listRefresh, revision, activity])
  const active = rooms?.filter(room => !room.archived)
  const archived = rooms?.filter(room => room.archived)
  const { initialRoomId, consumeDestination } = props
  const requestedRoom = initialRoomId ? rooms?.find(room => room.id === initialRoomId) : undefined
  // Keep the current thread when an update moves it between segments.
  const currentRoom = requestedRoom ?? rooms?.find(room => room.id === selected)
  const archivedSegment = currentRoom?.archived ?? includeArchived
  const visible = archivedSegment ? archived : active
  const missing = !!rooms && !!initialRoomId && !requestedRoom
  const selectedRoom = currentRoom ?? visible?.[0]
  const id = selectedRoom?.id
  React.useEffect(() => {
    if (id && selected !== id) select(id)
    if (archivedSegment !== includeArchived) showArchived(archivedSegment)
    if (requestedRoom) consumeDestination()
  }, [id, selected, select, requestedRoom, archivedSegment, includeArchived, showArchived, consumeDestination])
  function selectSegment(value: boolean) {
    if (initialRoomId) consumeDestination()
    if (value !== archivedSegment) select(undefined)
    showArchived(value)
    showMobileThread(false)
  }
  function goBack() {
    showMobileThread(false)
    requestAnimationFrame(() => {
      const button = list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')
      const target = button ?? (archivedSegment ? archiveFilter : activeFilter).current
      target?.focus()
    })
  }
  function openThread(roomId: string) {
    if (initialRoomId) consumeDestination()
    focusThread.current = true
    showMobileThread(true)
    select(roomId)
  }
  function updateRoom(...[updated, action]: RoomUpdate) {
    listRefresh.cancel()
    setRooms(current => current?.map(item => item.id === updated.id ? { ...item, ...updated } : item))
    if (action === "archive" || action === "restore") {
      announce({ action, id: updated.id, title: updated.title })
    }
    if (action === "archive") {
      select(undefined)
      selectSegment(archivedSegment)
      requestAnimationFrame(() => (archivedSegment ? archiveFilter : activeFilter).current?.focus())
    } else if (action === "restore") {
      showArchived(false)
      select(updated.id)
      showMobileThread(true)
    }
    refresh()
  }
  const date = new Intl.DateTimeFormat(language, { month: "short", day: "numeric" })
  const time = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" })
  const fullDate = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const today = new Date().toDateString()
  return h("div", { className: "bureau-rooms", "data-bureau-room-thread": !missing && !!id && showThread },
    h("section", { className: "bureau-room-sidebar", "aria-label": labels.room },
      h(SegmentedFilter, { className: "bureau-room-filters", label: t("roomsFilter", labels),
        selected: archivedSegment ? "archived" : "active", onChange: id => selectSegment(id === "archived"), options: [
          { id: "active", label: t("roomsActive"), count: active?.length.toLocaleString(language), ref: activeFilter },
          { id: "archived", label: t("roomArchived"), count: archived?.length.toLocaleString(language), ref: archiveFilter },
        ] }),
      h(InlineStatus, { message: announcement?.action === "archive" ? t("roomArchivedFeedback", announcement) : undefined }),
      missing && h("p", { className: "bureau-room-list-note", role: "status" }, t("progressRoomUnavailable", labels)),
      failed && h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: refresh }),
      loading && h(PageLoading, { message: t("roomsLoading", labels) }),
      visible && !visible.length && h(EmptyState, { className: "bureau-room-list-note",
        message: t(archivedSegment ? "roomsArchivedEmpty" : "roomsActiveEmpty", labels) }),
      !!visible?.length && h("ul", { ref: list, className: "bureau-room-list", "aria-label": labels.room }, visible.map(room => {
        const lastActivity = room.lastMessageAt ?? room.createdAt
        const lastTime = new Date(lastActivity)
        const step = room.progressSummary?.current
        return h("li", { key: room.id }, h("button", { type: "button", className: "bureau-room-row",
          "aria-current": room.id === id || undefined, onClick: () => openThread(room.id) },
        h("span", { className: "bureau-room-row-top" }, h("strong", { title: room.title }, room.title),
          h("time", { dateTime: lastTime.toISOString(), title: fullDate.format(lastTime) },
            (lastTime.toDateString() === today ? time : date).format(lastTime))),
         h("span", { className: "bureau-room-row-step" }, step && h(StepIcon, { status: step.status, label: t(`progress_${step.status}`) }),
           h("span", { className: "bureau-room-row-step-title", title: step?.title }, step?.title ?? t("progressEmpty", labels)),
           room.hasPendingApproval && h("span", { className: "bureau-room-row-approval bureau-room-step-blocked" },
             h(MemberStatusIcon, { state: "awaiting_approval" }), t("roomStatus_awaiting_approval")))))
      }))),
    id && h(RoomInfo, { ...props, key: id, id, directory, updateRoom, activity, goBack, focusThread,
      restored: announcement?.action === "restore" && announcement.id === id ? t("roomRestoredFeedback", announcement) : undefined }))
}

function useRoomDirectory(language: Language) {
  const [snapshot, setSnapshot] = React.useState<RoomDirectory>()
  React.useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      const requestedAt = performance.now()
      try {
        const value = await directoryRequest(language, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
        if (!controller.signal.aborted) setSnapshot({ snapshot: value, requestedAt })
      } catch {
        // Keep the last successful directory for the wake preview and candidate labels.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 2000)
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [language])
  return snapshot
}

function RoomInfo({ id, snapshot, labels, t, open, updateRoom, activity, language, goBack, showThread, focusThread, threads, directory, restored }: Props & {
  id: string; updateRoom(...update: RoomUpdate): void; activity: number
  goBack(): void; focusThread: React.RefObject<boolean>; restored?: string
  directory?: RoomDirectory
}) {
  const [memory] = React.useState(() => {
    const stored = threads.get(id)
    if (stored) return stored
    const initial = { draft: { text: "", mentions: [] } }
    threads.set(id, initial)
    return initial
  })
  const [detail, setDetail] = React.useState<WebRoomDetails>()
  const [editing, edit] = React.useState(false)
  const [inspector, setInspector] = React.useState<"details" | "approval">()
  const showInspector = inspector !== undefined
  const [roomEscape] = React.useState(createRoomEscape)
  const renameForm = React.useRef<HTMLFormElement>(null)
  const inspectorId = React.useId()
  const inspectorToggle = React.useRef<HTMLButtonElement>(null)
  const approvalToggle = React.useRef<HTMLButtonElement>(null)
  const backButton = React.useRef<HTMLButtonElement>(null)
  const renameButton = React.useRef<HTMLButtonElement>(null)
  const titleInput = React.useRef<HTMLInputElement>(null)
  const returnRenameFocus = React.useRef(false)
  const heading = React.useRef<HTMLHeadingElement>(null)
  const restoreButton = React.useRef<HTMLButtonElement>(null)
  const focusRestoredRoom = React.useRef(false)
  const [archivedSendRejected, setArchivedSendRejected] = React.useState(false)
  const [title, setTitle] = React.useState("")
  const [renamed, setRenamed] = React.useState(false)
  const [detailFailed, setDetailFailed] = React.useState(false)
  const [failure, setFailure] = React.useState<"stop" | RoomAction["action"] | { message: RoomOwnerOpenError; retry: () => void }>()
  const [operation, setOperation] = React.useState<"open" | "stop" | RoomAction["action"]>()
  const [stopResult, setStopResult] = React.useState<StopRoomResult>()
  const [approval, setApproval] = React.useState<{ key: string; phase: "opening" | "failed" }>()
  const busy = operation !== undefined || approval?.phase === "opening"
  const [revision, reload] = React.useReducer((x: number) => x + 1, 0)
  const [detailRefresh] = React.useState(createRoomRefresh)
  const pending = React.useRef<AbortController | null>(null)
  const approvalRequest = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => pending.current?.abort(), [])
  React.useEffect(() => detailRefresh.read(signal => readRoomDetails(id, signal),
    value => { setDetail(value); setDetailFailed(false) }, () => setDetailFailed(true)).dispose, [detailRefresh, id, revision, activity])
  React.useLayoutEffect(() => {
    if (!focusThread.current) return
    focusThread.current = false
    backButton.current?.focus()
  }, [focusThread, showThread, id])
  React.useLayoutEffect(() => {
    if (editing) { titleInput.current?.focus(); titleInput.current?.select() }
    else if (returnRenameFocus.current) { returnRenameFocus.current = false; renameButton.current?.focus() }
  }, [editing])
  const closeInspector = React.useCallback(() => {
    setInspector(undefined)
    const approval = approvalToggle.current
    const trigger = inspector === "approval" && approval?.getClientRects().length ? approval : inspectorToggle.current
    trigger?.focus()
  }, [inspector])
  React.useLayoutEffect(() => roomEscape.register("inspector", () => {
    if (!showInspector || !inspectorToggle.current?.getClientRects().length) return false
    closeInspector()
    return true
  }), [roomEscape, showInspector, closeInspector])
  React.useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !roomEscape.dismiss()) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  }, [roomEscape])
  async function run(kind: NonNullable<typeof operation>, task: (signal: AbortSignal) => Promise<RoomOwnerOpenError | void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller; setOperation(kind)
    if (kind !== "open") setFailure(undefined)
    try {
      const message = await task(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      if (!controller.signal.aborted) setFailure(message ? { message, retry: () => void run(kind, task) } : undefined)
    }
    catch { if (!controller.signal.aborted && kind !== "open") setFailure(kind) }
    finally { pending.current = null; if (!controller.signal.aborted) setOperation(undefined) }
  }
  const ownerFailure = typeof failure === "object" ? failure : undefined
  const room = detail?.room
  const hasPendingApproval = detail?.memberStatus.some(member => member.state === "awaiting_approval")
  const currentApproval = approval && detail?.memberStatus.some(member => approvalKey(member) === approval.key) ? approval : undefined
  React.useLayoutEffect(() => {
    if (!approval || currentApproval) return
    const stale = approvalRequest.current
    stale?.abort()
    approvalRequest.current = null
    if (pending.current === stale) pending.current = null
    setApproval(undefined)
  }, [approval, currentApproval])
  React.useLayoutEffect(() => {
    if (room?.archived && archivedSendRejected) restoreButton.current?.focus()
    else if (room && !room.archived && focusRestoredRoom.current) {
      focusRestoredRoom.current = false
      heading.current?.focus()
    }
  }, [room?.archived, archivedSendRejected])
  const owner = room && snapshot.conversations.find(item => item.sessionId === room.ownerSessionId)
  const workspace = room && (snapshot.workspaces.find(item => item.path === room.workspacePath)?.name
    ?? (owner?.workspace.path === room.workspacePath ? owner.workspace.name : undefined)
    ?? room.workspacePath.split(/[\\/]/u).filter(Boolean).at(-1) ?? room.workspacePath)
  const ownerTitle = owner && (owner.title || `${owner.workspace.name} · ${new Intl.DateTimeFormat(language, {
    dateStyle: "medium", timeStyle: "short",
  }).format(owner.createdAt)}`)
  const cancelRename = React.useCallback(() => {
    setFailure(current => current === "rename" ? undefined : current)
    returnRenameFocus.current = true; edit(false)
  }, [])
  React.useLayoutEffect(() => roomEscape.register("rename", () => {
    if (!editing || !renameForm.current?.contains(document.activeElement)) return false
    if (!busy) cancelRename()
    return true
  }), [roomEscape, editing, busy, cancelRename])
  const mutate = (action: RoomAction) => void run(action.action, async signal => {
    const updated = await requestRoom<Room>(signal, { action })
    if (signal.aborted) return
    detailRefresh.cancel()
    setDetail(current => current && { ...current, room: updated })
    if (action.action === "rename") { returnRenameFocus.current = true; setRenamed(true) }
    if (action.action === "restore") {
      focusRestoredRoom.current = true
      setArchivedSendRejected(false)
      setInspector(undefined)
    }
    edit(false); reload(); updateRoom(updated, action.action)
  })
  function onArchived() {
    detailRefresh.cancel()
    setArchivedSendRejected(true)
    setDetail(current => current && { ...current, room: { ...current.room, archived: true } })
    edit(false); reload(); updateRoom({ id, archived: true }, "send-rejected")
  }
  const restore = () => mutate({ action: "restore", roomId: id })
  const stop = () => void run("stop", async signal => {
    setStopResult(undefined)
    const result = await requestRoom<StopRoomResult>(signal, { action: { action: "stop", roomId: id } })
    if (signal.aborted) return
    detailRefresh.cancel()
    setStopResult(result)
    reload()
  })
  async function openTask(key: string, sessionId: string) {
    if (pending.current || !detail?.memberStatus.some(member => approvalKey(member) === key)) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
    pending.current = approvalRequest.current = controller
    setApproval({ key, phase: "opening" })
    try {
      await openRoomTask(sessionId, signal, open)
      if (!controller.signal.aborted) setApproval(undefined)
    } catch {
      if (!controller.signal.aborted) setApproval({ key, phase: "failed" })
    } finally {
      if (pending.current === controller) pending.current = null
      if (approvalRequest.current === controller) approvalRequest.current = null
    }
  }
  return h(RoomEscapeContext.Provider, { value: roomEscape },
    h("article", { className: "bureau-room-thread", "aria-label": room?.title },
      h("header", { className: "bureau-room-thread-header" },
        button(t("roomsBack", labels), { ref: backButton, className: "bureau-room-back", onClick: goBack }),
        room && (editing && !room.archived ? h("form", { ref: renameForm, className: "bureau-room-rename", onSubmit: (event: React.FormEvent) => {
          event.preventDefault()
          if (title.trim() && !busy) mutate({ action: "rename", roomId: id, title })
        } },
        h("input", { ref: titleInput, className: "bureau-input", "aria-label": t("roomTitle", labels), value: title, readOnly: busy,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) }),
        button(t("save"), { type: "submit", disabled: busy || !title.trim() }),
        button(t("roomCancel"), { disabled: busy, onClick: cancelRename }))
          : h(React.Fragment, null, h("h2", { ref: heading, tabIndex: -1 }, room.title), !room.archived && button(
            h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.4,
              strokeLinejoin: "round", "aria-hidden": true }, h("path", { d: "m3 10.5 7.9-7.9 2.5 2.5L5.5 13H3Zm6.5-6.5L12 6.5" })),
            { ref: renameButton, ghost: true, className: "bureau-room-rename-trigger", disabled: busy,
              "aria-label": t("roomRename", labels), title: t("roomRename", labels),
              onClick: () => { setTitle(room.title); setRenamed(false); edit(true) } }))),
         hasPendingApproval && button(h(React.Fragment, null, h(MemberStatusIcon, { state: "awaiting_approval" }), t("roomStatus_awaiting_approval")),
           { ref: approvalToggle, className: "bureau-room-approval-toggle", "aria-expanded": inspector === "approval",
             "aria-controls": inspectorId, onClick: () => inspector === "approval" ? closeInspector() : setInspector("approval") }),
         detail && button(t("roomDetails"), { ref: inspectorToggle, className: "bureau-room-inspector-toggle",
           "aria-expanded": showInspector, "aria-controls": inspectorId, onClick: () => showInspector ? closeInspector() : setInspector("details") })),
      room && h("div", { className: "bureau-room-thread-meta" },
        h("span", { title: room.workspacePath, className: "bureau-room-meta-workspace" },
          h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3,
            strokeLinejoin: "round", "aria-hidden": true }, h("path", { d: "M2 4h4l1.5 1.5H14v7H2Z" })), workspace),
        h("span", { "aria-hidden": true }, "·"),
        h("button", { className: "bureau-room-owner-link", type: "button", disabled: busy, title: ownerTitle,
          onClick: () => void run("open", openRoomOwner(room.ownerSessionId, open)) },
        ownerTitle ? t("roomOwnerTitle", { coordinator: labels.coordinator, title: ownerTitle }) : t("roomOwner", labels)),
        operation === "open" && h("span", { role: "status" }, t("roomOwnerOpening"))),
      ownerFailure && h(PageLoadFailure, { message: t(ownerFailure.message), retryLabel: t("retry"), retry: ownerFailure.retry, busy }),
       detailFailed && h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: reload }),
       failure === "rename" && h("p", { className: "bureau-room-list-note", role: "alert" }, t("failed")),
       h(InlineStatus, { message: renamed ? t("roomRenamed") : undefined }),
       h(InlineStatus, { message: restored }),
       !detail && !detailFailed && h(PageLoading, { message: t("roomsLoading", labels) }),
       room?.archived && h("div", { className: "bureau-room-readonly" },
         h("span", { role: archivedSendRejected ? "alert" : undefined }, t(archivedSendRejected ? "messageRoomArchived" : "roomArchiveReadOnly", labels)),
         button(t("roomRestore"), { ref: restoreButton, disabled: busy, onClick: restore }),
         failure === "restore" && h("span", { role: "alert" }, t("failed"))),
       detail && h(RoomMessages, { detail, labels, t, language, activity, visible: showThread, memory, directory, onArchived })),
    detail && h(RoomInspector, { id: inspectorId, detail, labels, t, language,
         shown: showInspector, focusParticipants: inspector === "approval", dismiss: closeInspector, busy: busy || editing, archivePending: operation === "archive",
        mutationFailed: failure === "archive" || failure === "restore",
         stop, stopPending: operation === "stop", stopResult, stopFailed: failure === "stop",
        archive: () => mutate({ action: "archive", roomId: id }), restore, openTask,
        openingApproval: currentApproval?.phase === "opening" ? currentApproval.key : undefined,
        failedApproval: currentApproval?.phase === "failed" ? currentApproval.key : undefined }))
}
