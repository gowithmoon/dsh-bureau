import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { DirectorySnapshot } from "../shared/directory.js"
import { roomsPath, type MessagePage, type RoomDetails, type RoomMessage } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { RoomAvatar } from "./room-avatar.js"
import { RoomComposer } from "./room-composer.js"
import { groupRoomMessages, splitRoomMentions } from "./room-message-view.js"
import type { Draft } from "./room-send.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"

const h = React.createElement
interface History { messages: RoomMessage[]; older: boolean }
export interface RoomThreadMemory {
  draft: Draft
  history?: History
  scroll?: { top: number; atEnd: boolean }
}

async function page(roomId: string, signal: AbortSignal, boundary?: { beforeSeq: number } | { afterSeq: number }): Promise<MessagePage> {
  const url = new URL(roomsPath, document.baseURI)
  url.searchParams.set("id", roomId)
  url.searchParams.set("view", "messages")
  if (boundary) for (const [key, seq] of Object.entries(boundary)) url.searchParams.set(key, String(seq))
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store" })
  if (!response.ok) throw new Error("Message request failed")
  return response.json()
}

export function RoomMessages({ detail, labels, t, language, activity, visible, memory, directory }: {
  detail: RoomDetails; labels: Labels; t: Translate; language: string; activity: number
  visible: boolean; memory: RoomThreadMemory; directory?: DirectorySnapshot
}) {
  const { room, participants, wakeWarnings } = detail
  const [history, setHistory] = React.useState(memory.history)
  const [olderLoading, setOlderLoading] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [revision, refresh] = React.useReducer((x: number) => x + 1, 0)
  const pendingHistory = React.useRef<AbortController | undefined>(undefined)
  const scrollBox = React.useRef<HTMLDivElement>(null)
  const prependHeight = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => pendingHistory.current?.abort(), [])

  function store(next: History) { memory.history = next; setHistory(next) }
  React.useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    async function load() {
      const start = memory.history?.messages[0]?.seq
      if (start === undefined) {
        const result = await page(room.id, signal)
        if (!controller.signal.aborted) store({ messages: result.messages, older: result.hasMore })
      } else {
        const refreshed: RoomMessage[] = []
        let afterSeq = start - 1
        for (;;) {
          const result = await page(room.id, signal, { afterSeq })
          refreshed.push(...result.messages)
          if (!result.hasMore || !result.messages.length) break
          afterSeq = result.nextAfterSeq
        }
        if (!controller.signal.aborted) {
          const loaded = memory.history!
          store({ messages: [...loaded.messages.filter(message => message.seq < start), ...refreshed], older: loaded.older })
        }
      }
      if (!controller.signal.aborted) setFailed(false)
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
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
    const beforeSeq = memory.history?.messages[0]?.seq
    if (pendingHistory.current || beforeSeq === undefined) return
    const controller = new AbortController()
    pendingHistory.current = controller; setOlderLoading(true); setFailed(false)
    try {
      const result = await page(room.id, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), { beforeSeq })
      if (!controller.signal.aborted) {
        if (scrollBox.current?.clientHeight) prependHeight.current = scrollBox.current.scrollHeight
        store({ messages: [...result.messages, ...memory.history!.messages], older: result.hasMore })
      }
    } catch { if (!controller.signal.aborted) setFailed(true) }
    finally { pendingHistory.current = undefined; if (!controller.signal.aborted) { setOlderLoading(false); refresh() } }
  }

  const knownPeople = new Map(directory?.employees.map(person => [person.id, person.name]))
  for (const person of participants) knownPeople.set(person.id, person.name)
  knownPeople.set("coordinator", labels.coordinator)
  return h(React.Fragment, null,
    h("div", { ref: scrollBox, className: "bureau-room-timeline", role: "region", tabIndex: 0, "aria-label": t("roomMessages"),
      onScroll: (event: React.UIEvent<HTMLDivElement>) => rememberScroll(event.currentTarget) },
      failed && h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: refresh }),
      !failed && !history && h(PageLoading, { message: t("messagesLoading") }),
      history?.older && h("button", { type: "button", className: "bureau-button bureau-room-older", disabled: olderLoading,
        onClick: () => void loadOlder() }, t("messagesOlder")),
      history && (history.messages.length
        ? h(MessageTimeline, { messages: history.messages, participants, peopleNames: knownPeople, labels, t, language })
        : h("p", { className: "bureau-room-messages-empty" }, t("messagesEmpty")))),
    !!wakeWarnings?.length && h("div", { className: "bureau-room-warnings" }, wakeWarnings.map(({ target, code }) =>
      h("p", { key: target, role: "alert" }, t(`message_${code}`, { target: knownPeople.get(target) ?? target })))),
    !room.archived && h(RoomComposer, { detail, labels, t, language, directory, memory, onSent: refresh }))
}

function MessageTimeline({ messages, participants, peopleNames, labels, t, language }: {
  messages: RoomMessage[]; participants: RoomDetails["participants"]; peopleNames: ReadonlyMap<string, string>; labels: Labels; t: Translate; language: string
}) {
  const time = new Intl.DateTimeFormat(language, { timeStyle: "short" })
  const fullTime = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const people = new Map(participants.map(person => [person.id, person]))
  const groups = groupRoomMessages(messages, language, new Date())
  return h("ol", { className: "bureau-room-message-list" }, groups.flatMap(group => [
    h("li", { key: group.key, className: "bureau-room-day" }, group.day === "date" ? group.date : t(`messageDay_${group.day}`)),
    ...group.messages.map(message => {
      const { senderKind, senderEmployeeId, senderName, senderTitle, senderDeleted, createdAt, kind } = message
      const coordinator = senderKind === "coordinator"
      const person = senderEmployeeId && !senderDeleted ? people.get(senderEmployeeId) : undefined
      const name = senderName ?? (coordinator ? labels.coordinator : senderKind === "employee" ? labels.employee : t(`message_${senderKind}`))
      const clock = h("time", { dateTime: new Date(createdAt).toISOString(), title: fullTime.format(createdAt) }, time.format(createdAt))
      const text = splitRoomMentions(message, peopleNames).map(({ text, mention }, index) =>
        mention ? h("mark", { key: index, className: "bureau-room-mention" }, text) : text)
      if (kind === "system") return h("li", { key: message.id, className: "bureau-room-system-message" }, text, " ", clock)
      return h("li", { key: message.id, className: `bureau-room-message bureau-room-message-${kind}` },
        h(RoomAvatar, { name: senderKind === "user" ? t("messageUserAvatar") : name,
          kind: senderKind === "system" ? undefined : senderKind, color: person?.color, deleted: senderDeleted }),
        h("div", { className: "bureau-room-message-main" },
          h("div", { className: "bureau-room-message-meta" }, h("strong", null, name),
            senderDeleted ? h("span", null, t("messageDeletedAuthor")) : (senderTitle || person?.title) && h("span", null, senderTitle || person?.title),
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
