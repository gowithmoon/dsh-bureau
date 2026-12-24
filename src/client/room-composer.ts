import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { DirectorySnapshot } from "../shared/directory.js"
import { maxMessageChars, roomsPath, type RoomDetails } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import type { RoomThreadMemory } from "./room-activity.js"
import { previewRoomWake } from "./room-message-view.js"
import { sendRoomDraft, type Draft, type SendError } from "./room-send.js"

const h = React.createElement
interface Edit { text: string; start: number; end: number; kind: string }
function editDraft(previous: Draft, text: string, edit: Edit | undefined): Draft {
  if (text === previous.text) return previous
  if (!edit || edit.text !== previous.text) return { text, mentions: [] }
  let { start, end } = edit
  const offset = text.length - previous.text.length
  if (start === end && edit.kind.startsWith("delete")) {
    if (edit.kind.endsWith("Backward")) start += offset
    else end -= offset
  }
  if (start < 0 || end > previous.text.length || end + offset < start ||
    text.slice(0, start) !== previous.text.slice(0, start) || text.slice(end + offset) !== previous.text.slice(end))
    return { text, mentions: [] }
  return { text, mentions: previous.mentions.flatMap(mention => {
    const next = mention.end <= start ? mention
      : mention.start >= end ? { ...mention, start: mention.start + offset, end: mention.end + offset } : undefined
    if (!next || (next.start > 0 && !/\s/u.test(text[next.start - 1]!)) ||
      (next.end < text.length && !/\s/u.test(text[next.end]!))) return []
    return [next]
  }) }
}

