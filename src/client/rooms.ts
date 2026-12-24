import * as React from "react"
import type { Labels, CoordinatorSnapshot } from "../shared/coordinator.js"
import { roomEventsPath, roomsPath, type Room, type RoomDetails, type RoomListItem } from "../shared/rooms.js"
import { RoomMessages, roomActivityStyles } from "./room-activity.js"
import type { Translate } from "./coordinator.js"
import { openRoomOwner, type RoomOwnerOpenError } from "./coordinator-request.js"
import { InlineStatus, PageLoadFailure, PageLoading } from "./page-status.js"
import { RoomInspector, StepIcon } from "./room-inspector.js"
import { roomWorkbenchStyles } from "./room-styles.js"

const h = React.createElement
type RoomAction = { roomId: string } & ({ action: "rename"; title: string } | { action: "archive" | "restore" })
async function request<T>(signal: AbortSignal, options: { id?: string; includeArchived?: boolean; action?: RoomAction } = {}): Promise<T> {
  const url = new URL(roomsPath, document.baseURI)
  if (options.id !== undefined) url.searchParams.set("id", options.id)
  if (options.includeArchived) url.searchParams.set("includeArchived", "true")
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store",
    ...(options.action && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
      body: JSON.stringify(options.action) }),
  })
  if (!response.ok) throw new Error("Room request failed")
  return response.json()
}

interface Props {
  labels: Labels; t: Translate; language: string; snapshot: CoordinatorSnapshot
  initialRoomId?: string; consumeDestination(): void
  roomId?: string; selectRoom(id: string | undefined): void
  includeArchived: boolean; showArchived(value: boolean): void
  open(id: string, signal: AbortSignal): Promise<void>
}

export const roomStyles = `${roomActivityStyles}\n${roomWorkbenchStyles}`

