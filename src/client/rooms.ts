import * as React from "react"
import type { Labels, CoordinatorSnapshot } from "../shared/coordinator.js"
import { roomEventsPath, roomsPath, type Room, type RoomDetails } from "../shared/rooms.js"
import { RoomMessages, RoomProgress, roomActivityStyles } from "./room-activity.js"
import type { Translate } from "./coordinator.js"
import { openRoomOwner, type RoomOwnerOpenError } from "./coordinator-request.js"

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
  initialRoomId?: string
  roomId?: string; selectRoom(id: string | undefined): void
  includeArchived: boolean; showArchived(value: boolean): void
  open(id: string, signal: AbortSignal): Promise<void>
}

export const roomStyles = `
  ${roomActivityStyles}
  .bureau-rooms {display:grid;grid-template-columns:minmax(10rem,16rem) minmax(0,1fr);gap:24px;max-width:68rem}
  .bureau-room-list {list-style:none;padding:0;margin:0}
  .bureau-room-list li {margin-block-end:8px}
  .bureau-room-list button {width:100%;text-align:start;overflow-wrap:anywhere}
  .bureau-room-list time {display:block;color:var(--dsw-alias-label-secondary);font-size:.875em}
  .bureau-room-info {overflow-wrap:anywhere}
  .bureau-room-info dd {margin:4px 0 12px}
  @media (max-width:640px) {.bureau-rooms {grid-template-columns:minmax(0,1fr);gap:12px}}
`