export function RoomComposer({ detail, labels, t, language, directory, memory, onSent }: {
  detail: RoomDetails; labels: Labels; t: Translate; language: string; directory?: DirectorySnapshot
  memory: RoomThreadMemory; onSent(): void
}) {
  const { room, participants } = detail
  const [draft, setDraft] = React.useState(memory.draft)
  const [caret, setCaret] = React.useState<number>()
  const [highlight, setHighlight] = React.useState(-1)
  const [sending, setSending] = React.useState(false)
  const [sendError, setSendError] = React.useState<SendError>()
  const input = React.useRef<HTMLTextAreaElement>(null)
  const form = React.useRef<HTMLFormElement>(null)
  const edit = React.useRef<Edit | undefined>(undefined)
  const nextCaret = React.useRef<number | undefined>(undefined)
  const pending = React.useRef<AbortController | undefined>(undefined)
  const listId = React.useId()
  const hintId = React.useId()
  const errorId = React.useId()

  React.useEffect(() => () => pending.current?.abort(), [])
  React.useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    // Native beforeinput includes deletions that React's synthetic beforeInput misses.
    function capture(event: InputEvent) {
      if (!element) return
      const change = { text: element.value, start: element.selectionStart, end: element.selectionEnd, kind: event.inputType }
      edit.current = change
      setTimeout(() => { if (edit.current === change) edit.current = undefined }, 0)
    }
    element.addEventListener("beforeinput", capture)
    return () => element.removeEventListener("beforeinput", capture)
  }, [])
  React.useLayoutEffect(() => {
    if (nextCaret.current === undefined) return
    input.current?.focus()
    input.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = undefined
  }, [draft])

  function updateDraft(next: Draft) { memory.draft = next; setDraft(next) }
  function closeOptions() { setCaret(undefined); setHighlight(-1) }
  const people = [{ id: "coordinator", name: labels.coordinator, title: "", departments: [] }, ...participants]
  const peopleNames = new Map(people.map(person => [person.id, person.name]))
  const statuses = new Map(directory?.employees.map(person => [person.id, person.disabled]))
  const mentions = draft.mentions.map(({ id }) => id)
  const wake = previewRoomWake(room, mentions, directory?.employees)
  const wakeNames = wake?.targets.map(id => peopleNames.get(id) ?? id)
  const disabledNames = wake?.disabled.map(id => t("messageWakeDisabled", { name: peopleNames.get(id) ?? id }))
  const wakeText = wake ? t("messageWakePreview", { targets: wakeNames?.length ? new Intl.ListFormat(language).format(wakeNames) : t("messageWakeNone") })
    : t("messageWakeUnavailable")
  // Start a query only at a token boundary and allow multi-word names.
  const query = caret === undefined ? undefined : /(?:^|\s)@([^@\r\n]*)$/u.exec(draft.text.slice(0, caret))?.[1]
  const mentionStart = caret !== undefined && query !== undefined ? caret - query.length - 1 : undefined
  const options = !sending && query !== undefined && mentionStart !== undefined && !draft.mentions.some(item => item.start <= mentionStart && mentionStart < item.end)
    ? people.filter(item => item.name.toLocaleLowerCase(language).includes(query.toLocaleLowerCase(language))) : []
  const active = highlight >= 0 && options.length ? highlight % options.length : -1
  const optionId = (index: number) => `${listId}-${index}`
  React.useLayoutEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" })
  }, [active, listId])

  function insertMention(id: string, name: string) {
    if (caret === undefined || mentionStart === undefined) return
    const value = `@${name}`
    const next = editDraft(draft, draft.text.slice(0, mentionStart) + value + " " + draft.text.slice(caret),
      { text: draft.text, start: mentionStart, end: caret, kind: "insertText" })
    nextCaret.current = mentionStart + value.length + 1
    updateDraft({ ...next, mentions: [...next.mentions, { id, start: mentionStart, end: mentionStart + value.length }] })
    setSendError(undefined)
    closeOptions()
  }

  async function send(event: React.FormEvent) {
    event.preventDefault()
    if (room.archived || pending.current || !draft.text.trim()) return
    const controller = new AbortController()
    pending.current = controller; setSending(true); setSendError(undefined); closeOptions()
    try {
      const result = await sendRoomDraft(new URL(roomsPath, document.baseURI), room.id, draft,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      if (!controller.signal.aborted) {
        if (result.error) setSendError(result.error)
        else { updateDraft(result.draft); onSent() }
      }
    } finally { pending.current = undefined; if (!controller.signal.aborted) setSending(false) }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault(); form.current?.requestSubmit(); return
    }
    if (!options.length) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      setHighlight(active < 0 ? (event.key === "ArrowDown" ? 0 : options.length - 1)
        : (active + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length)
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault()
      const person = options[active]!
      insertMention(person.id, person.name)
    } else if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); closeOptions()
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) closeOptions()
  }

  const overLimit = draft.text.length > maxMessageChars
  const visibleError = overLimit ? "messageTooLong" : sendError
  return h("form", { ref: form, className: "bureau-room-compose", onSubmit: event => void send(event) },
    !!options.length && h("ul", { id: listId, className: "bureau-room-mentions", role: "listbox", "aria-label": t("messageMention") },
      options.map((person, index) => h("li", { key: person.id, id: optionId(index), role: "option", "aria-selected": index === active },
        h("button", { type: "button", tabIndex: -1, onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => event.preventDefault(),
          onClick: () => insertMention(person.id, person.name) },
        h("strong", null, `@${person.name}`),
        h("span", null, [person.title, ...person.departments, statuses.get(person.id) ? t("messageDisabled") : ""].filter(Boolean).join(" · ")))))),
    h("textarea", { ref: input, rows: 3, value: draft.text, readOnly: sending, "aria-label": t("messageDraft"),
      "aria-describedby": visibleError ? `${hintId} ${errorId}` : hintId, "aria-invalid": overLimit || undefined,
      "aria-autocomplete": "list", "aria-controls": options.length ? listId : undefined,
      "aria-activedescendant": active >= 0 ? optionId(active) : undefined, placeholder: t("messagePlaceholder"),
      onInput: (event: React.FormEvent<HTMLTextAreaElement>) => {
        const element = event.currentTarget
        const change = edit.current
        edit.current = undefined
        updateDraft(editDraft(draft, element.value, change))
        setCaret(element.selectionStart); setHighlight(-1); setSendError(undefined)
      },
      onPointerDown: closeOptions, onBlur: closeOptions, onKeyDown,
    }),
    visibleError && h("p", { id: errorId, className: "bureau-room-send-error", role: "alert" },
      t(visibleError, { limit: maxMessageChars.toLocaleString(language) })),
    h("div", { className: "bureau-room-compose-bar" },
      h("span", { id: hintId, className: "bureau-room-wake-preview" }, wakeText,
        !!disabledNames?.length && h("span", null, " · ", new Intl.ListFormat(language).format(disabledNames))),
      h("kbd", { className: "bureau-room-send-key" }, "Ctrl / ⌘ ↵"),
      h("button", { type: "submit", className: "bureau-button bureau-room-send", disabled: sending || !draft.text.trim(),
        "aria-keyshortcuts": "Control+Enter Meta+Enter" }, t(sending ? "messageSending" : "messageSend"))))
}