export function RoomPanel(props: Props) {
  const { labels, t, language, roomId: selected, selectRoom: select, includeArchived, showArchived } = props
  const [rooms, setRooms] = React.useState<RoomListItem[]>()
  const [announcement, announce] = React.useState<{ action: "archive" | "restore"; title: string }>()
  const [showThread, showMobileThread] = React.useState(!!props.initialRoomId)
  const activeFilter = React.useRef<HTMLButtonElement>(null)
  const archiveFilter = React.useRef<HTMLButtonElement>(null)
  const list = React.useRef<HTMLUListElement>(null)
  const focusThread = React.useRef(false)
  const [failed, setFailed] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [revision, refresh] = React.useReducer((x: number) => x + 1, 0)
  const [activity, changed] = React.useReducer((x: number) => x + 1, 0)
  React.useEffect(() => {
    const events = new EventSource(new URL(roomEventsPath, document.baseURI))
    let polling: ReturnType<typeof setInterval> | undefined
    const ready = () => { clearInterval(polling); polling = undefined; changed() }
    events.addEventListener("ready", ready)
    events.addEventListener("room", changed)
    events.onerror = () => { polling ??= setInterval(changed, 2000) }
    return () => { events.close(); clearInterval(polling) }
  }, [])
  React.useEffect(() => {
    const controller = new AbortController()
    void request<RoomListItem[]>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), { includeArchived: true })
      .then(value => { if (!controller.signal.aborted) { setRooms(value); setFailed(false) } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [revision, activity])
  const active = rooms?.filter(room => !room.archived)
  const archived = rooms?.filter(room => room.archived)
  const { initialRoomId, consumeDestination } = props
  const requestedRoom = initialRoomId ? rooms?.find(room => room.id === initialRoomId) : undefined
  const archivedSegment = requestedRoom?.archived ?? includeArchived
  const visible = archivedSegment ? archived : active
  const missing = !!rooms && !!initialRoomId && !requestedRoom
  const selectedRoom = requestedRoom ?? visible?.find(room => room.id === selected) ?? visible?.[0]
  const id = selectedRoom?.id
  React.useEffect(() => {
    if (id && selected !== id) select(id)
    if (requestedRoom) {
      showArchived(requestedRoom.archived)
      consumeDestination()
    }
  }, [id, selected, select, requestedRoom, showArchived, consumeDestination])
  function selectSegment(value: boolean) {
    if (initialRoomId) consumeDestination()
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
  function updateRoom(updated: Room, action: RoomAction["action"]) {
    setRooms(current => current?.map(item => item.id === updated.id ? { ...item, ...updated } : item))
    if (action !== "rename") {
      announce({ action, title: updated.title })
      selectSegment(archivedSegment)
      requestAnimationFrame(() => (archivedSegment ? archiveFilter : activeFilter).current?.focus())
    }
    refresh()
  }
  const date = new Intl.DateTimeFormat(language, { month: "short", day: "numeric" })
  const time = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" })
  const fullDate = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const today = new Date().toDateString()
  return h("div", { className: "bureau-rooms bureau", "data-bureau-room-thread": !missing && !!id && showThread },
    h("section", { className: "bureau-room-sidebar", "aria-label": labels.room },
      h("div", { className: "bureau-room-filters", role: "group", "aria-label": t("roomsFilter", labels) },
        h("button", { type: "button", ref: activeFilter, "aria-pressed": !archivedSegment, onClick: () => selectSegment(false) },
          t("roomsActive"), active && h("span", null, active.length.toLocaleString(language))),
        h("button", { type: "button", ref: archiveFilter, "aria-pressed": archivedSegment, onClick: () => selectSegment(true) },
          t("roomArchived"), archived && h("span", null, archived.length.toLocaleString(language)))),
      h(InlineStatus, { message: announcement && t(announcement.action === "archive" ? "roomArchivedFeedback" : "roomRestoredFeedback", announcement) }),
      missing && h("p", { className: "bureau-room-list-note", role: "status" }, t("progressRoomUnavailable", labels)),
      failed && h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: refresh }),
      loading && h(PageLoading, { message: t("roomsLoading", labels) }),
      visible && !visible.length && h("p", { className: "bureau-room-list-note" },
        t(archivedSegment ? "roomsArchivedEmpty" : "roomsActiveEmpty", labels)),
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
          h("span", { title: step?.title }, step?.title ?? t("progressEmpty", labels)))))
      }))),
    id && h(RoomInfo, { ...props, key: id, id, updateRoom, activity, goBack, showThread, focusThread }))
}

