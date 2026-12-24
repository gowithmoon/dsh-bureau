import * as React from "react"
import type { Labels, CoordinatorSnapshot } from "../shared/coordinator.js"
import { roomEventsPath, roomsPath, type Room, type RoomDetails } from "../shared/rooms.js"
import { RoomMessages, RoomProgress, roomActivityStyles } from "./room-activity.js"
import { coordinatorRequest, type Translate } from "./coordinator.js"

const h = React.createElement
async function request<T>(signal: AbortSignal, id?: string, title?: string): Promise<T> {
  const url = new URL(roomsPath, document.baseURI)
  if (id !== undefined && title === undefined) url.searchParams.set("id", id)
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store",
    ...(title !== undefined && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
      body: JSON.stringify({ action: "rename", roomId: id, title }) }),
  })
  if (!response.ok) throw new Error("Room request failed")
  return response.json()
}

interface Props {
  labels: Labels; t: Translate; language: string; snapshot: CoordinatorSnapshot
  initialRoomId?: string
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
  const { labels, t, language } = props
  const [rooms, setRooms] = React.useState<Room[]>()
  const [selected, select] = React.useState(props.initialRoomId)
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
    void request<Room[]>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(value => { if (!controller.signal.aborted) setRooms(value) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [revision, activity])
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const selectedExists = rooms?.some(room => room.id === selected)
  const missing = selected !== undefined && selected === props.initialRoomId && rooms !== undefined && !selectedExists
  const id = missing ? undefined : selectedExists ? selected : rooms?.[0]?.id
  return h(React.Fragment, null, h("h2", null, labels.room),
    failed && h("p", { role: "alert" }, t("failed"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    !failed && !rooms && h("p", { role: "status" }, t("roomsLoading")),
    missing && h("p", { role: "status" }, t("progressRoomUnavailable")),
    rooms?.length === 0 && h("p", null, t("roomsEmpty", { room: labels.room, coordinator: labels.coordinator })),
    !!rooms?.length && h("div", { className: "bureau-rooms" },
      h("ul", { className: "bureau-room-list", "aria-label": labels.room }, rooms.map(room => h("li", { key: room.id },
        h("button", { type: "button", "aria-pressed": room.id === id, onClick: () => select(room.id) }, room.title,
          h("time", { dateTime: new Date(room.lastMessageAt ?? room.createdAt).toISOString() }, date.format(room.lastMessageAt ?? room.createdAt)))))),
      id && h(RoomInfo, { ...props, key: id, id, refresh, activity })))
}

function RoomInfo({ id, snapshot, labels, t, open, refresh, activity, language }: Props & { id: string; refresh(): void; activity: number }) {
  const [detail, setDetail] = React.useState<RoomDetails>()
  const [editing, edit] = React.useState(false)
  const [title, setTitle] = React.useState("")
  const [failure, setFailure] = React.useState<"load" | "open" | "save">()
  const [busy, setBusy] = React.useState(false)
  const [revision, reload] = React.useReducer((x: number) => x + 1, 0)
  const pending = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => pending.current?.abort(), [])
  React.useEffect(() => {
    const controller = new AbortController()
    setFailure(current => current === "load" ? undefined : current)
    void request<RoomDetails>(AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), id)
      .then(value => { if (!controller.signal.aborted) setDetail(value) })
      .catch(() => { if (!controller.signal.aborted) setFailure("load") })
    return () => controller.abort()
  }, [id, revision, activity])
  async function run(kind: "open" | "save", task: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller; setBusy(true); setFailure(undefined)
    try { await task(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])) }
    catch { if (!controller.signal.aborted) setFailure(kind) }
    finally { pending.current = null; if (!controller.signal.aborted) setBusy(false) }
  }
  const error = failure && h("p", { role: "alert" }, t(failure === "open" ? "openFailed" : "failed"),
    failure === "load" && h("button", { type: "button", onClick: reload }, t("retry")))
  if (!detail) return error || h("p", { role: "status" }, t("roomsLoading"))
  const { room, participants } = detail
  const owner = snapshot.conversations.find(item => item.sessionId === room.ownerSessionId)
  return h("article", { className: "bureau-room-info" }, h("h3", null, room.title), error,
    h(RoomProgress, { label: labels.progress, t, progress: detail.progress }),
    editing ? h("form", { onSubmit: (event: React.FormEvent) => {
      event.preventDefault()
      if (!title.trim()) return
      void run("save", async signal => {
        const updated = await request<Room>(signal, id, title)
        if (!signal.aborted) { setDetail({ ...detail, room: updated }); edit(false); refresh() }
      })
    } }, h("label", null, t("roomTitle"), h("input", { value: title, disabled: busy,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
    h("button", { type: "submit", disabled: busy || !title.trim() }, t("save")),
    h("button", { type: "button", disabled: busy, onClick: () => edit(false) }, t("roomCancel")))
      : h("button", { type: "button", disabled: busy || room.archived, onClick: () => { setTitle(room.title); edit(true) } }, t("roomRename")),
    h("dl", null, h("dt", null, t("roomWorkspace")), h("dd", null, room.workspacePath),
      h("dt", null, t("roomOwner", { coordinator: labels.coordinator })), h("dd", null,
        h("button", { type: "button", disabled: busy, title: room.ownerSessionId, onClick: () => void run("open", async signal => {
          await coordinatorRequest(signal, { action: "open", sessionId: room.ownerSessionId })
          if (!signal.aborted) await open(room.ownerSessionId, signal)
        }) }, owner?.title || t("roomOpenOwner")))),
    h("h4", null, t("roomParticipants")), participants.length
      ? h("ul", null, participants.map(item => h("li", { key: item.id }, [item.name, item.title, ...item.departments].filter(Boolean).join(" · "))))
      : h("p", null, t("roomNoParticipants")),
    h(RoomMessages, { detail, labels, t, language, activity }))
}
