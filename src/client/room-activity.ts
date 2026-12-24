import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import { roomsPath, type MessagePage, type ProgressCard, type RoomDetails, type RoomMessage } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"

const h = React.createElement
export const progressStyles = `
  .bureau-progress {margin-block:12px;overflow-wrap:anywhere}
  .bureau-progress summary {cursor:pointer;font-weight:600}
  .bureau-step {display:inline-block;border:1px solid currentColor;border-radius:.5em;padding:0 .4em;font-size:.875em}
  .bureau-step-running {border-style:dashed} .bureau-step-done {opacity:.75}
  .bureau-step-blocked {border-width:2px} .bureau-step-failed {border-width:3px}
  .bureau-progress-detail {white-space:pre-wrap;overflow-wrap:anywhere;margin-block:4px 12px}
`
export const roomActivityStyles = `
  ${progressStyles}
  .bureau-message-text {white-space:pre-wrap;overflow-wrap:anywhere;margin-block:4px 12px}
  .bureau-message-list {list-style:none;padding:0}
  .bureau-message-list time {margin-inline-start:.6em;font-size:.875em}
  .bureau-message-error {border-inline-start:3px solid currentColor;padding-inline-start:.65em}
  .bureau-compose textarea {display:block;width:100%;box-sizing:border-box;margin-block:6px;resize:vertical}
  .bureau-mentions {display:flex;flex-wrap:wrap;gap:.4rem;list-style:none;padding:0;margin-block:.4rem}
`

