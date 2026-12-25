import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { DirectorySnapshot } from "../shared/directory.js"
import { groupRoomMessages } from "../shared/room-message-groups.js"
import type { RoomDetails } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { RoomAvatar } from "./room-avatar.js"
import { RoomComposer } from "./room-composer.js"
import { mergeRoomMessagePage, readRoomMessagePage, readRoomMessageUpdates, type RoomMessageHistory } from "./room-message-request.js"
import { roomMessageAuthor, splitRoomMentions } from "./room-message-view.js"
import type { Draft } from "./room-send.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"
import { button, EmptyState } from "./workbench-controls.js"

const h = React.createElement
export interface RoomDirectory { snapshot: DirectorySnapshot; requestedAt: number }
export interface RoomThreadMemory {
  draft: Draft
  history?: RoomMessageHistory
  scroll?: { top: number; atEnd: boolean }
}

export function RoomMessages({ detail, labels, t, language, activity, visible, memory, directory, onArchived }: {
  detail: RoomDetails; labels: Labels; t: Translate; language: string; activity: number
  visible: boolean; memory: RoomThreadMemory; directory?: RoomDirectory; onArchived(): void
}) {
  const { room, participants, wakeWarnings } = detail
  const [history, setHistory] = React.useState(memory.history)
  const [olderLoading, setOlderLoading] = React.useState(false)
  const [updatesFailed, setUpdatesFailed] = React.useState(false)
  const [olderFailed, setOlderFailed] = React.useState(false)
  const [revision, refresh] = React.useReducer((x: number) => x + 1, 0)
  const pendingHistory = React.useRef<AbortController | undefined>(undefined)
  const scrollBox = React.useRef<HTMLDivElement>(null)
  const prependHeight = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => pendingHistory.current?.abort(), [])

  function store(next: RoomMessageHistory) { memory.history = next; setHistory(next) }
  React.useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    void readRoomMessageUpdates(room.id, signal, memory.history).then(result => {
      if (controller.signal.aborted) return
      signal.throwIfAborted()
      store(mergeRoomMessagePage(memory.history, result, "append"))
      setUpdatesFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setUpdatesFailed(true) })
    return () => controller.abort()
  }, [room.id, activity, revision, memory])

  const rememberScroll = React.useCallback((element: HTMLElement) => {
    if (!element.clientHeight) return
    memory.scroll = { top: element.scrollTop, atEnd: element.scrollHeight - element.clientHeight - element.scrollTop <= 2 }
  }, [memory])
  React.useLayoutEffect(() => {
    const element = scrollBox.current
    if (!history || !element?.clientHeight) { prependHeight.current = undefined; return }
    const previousHeight = prependHeight.current
    prependHeight.current = undefined
    element.scrollTop = previousHeight !== undefined ? (memory.scroll?.top ?? 0) + element.scrollHeight - previousHeight
      : !memory.scroll || memory.scroll.atEnd ? element.scrollHeight : memory.scroll.top
    rememberScroll(element)
  }, [history, visible, memory, rememberScroll])

  async function loadOlder() {
    const beforeSeq = memory.history?.older ? memory.history.messages[0]?.seq : undefined
    if (pendingHistory.current || beforeSeq === undefined) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    pendingHistory.current = controller; setOlderLoading(true)
    try {
      const result = await readRoomMessagePage(room.id, signal, { beforeSeq })
      if (controller.signal.aborted) return
      signal.throwIfAborted()
      const next = mergeRoomMessagePage(memory.history, result, "prepend")
      if (next !== memory.history && scrollBox.current?.clientHeight) prependHeight.current = scrollBox.current.scrollHeight
      store(next)
      setOlderFailed(false)
    } catch { if (!controller.signal.aborted) setOlderFailed(true) }
    finally { pendingHistory.current = undefined; if (!controller.signal.aborted) setOlderLoading(false) }
  }

  const knownPeople = new Map(directory?.snapshot.employees.map(person => [person.id, person.name]))
  for (const person of participants) knownPeople.set(person.id, person.name)
  knownPeople.set("coordinator", labels.coordinator)
  return h(React.Fragment, null,
    updatesFailed && h(PageLoadFailure, { message: t(history ? "messagesUpdatesFailed" : "messagesLoadFailed"),
      retryLabel: t(history ? "messagesRetryUpdates" : "messagesRetryInitial"), retry: refresh }),
    h("div", { ref: scrollBox, className: "bureau-room-timeline", role: "region", tabIndex: 0, "aria-label": t("roomMessages"),
      onScroll: (event: React.UIEvent<HTMLDivElement>) => rememberScroll(event.currentTarget) },
      olderFailed && h(PageLoadFailure, { message: t("messagesOlderFailed"), retryLabel: t("messagesRetryOlder"), retry: () => void loadOlder(), busy: olderLoading }),
      !updatesFailed && !history && h(PageLoading, { message: t("messagesLoading") }),
      history?.older && h("div", { className: "bureau-room-older" },
        button(t("messagesOlder"), { disabled: olderLoading, onClick: () => void loadOlder() })),
      history && (history.messages.length
        ? h(MessageTimeline, { history, participants, peopleNames: knownPeople, directory, labels, t, language })
        : h(EmptyState, { className: "bureau-room-messages-empty", message: t("messagesEmpty") }))),
    !!wakeWarnings?.length && h("div", { className: "bureau-room-warnings" }, wakeWarnings.map(({ target, code }) =>
      h("p", { key: target, role: "alert" }, t(`message_${code}`, { target: knownPeople.get(target) ?? target })))),
    h(RoomComposer, { detail, labels, t, language, directory: directory?.snapshot, memory, onSent: refresh, onArchived }))
}

