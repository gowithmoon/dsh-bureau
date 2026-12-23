import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import { roomsPath, type MessagePage, type ProgressCard, type Room, type RoomMessage } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"

const h = React.createElement
export const roomActivityStyles = `
  .bureau-progress {margin-block:12px}
  .bureau-progress summary {cursor:pointer;font-weight:600}
  .bureau-step {display:inline-block;border:1px solid currentColor;border-radius:.5em;padding:0 .4em;font-size:.875em}
  .bureau-step-running {border-style:dashed} .bureau-step-done {opacity:.75}
  .bureau-step-blocked {border-width:2px} .bureau-step-failed {border-width:3px}
  .bureau-message-text {white-space:pre-wrap;overflow-wrap:anywhere;margin-block:4px 12px}
  .bureau-message-list {list-style:none;padding:0}
  .bureau-message-list time {margin-inline-start:.6em;font-size:.875em}
  .bureau-compose textarea {display:block;width:100%;box-sizing:border-box;margin-block:6px;resize:vertical}
`

export function RoomProgress({ label, t, progress }: { label: string; t: Translate; progress: ProgressCard | null }) {
  return h("details", { className: "bureau-progress", open: true }, h("summary", null, label),
    progress?.steps.length ? h("ol", null, progress.steps.map((step, index) => h("li", { key: index },
      h("strong", null, step.title), " ", h("span", { className: `bureau-step bureau-step-${step.status}` }, t(`progress_${step.status}`)),
      step.detail && h("p", { className: "bureau-message-text" }, step.detail))))
      : h("p", null, t("progressEmpty", { progress: label })))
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

interface History { messages: RoomMessage[]; older: boolean }
export function RoomMessages({ room, labels, t, language, activity }: { room: Room; labels: Labels; t: Translate; language: string; activity: number }) {
  const [history, setHistory] = React.useState<History>()
  const current = React.useRef<History | undefined>(undefined)
  const [olderLoading, setOlderLoading] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [draft, setDraft] = React.useState("")
  const [sending, setSending] = React.useState(false)
  const [sendFailed, setSendFailed] = React.useState(false)
  const [revision, refresh] = React.useReducer((x: number) => x + 1, 0)
  const pendingHistory = React.useRef<AbortController | undefined>(undefined)
  const pendingSend = React.useRef<AbortController | undefined>(undefined)
  React.useEffect(() => () => { pendingHistory.current?.abort(); pendingSend.current?.abort() }, [])

  function store(next: History) { current.current = next; setHistory(next) }
  React.useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    async function load() {
      const start = current.current?.messages[0]?.seq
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
          afterSeq = result.messages.at(-1)!.seq
        }
        if (!controller.signal.aborted) {
          const loaded = current.current!
          store({ messages: [...loaded.messages.filter(message => message.seq < start), ...refreshed], older: loaded.older })
        }
      }
      if (!controller.signal.aborted) setFailed(false)
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [room.id, activity, revision])

  async function loadOlder() {
    const beforeSeq = current.current?.messages[0]?.seq
    if (pendingHistory.current || beforeSeq === undefined) return
    const controller = new AbortController()
    pendingHistory.current = controller; setOlderLoading(true); setFailed(false)
    try {
      const result = await page(room.id, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]), { beforeSeq })
      if (!controller.signal.aborted) store({ messages: [...result.messages, ...current.current!.messages], older: result.hasMore })
    } catch { if (!controller.signal.aborted) setFailed(true) }
    finally { pendingHistory.current = undefined; if (!controller.signal.aborted) { setOlderLoading(false); refresh() } }
  }

  async function send(event: React.FormEvent) {
    event.preventDefault()
    if (pendingSend.current || !draft.trim()) return
    const controller = new AbortController()
    pendingSend.current = controller; setSending(true); setSendFailed(false)
    try {
      const response = await fetch(new URL(roomsPath, document.baseURI), {
        method: "POST", credentials: "same-origin", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
        body: JSON.stringify({ action: "send", roomId: room.id, content: draft }),
      })
      if (!response.ok) throw new Error("Send failed")
      if (!controller.signal.aborted) { setDraft(""); refresh() }
    } catch { if (!controller.signal.aborted) setSendFailed(true) }
    finally { pendingSend.current = undefined; if (!controller.signal.aborted) setSending(false) }
  }

  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const author = (message: RoomMessage) => message.senderName ?? (message.senderKind === "coordinator" ? labels.coordinator
    : message.senderKind === "employee" ? labels.employee : t(`message_${message.senderKind}`))
  return h("section", null, h("h4", null, t("roomMessages")),
    failed && h("p", { role: "alert" }, t("failed"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    !failed && !history && h("p", { role: "status" }, t("messagesLoading")),
    history?.older && h("button", { type: "button", disabled: olderLoading, onClick: () => void loadOlder() }, t("messagesOlder")),
    history && (history.messages.length ? h("ol", { className: "bureau-message-list" }, history.messages.map(message => h("li", { key: message.id },
      h("strong", null, author(message)), message.senderDeleted && ` (${t("messageDeleted")})`,
      message.kind === "report" && ` · ${labels.report}`,
      h("time", { dateTime: new Date(message.createdAt).toISOString() }, date.format(message.createdAt)),
      h("p", { className: "bureau-message-text" }, message.content)))) : h("p", null, t("messagesEmpty"))),
    !room.archived && h("form", { className: "bureau-compose", onSubmit: event => void send(event) },
      h("label", null, t("messageDraft"), h("textarea", { rows: 3, maxLength: 32_000, value: draft, disabled: sending,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value) })),
      h("button", { type: "submit", disabled: sending || !draft.trim() }, t("messageSend")),
      sendFailed && h("p", { role: "alert" }, t("failed"))))
}
