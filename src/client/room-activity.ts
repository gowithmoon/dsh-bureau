import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { DirectorySnapshot } from "../shared/directory.js"
import { roomsPath, type MessagePage, type RoomDetails, type RoomMessage } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { RoomComposer } from "./room-composer.js"
import { groupRoomMessages, splitRoomMentions } from "./room-message-view.js"
import type { Draft } from "./room-send.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"
import { SessionRoleIcon } from "./session-roles.js"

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
  const names = new Set([labels.coordinator, ...participants.map(person => person.name)])
  for (const message of history?.messages ?? []) {
    if (message.senderName) names.add(message.senderName)
    for (const id of message.mentions) {
      const name = knownPeople.get(id)
      if (name) names.add(name)
    }
  }
  return h(React.Fragment, null,
    h("div", { ref: scrollBox, className: "bureau-room-timeline", role: "region", tabIndex: 0, "aria-label": t("roomMessages"),
      onScroll: (event: React.UIEvent<HTMLDivElement>) => rememberScroll(event.currentTarget) },
      failed && h(PageLoadFailure, { message: t("failed"), retryLabel: t("retry"), retry: refresh }),
      !failed && !history && h(PageLoading, { message: t("messagesLoading") }),
      history?.older && h("button", { type: "button", className: "bureau-button bureau-room-older", disabled: olderLoading,
        onClick: () => void loadOlder() }, t("messagesOlder")),
      history && (history.messages.length
        ? h(MessageTimeline, { messages: history.messages, participants, names: [...names], labels, t, language })
        : h("p", { className: "bureau-room-messages-empty" }, t("messagesEmpty")))),
    !!wakeWarnings?.length && h("div", { className: "bureau-room-warnings" }, wakeWarnings.map(({ target, code }) =>
      h("p", { key: target, role: "alert" }, t(`message_${code}`, { target: knownPeople.get(target) ?? target })))),
    !room.archived && h(RoomComposer, { detail, labels, t, language, directory, memory, onSent: refresh }))
}

function MessageTimeline({ messages, participants, names, labels, t, language }: {
  messages: RoomMessage[]; participants: RoomDetails["participants"]; names: string[]; labels: Labels; t: Translate; language: string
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
      const text = splitRoomMentions(message.content, names).map(({ text, mention }, index) =>
        mention ? h("mark", { key: index, className: "bureau-room-mention" }, text) : text)
      if (kind === "system") return h("li", { key: message.id, className: "bureau-room-system-message" }, text, " ", clock)
      return h("li", { key: message.id, className: `bureau-room-message bureau-room-message-${kind}` },
        h("span", { className: `bureau-room-avatar${coordinator ? " bureau-room-avatar-coordinator" : ""}${senderDeleted ? " bureau-room-avatar-deleted" : ""}`,
          "aria-hidden": true, style: person?.color ? { "--bureau-room-member-color": person.color } as React.CSSProperties : undefined },
        coordinator ? h(SessionRoleIcon, { kind: "coordinator", label: labels.coordinator, decorative: true }) : Array.from(name)[0]),
        h("div", { className: "bureau-room-message-main" },
          h("div", { className: "bureau-room-message-meta" }, h("strong", null, name),
            senderDeleted ? h("span", null, t("messageDeletedAuthor")) : (senderTitle || person?.title) && h("span", null, senderTitle || person?.title),
            kind === "report" && h("span", { className: "bureau-room-message-badge" }, labels.report),
            kind === "error" && h("span", { className: "bureau-room-message-badge" }, t("message_error")), clock),
          h("p", { className: "bureau-room-message-text" }, text)))
    }),
  ]))
}