export function RoomProgress({ label, t, progress, inline = false }: { label: string; t: Translate; progress: ProgressCard | null; inline?: boolean }) {
  const content = progress?.steps.length ? h("ol", null, progress.steps.map((step, index) => h("li", { key: index },
      h("strong", null, step.title), " ", h("span", { className: `bureau-step bureau-step-${step.status}` }, t(`progress_${step.status}`)),
      step.detail && h("p", { className: "bureau-progress-detail" }, step.detail))))
    : h("p", null, t("progressEmpty", { progress: label }))
  return inline ? h("div", { className: "bureau-progress" }, content)
    : h("details", { className: "bureau-progress", open: true }, h("summary", null, label), content)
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
interface Mention { id: string; start: number; end: number }
interface Draft { text: string; mentions: Mention[] }
interface Edit { text: string; start: number; end: number; kind: string }
function editDraft(previous: Draft, text: string, edit: Edit | undefined): Draft {
  if (!edit || edit.text !== previous.text) return { text, mentions: [] }
  let { start, end } = edit
  const offset = text.length - previous.text.length
  switch (edit.kind) {
    case "deleteContentBackward": case "deleteWordBackward":
      if (start === end) start += offset
      break
    case "deleteContentForward": case "deleteWordForward":
      if (start === end) end -= offset
      break
    case "deleteByCut": case "insertText": case "insertFromPaste": case "insertLineBreak":
    case "insertCompositionText":
      break
    default: return { text, mentions: [] }
  }
  if (start < 0 || end > previous.text.length || end + offset < start ||
    text.slice(0, start) !== previous.text.slice(0, start) || text.slice(end + offset) !== previous.text.slice(end))
    return { text, mentions: [] }
  return { text, mentions: previous.mentions.flatMap(mention => {
    const next = mention.end <= start ? mention
      : mention.start >= end ? { ...mention, start: mention.start + offset, end: mention.end + offset } : undefined
    // Editing at either edge must not turn a selected name into a different token.
    if (!next || (next.start > 0 && !/\s/u.test(text[next.start - 1]!)) ||
      (next.end < text.length && !/\s/u.test(text[next.end]!))) return []
    return [next]
  }) }
}
export function RoomMessages({ detail, labels, t, language, activity }: { detail: RoomDetails; labels: Labels; t: Translate; language: string; activity: number }) {
  const { room, participants, wakeWarnings } = detail
  const [history, setHistory] = React.useState<History>()
  const current = React.useRef<History | undefined>(undefined)
  const [olderLoading, setOlderLoading] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [draft, setDraft] = React.useState<Draft>({ text: "", mentions: [] })
  const [caret, setCaret] = React.useState<number>()
  const input = React.useRef<HTMLTextAreaElement>(null)
  const currentEdit = React.useRef<Edit | undefined>(undefined)
  React.useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    // Native beforeinput covers deletion; React’s synthetic beforeInput only covers text insertion.
    const capture = (event: InputEvent) => {
      const edit = { text: element.value, start: element.selectionStart, end: element.selectionEnd, kind: event.inputType }
      currentEdit.current = edit
      setTimeout(() => { if (currentEdit.current === edit) currentEdit.current = undefined }, 0)
    }
    element.addEventListener("beforeinput", capture)
    return () => element.removeEventListener("beforeinput", capture)
  }, [])
  const nextCaret = React.useRef<number | undefined>(undefined)
  React.useLayoutEffect(() => {
    if (nextCaret.current === undefined) return
    input.current?.focus()
    input.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = undefined
  }, [draft])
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
    if (room.archived || pendingSend.current || !draft.text.trim()) return
    const controller = new AbortController()
    pendingSend.current = controller; setSending(true); setSendFailed(false)
    try {
      const response = await fetch(new URL(roomsPath, document.baseURI), {
        method: "POST", credentials: "same-origin", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
        body: JSON.stringify({ action: "send", roomId: room.id, content: draft.text,
          mentions: [...new Set(draft.mentions.map(mention => mention.id))] }),
      })
      if (!response.ok) throw new Error("Send failed")
      if (!controller.signal.aborted) { setDraft({ text: "", mentions: [] }); setCaret(undefined); refresh() }
    } catch { if (!controller.signal.aborted) setSendFailed(true) }
    finally { pendingSend.current = undefined; if (!controller.signal.aborted) setSending(false) }
  }

  const targets = [{ id: "coordinator", name: labels.coordinator, title: "", departments: [] }, ...participants]
  const before = caret === undefined ? undefined : draft.text.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/u)
  const mentionStart = before && caret !== undefined ? caret - before[1]!.length - 1 : undefined
  const options = before && mentionStart !== undefined && !draft.mentions.some(item => item.start <= mentionStart && mentionStart < item.end)
    ? targets.filter(item => item.name.toLocaleLowerCase(language).includes(before[1]!.toLocaleLowerCase(language))) : []
  function insertMention(id: string, name: string) {
    if (caret === undefined || mentionStart === undefined) return
    const value = `@${name}`
    const updated = editDraft(draft, draft.text.slice(0, mentionStart) + value + " " + draft.text.slice(caret),
      { text: draft.text, start: mentionStart, end: caret, kind: "insertText" })
    if (updated.text.length > 32_000) return
    setDraft({ text: updated.text, mentions: [...updated.mentions, { id, start: mentionStart, end: mentionStart + value.length }] })
    nextCaret.current = mentionStart + value.length + 1
    setCaret(undefined)
  }
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  const author = (message: RoomMessage) => message.senderName ?? (message.senderKind === "coordinator" ? labels.coordinator
    : message.senderKind === "employee" ? labels.employee : t(`message_${message.senderKind}`))
  return h("section", null, h("h4", null, t("roomMessages")),
    failed && h("p", { role: "alert" }, t("failed"), " ", h("button", { type: "button", onClick: refresh }, t("retry"))),
    !failed && !history && h("p", { role: "status" }, t("messagesLoading")),
    history?.older && h("button", { type: "button", disabled: olderLoading, onClick: () => void loadOlder() }, t("messagesOlder")),
    history && (history.messages.length ? h("ol", { className: "bureau-message-list" }, history.messages.map(message => h("li", {
      key: message.id, className: message.kind === "error" ? "bureau-message-error" : undefined,
    },
      h("strong", null, author(message)), message.senderDeleted && ` (${t("messageDeleted")})`,
      message.kind === "report" && ` · ${labels.report}`,
      message.kind === "error" && h("strong", null, ` · ${t("message_error")}`),
      h("time", { dateTime: new Date(message.createdAt).toISOString() }, date.format(message.createdAt)),
      h("p", { className: "bureau-message-text" }, message.content)))) : h("p", null, t("messagesEmpty"))),
    wakeWarnings?.map(({ target, code }) => h("p", { key: target, role: "alert" }, target === "coordinator"
      ? t("message_owner_wake_failed", { coordinator: labels.coordinator })
      : t(`message_${code}`, { target: targets.find(item => item.id === target)?.name ?? target }))),
    h("form", { className: "bureau-compose", onSubmit: event => void send(event) },
      room.archived && h("p", null, t("roomArchiveReadOnly", { room: labels.room })),
      h("label", null, t("messageDraft"), h("textarea", { ref: input, rows: 3, maxLength: 32_000, value: draft.text, disabled: sending || room.archived,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
          const edit = currentEdit.current
          currentEdit.current = undefined
          setDraft(editDraft(draft, event.target.value, edit)); setCaret(event.target.selectionStart)
        },
        onSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) => {
          const { selectionStart, selectionEnd } = event.currentTarget
          setCaret(selectionStart === selectionEnd ? selectionStart : undefined)
        },
        onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === "Escape") setCaret(undefined) },
      })),
      !room.archived && !!options.length && h("ul", { className: "bureau-mentions", "aria-label": t("messageMention") }, options.map(item => h("li", { key: item.id },
        h("button", { type: "button", disabled: sending, onClick: () => insertMention(item.id, item.name) },
          `@${item.name}`, [item.title, ...item.departments].filter(Boolean).map(value => ` · ${value}`).join(""))))),
      h("button", { type: "submit", disabled: sending || room.archived || !draft.text.trim() }, t("messageSend")),
      !room.archived && sendFailed && h("p", { role: "alert" }, t("messageSendFailed"))))
}