function RoomInfo({ id, snapshot, labels, t, open, updateRoom, activity, language, goBack, showThread, focusThread }: Props & {
  id: string; updateRoom(room: Room, action: RoomAction["action"]): void; activity: number
  goBack(): void; showThread: boolean; focusThread: React.RefObject<boolean>
}) {
  const [detail, setDetail] = React.useState<RoomDetails>()
  const [editing, edit] = React.useState(false)
  const [showInspector, setInspector] = React.useState(false)
  const inspectorId = React.useId()
  const inspectorToggle = React.useRef<HTMLButtonElement>(null)
  const backButton = React.useRef<HTMLButtonElement>(null)
  const [title, setTitle] = React.useState("")
  const [failure, setFailure] = React.useState<"load" | RoomAction["action"] | { message: RoomOwnerOpenError; retry: () => void }>()
  const [operation, setOperation] = React.useState<"open" | "save">()
  const busy = operation !== undefined
  const [revision, reload] = React.useReducer((x: number) => x + 1, 0)
  const pending = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => pending.current?.abort(), [])
  React.useEffect(() => {
    const controller = new AbortController()
    setFailure(current => current === "load" ? undefined : current)
    void request<RoomDetails>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), { id })
      .then(value => { if (!controller.signal.aborted) setDetail(value) })
      .catch(() => { if (!controller.signal.aborted) setFailure(current => current ?? "load") })
    return () => controller.abort()
  }, [id, revision, activity])
  React.useLayoutEffect(() => {
    if (!focusThread.current) return
    focusThread.current = false
    backButton.current?.focus()
  }, [focusThread, showThread, id])
  const closeInspector = React.useCallback(() => {
    setInspector(false)
    inspectorToggle.current?.focus()
  }, [])
  React.useEffect(() => {
    if (!showInspector) return
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || !inspectorToggle.current?.getClientRects().length) return
      event.preventDefault()
      closeInspector()
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [showInspector, closeInspector])
  async function run(kind: "open" | RoomAction["action"], task: (signal: AbortSignal) => Promise<RoomOwnerOpenError | void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller; setOperation(kind === "open" ? "open" : "save")
    if (kind !== "open") setFailure(undefined)
    try {
      const message = await task(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      if (!controller.signal.aborted) setFailure(message ? { message, retry: () => void run("open", task) } : undefined)
    }
    catch { if (!controller.signal.aborted && kind !== "open") setFailure(kind) }
    finally { pending.current = null; if (!controller.signal.aborted) setOperation(undefined) }
  }
  const ownerFailure = typeof failure === "object" ? failure : undefined
  const error = failure === "load" ? h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: reload, busy })
    : failure === "rename" && h("p", { className: "bureau-room-list-note", role: "alert" }, t("failed"))
  const room = detail?.room
  const owner = room && snapshot.conversations.find(item => item.sessionId === room.ownerSessionId)
  const mutate = (action: RoomAction) => void run(action.action, async signal => {
    const updated = await request<Room>(signal, { action })
    if (signal.aborted) return
    setDetail(current => current && { ...current, room: updated })
    edit(false); reload(); updateRoom(updated, action.action)
  })
  return h(React.Fragment, null,
    h("article", { className: "bureau-room-thread", "aria-label": room?.title },
      h("header", { className: "bureau-room-thread-header" },
        h("button", { ref: backButton, type: "button", className: "bureau-button bureau-room-back", onClick: goBack }, t("roomsBack", labels)),
        room && h("h2", null, room.title),
        detail && h("button", { ref: inspectorToggle, type: "button", className: "bureau-button bureau-room-inspector-toggle",
          "aria-expanded": showInspector, "aria-controls": inspectorId, onClick: () => setInspector(value => !value) }, t("roomDetails"))),
      error,
      !detail && !error && h(PageLoading, { message: t("roomsLoading", labels) }),
      room && h("div", { className: "bureau-room-thread-body" },
        room.archived && h("strong", null, t("roomArchived")),
        editing && !room.archived ? h("form", { onSubmit: (event: React.FormEvent) => {
          event.preventDefault()
          if (title.trim()) mutate({ action: "rename", roomId: id, title })
        } }, h("label", null, t("roomTitle"), h("input", { value: title, disabled: busy,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
        h("button", { type: "submit", disabled: busy || !title.trim() }, t("save")),
        h("button", { type: "button", disabled: busy, onClick: () => edit(false) }, t("roomCancel")))
          : h("button", { type: "button", disabled: busy || room.archived, onClick: () => { setTitle(room.title); edit(true) } }, t("roomRename")),
        h("dl", null, h("dt", null, t("roomWorkspace")), h("dd", null, room.workspacePath),
          h("dt", null, t("roomOwner", labels)), h("dd", null,
            h("button", { type: "button", disabled: busy, title: room.ownerSessionId,
              onClick: () => void run("open", openRoomOwner(room.ownerSessionId, open)) }, owner?.title || t("roomOpenOwner")),
            operation === "open" && h("p", { role: "status" }, t("roomOwnerOpening")),
            ownerFailure && h("div", null,
              operation !== "open" && h("span", { role: "alert" }, t(ownerFailure.message), " "),
              h("button", { type: "button", "aria-disabled": busy, onClick: ownerFailure.retry }, t("retry"))))),
        detail && h(RoomMessages, { detail, labels, t, language, activity }))),
    detail && h(RoomInspector, { id: inspectorId, detail, labels, t, language,
      shown: showInspector, dismiss: closeInspector, busy: busy || editing, mutationFailed: failure === "archive" || failure === "restore",
      archive: () => mutate({ action: "archive", roomId: id }), restore: () => mutate({ action: "restore", roomId: id }) }))
}