function MessageTimeline({ history, participants, peopleNames, directory, labels, t, language }: {
  history: RoomMessageHistory; participants: RoomDetails["participants"]; peopleNames: ReadonlyMap<string, string>
  directory?: RoomDirectory; labels: Labels; t: Translate; language: string
}) {
  const time = new Intl.DateTimeFormat(language, { timeStyle: "short" })
  const fullTime = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const people = new Map(participants.map(person => [person.id, person]))
  const employees = directory && new Map(directory.snapshot.employees.map(person => [person.id, person]))
  const groups = groupRoomMessages(history.messages, language, new Date())
  return h("ol", { className: "bureau-room-message-list" }, groups.flatMap(group => [
    h("li", { key: group.key, className: "bureau-room-day" }, group.day === "date" ? group.date : t(`messageDay_${group.day}`)),
    ...group.messages.map(message => {
       const { senderKind, senderEmployeeId, senderName, createdAt, kind } = message
       const { deleted: senderDeleted, title: senderTitle } = roomMessageAuthor(message,
         senderEmployeeId ? history.authors?.get(senderEmployeeId) : undefined,
         directory && senderEmployeeId ? { requestedAt: directory.requestedAt, employee: employees?.get(senderEmployeeId) } : undefined)
      const coordinator = senderKind === "coordinator"
      const person = senderEmployeeId && !senderDeleted ? people.get(senderEmployeeId) : undefined
       const name = senderName ?? (coordinator ? labels.coordinator : senderKind === "employee" ? labels.employee : t(`message_${senderKind}`))
       const clock = h("time", { dateTime: new Date(createdAt).toISOString(), title: fullTime.format(createdAt) }, time.format(createdAt))
       if (kind === "system" && message.notice === "silent" && senderName) {
         return h("li", { key: message.id, className: "bureau-room-system-message" }, t("message_silent", { name: senderName, report: labels.report }), " ", clock)
       }
      const text = splitRoomMentions(message, peopleNames).map(({ text, mention }, index) =>
        mention ? h("mark", { key: index, className: "bureau-room-mention" }, text) : text)
      if (kind === "system") return h("li", { key: message.id, className: "bureau-room-system-message" }, text, " ", clock)
      return h("li", { key: message.id, className: `bureau-room-message bureau-room-message-${kind}` },
        h(RoomAvatar, { name: senderKind === "user" ? t("messageUserAvatar") : name,
           kind: senderKind === "system" ? undefined : senderKind, color: person?.color, deleted: senderDeleted }),
        h("div", { className: "bureau-room-message-main" },
          h("div", { className: "bureau-room-message-meta" }, h("strong", null, name),
             senderDeleted ? h("span", null, t("messageDeletedAuthor")) : senderTitle && h("span", null, senderTitle),
            (kind === "report" || kind === "error") && h("span", { className: "bureau-room-message-badge" },
              h(MessageBadgeIcon, { kind }), kind === "report" ? labels.report : t("message_error")), clock),
          h("p", { className: "bureau-room-message-text" }, text)))
    }),
  ]))
}

function MessageBadgeIcon({ kind }: { kind: "report" | "error" }) {
  return h("svg", { width: 13, height: 13, viewBox: "0 0 24 24", "aria-hidden": true, fill: "none",
    stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" },
  h("path", { d: kind === "report" ? "M7 3.5h7l4 4v13H7zM14 3.5v4h4M10 12.5h5M10 16h5"
    : "M12 4.5l8.5 15h-17zM12 10v4M12 16.8v.2" }))
}