export function RoomPanel(props: Props) {
  const { labels, t, language, roomId: selected, selectRoom: select, includeArchived, showArchived } = props
  const [rooms, setRooms] = React.useState<Room[]>()
  const [loadedFilter, setLoadedFilter] = React.useState<boolean>()
  const [announcement, announce] = React.useState("")
  const filter = React.useRef<HTMLInputElement>(null)
  const [failed, setFailed] = React.useState(false)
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
    setFailed(false)
    void request<Room[]>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), { includeArchived })
      .then(value => { if (!controller.signal.aborted) { setRooms(value); setLoadedFilter(includeArchived) } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [revision, activity, includeArchived])
  const visible = rooms?.filter(room => includeArchived || !room.archived)
  const loading = !failed && (!visible || (!visible.length && loadedFilter !== includeArchived))
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const selectedExists = visible?.some(room => room.id === selected)
  const atRequestedRoom = selected !== undefined && selected === props.initialRoomId
  const missing = atRequestedRoom && loadedFilter === includeArchived && !selectedExists
  const id = selectedExists ? selected : atRequestedRoom ? undefined : visible?.[0]?.id
  React.useEffect(() => {
    if (selected === undefined && id !== undefined && loadedFilter === includeArchived) select(id)
  }, [selected, id, loadedFilter, includeArchived, select])
  function updateRoom(updated: Room, action: RoomAction["action"]) {
    setRooms(current => current?.map(item => item.id === updated.id ? { ...item, ...updated } : item))
    if (action !== "rename") announce(t(action === "archive" ? "roomArchivedFeedback" : "roomRestoredFeedback", { title: updated.title }))
    if (action === "archive" && !includeArchived) {
      if (atRequestedRoom) select(undefined)
      filter.current?.focus()
    }
    refresh()
  }
  return h(React.Fragment, null, h("h2", null, labels.room),
    h("label", null, h("input", { ref: filter, type: "checkbox", checked: includeArchived,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => showArchived(event.target.checked) }), " ", t("roomsShowArchived", { room: labels.room })),
    h("div", { role: "status" }, announcement),
    failed && h("p", { role: "alert" }, t("failed"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    loading && h("p", { role: "status" }, t("roomsLoading")),
    !failed && missing && h("p", { role: "status" }, t("progressRoomUnavailable", labels)),
    !failed && !loading && visible?.length === 0 && h("p", null, t(includeArchived ? "roomsEmpty" : "roomsActiveEmpty", { room: labels.room, coordinator: labels.coordinator })),
    !!visible?.length && h("div", { className: "bureau-rooms" },
      h("ul", { className: "bureau-room-list", "aria-label": labels.room }, visible.map(room => h("li", { key: room.id },
        h("button", { type: "button", "aria-pressed": room.id === id, onClick: () => select(room.id) }, room.title,
          room.archived && ` · ${t("roomArchived")}`,
          h("time", { dateTime: new Date(room.lastMessageAt ?? room.createdAt).toISOString() }, date.format(room.lastMessageAt ?? room.createdAt)))))),
      id && h(RoomInfo, { ...props, key: id, id, updateRoom, activity })))
}

function RoomInfo({ id, snapshot, labels, t, open, updateRoom, activity, language }: Props & { id: string; updateRoom(room: Room, action: RoomAction["action"]): void; activity: number }) {
  const [detail, setDetail] = React.useState<RoomDetails>()
  const [editing, edit] = React.useState(false)
  const [confirmingArchive, confirmArchive] = React.useState(false)
  const archiveAction = React.useRef<HTMLButtonElement>(null)
  const archiveCancel = React.useRef<HTMLButtonElement>(null)
  const focusArchiveControl = React.useRef(false)
  const [title, setTitle] = React.useState("")
  const [failure, setFailure] = React.useState<"load" | "save" | { message: RoomOwnerOpenError; retry: () => void }>()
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
    if (!focusArchiveControl.current || busy) return
    focusArchiveControl.current = false
    const control = confirmingArchive && !detail?.room.archived ? archiveCancel : archiveAction
    control.current?.focus()
  }, [confirmingArchive, busy, detail?.room.archived])
  async function run(kind: "open" | "save", task: (signal: AbortSignal) => Promise<RoomOwnerOpenError | void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller; setOperation(kind)
    if (kind === "save") setFailure(undefined)
    try {
      const message = await task(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      if (!controller.signal.aborted) setFailure(message ? { message, retry: () => void run("open", task) } : undefined)
    }
    catch { if (!controller.signal.aborted) setFailure("save") }
    finally { pending.current = null; if (!controller.signal.aborted) setOperation(undefined) }
  }
  const ownerFailure = typeof failure === "object" ? failure : undefined
  const error = typeof failure === "string" && h("p", { role: "alert" }, t("failed"),
    failure === "load" && h("button", { type: "button", onClick: reload, disabled: busy }, t("retry")))
  if (!detail) return error || h("p", { role: "status" }, t("roomsLoading"))
  const { room, participants } = detail
  const owner = snapshot.conversations.find(item => item.sessionId === room.ownerSessionId)
  const mutate = (action: RoomAction) => void run("save", async signal => {
    const updated = await request<Room>(signal, { action })
    if (signal.aborted) return
    if (action.action !== "rename") focusArchiveControl.current = true
    setDetail(current => current && { ...current, room: updated })
    edit(false); confirmArchive(false); reload(); updateRoom(updated, action.action)
  })
  return h("article", { className: "bureau-room-info" }, h("h3", null, room.title), error,
    room.archived && h("strong", null, t("roomArchived")),
    room.archived
      ? h("button", { ref: archiveAction, type: "button", disabled: busy, onClick: () => mutate({ action: "restore", roomId: id }) }, t("roomRestore"))
      : confirmingArchive
        ? h("fieldset", null, h("legend", null, t("roomArchive")), h("p", null, t("roomArchiveExplanation", { room: labels.room })),
          h("button", { type: "button", disabled: busy, onClick: () => mutate({ action: "archive", roomId: id }) }, t("roomArchiveConfirm")),
          h("button", { ref: archiveCancel, type: "button", disabled: busy, onClick: () => { focusArchiveControl.current = true; confirmArchive(false) } }, t("roomCancel")))
        : h("button", { ref: archiveAction, type: "button", disabled: busy || editing, onClick: () => { focusArchiveControl.current = true; confirmArchive(true) } }, t("roomArchive")),
    h(RoomProgress, { label: labels.progress, t, progress: detail.progress }),
    editing && !room.archived ? h("form", { onSubmit: (event: React.FormEvent) => {
      event.preventDefault()
      if (!title.trim()) return
      mutate({ action: "rename", roomId: id, title })
    } }, h("label", null, t("roomTitle"), h("input", { value: title, disabled: busy,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
    h("button", { type: "submit", disabled: busy || !title.trim() }, t("save")),
    h("button", { type: "button", disabled: busy, onClick: () => edit(false) }, t("roomCancel")))
      : h("button", { type: "button", disabled: busy || room.archived || confirmingArchive, onClick: () => { setTitle(room.title); edit(true) } }, t("roomRename")),
    h("dl", null, h("dt", null, t("roomWorkspace")), h("dd", null, room.workspacePath),
      h("dt", null, t("roomOwner", { coordinator: labels.coordinator })), h("dd", null,
        h("button", { type: "button", disabled: busy, title: room.ownerSessionId,
          onClick: () => void run("open", openRoomOwner(room.ownerSessionId, open)) }, owner?.title || t("roomOpenOwner")),
        operation === "open" && h("p", { role: "status" }, t("roomOwnerOpening")),
        ownerFailure && h("div", null,
          operation !== "open" && h("span", { role: "alert" }, t(ownerFailure.message), " "),
          h("button", { type: "button", "aria-disabled": busy, onClick: ownerFailure.retry }, t("retry"))))),
    h("h4", null, t("roomParticipants")), participants.length
      ? h("ul", null, participants.map(item => h("li", { key: item.id }, [item.name, item.title, ...item.departments].filter(Boolean).join(" · "))))
      : h("p", null, t("roomNoParticipants")),
    h(RoomMessages, { detail, labels, t, language, activity }))
}
