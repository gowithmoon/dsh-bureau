import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { DirectorySnapshot } from "../shared/directory.js"
import { maxMessageChars, roomsPath, type RoomDetails } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import type { RoomThreadMemory } from "./room-activity.js"
import { RoomAvatar } from "./room-avatar.js"
import { previewRoomWake, roomMentionQuery } from "./room-message-view.js"
import { useRoomEscapeLayer } from "./room-escape-context.js"
import { editRoomDraft, sendRoomDraft, type Draft, type DraftEdit, type SendError } from "./room-send.js"
import { button } from "./workbench-controls.js"

const h = React.createElement

export function RoomComposer({ detail, labels, t, language, directory, memory, onSent, onArchived }: {
  detail: RoomDetails; labels: Labels; t: Translate; language: string; directory?: DirectorySnapshot
  memory: RoomThreadMemory; onSent(): void; onArchived(): void
}) {
  const { room, participants } = detail
  const [draft, setDraft] = React.useState(memory.draft)
  const [caret, setCaret] = React.useState<number>()
  const [highlight, setHighlight] = React.useState(-1)
  const [sending, setSending] = React.useState(false)
  const [sendError, setSendError] = React.useState<SendError>()
  const input = React.useRef<HTMLTextAreaElement>(null)
  const form = React.useRef<HTMLFormElement>(null)
  const edit = React.useRef<DraftEdit | undefined>(undefined)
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
  const people: RoomDetails["participants"] = [{ id: "coordinator", name: labels.coordinator, title: "", departments: [] }, ...participants]
  const peopleNames = new Map(people.map(person => [person.id, person.name]))
  const statuses = new Map(directory?.employees.map(person => [person.id, person.disabled]))
  const mentions = draft.mentions.map(({ id }) => id)
  const wake = previewRoomWake(room, mentions, directory?.employees)
  const wakeNames = wake?.targets.map(id => peopleNames.get(id) ?? id)
  const disabledNames = wake?.disabled.map(id => t("messageWakeDisabled", { name: peopleNames.get(id) ?? id }))
  const wakeText = wake ? t("messageWakePreview", { targets: wakeNames?.length ? new Intl.ListFormat(language).format(wakeNames) : t("messageWakeNone") })
    : t("messageWakeUnavailable")
  const { query, start: mentionStart } = caret === undefined ? {} : roomMentionQuery(draft.text, caret) ?? {}
  const options = !sending && query !== undefined && mentionStart !== undefined && !draft.mentions.some(item => item.start <= mentionStart && mentionStart < item.end)
    ? people.filter(item => item.name.toLocaleLowerCase(language).includes(query.toLocaleLowerCase(language))) : []
  const active = highlight >= 0 && options.length ? highlight % options.length : -1
  useRoomEscapeLayer("mention", () => {
    if (!options.length || !input.current?.getClientRects().length) return false
    closeOptions()
    input.current.focus()
    return true
  })
  const optionId = (index: number) => `${listId}-${index}`
  React.useLayoutEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" })
  }, [active, listId])

  function insertMention(id: string, name: string) {
    if (caret === undefined || mentionStart === undefined) return
    const value = `@${name}`
    const next = editRoomDraft(draft, draft.text.slice(0, mentionStart) + value + " " + draft.text.slice(caret),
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
        if (result.error === "messageRoomArchived") onArchived()
        else if (result.error) setSendError(result.error)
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
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) closeOptions()
  }

  const overLimit = draft.text.length > maxMessageChars
  const visibleError = overLimit ? "messageTooLong" : sendError
  return h("form", { ref: form, className: "bureau-room-compose", hidden: room.archived, onSubmit: event => void send(event) },
    !!options.length && h("ul", { id: listId, className: "bureau-room-mentions", role: "listbox", "aria-label": t("messageMention") },
      options.map((person, index) => h("li", { key: person.id, id: optionId(index), role: "option", "aria-selected": index === active },
        h("button", { type: "button", tabIndex: -1, onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => event.preventDefault(),
          onClick: () => insertMention(person.id, person.name) },
         h(RoomAvatar, { name: person.name, kind: person.id === "coordinator" ? "coordinator" : "employee", color: person.color }),
         h("strong", null, `@${person.name}`),
         h("span", { className: "bureau-room-mention-meta" },
           [person.title, ...person.departments, statuses.get(person.id) ? t("messageDisabled") : ""].filter(Boolean).join(" · ")))))),
    h("textarea", { ref: input, rows: 3, value: draft.text, readOnly: sending, "aria-label": t("messageDraft"),
      "aria-describedby": visibleError ? `${hintId} ${errorId}` : hintId, "aria-invalid": overLimit || undefined,
      "aria-autocomplete": "list", "aria-controls": options.length ? listId : undefined,
      "aria-activedescendant": active >= 0 ? optionId(active) : undefined, placeholder: t("messagePlaceholder"),
      onInput: (event: React.FormEvent<HTMLTextAreaElement>) => {
        const element = event.currentTarget
        const change = edit.current
        edit.current = undefined
        updateDraft(editRoomDraft(draft, element.value, change))
        setCaret(element.selectionStart); setHighlight(-1); setSendError(undefined)
      },
      onPointerDown: closeOptions, onBlur: closeOptions, onKeyDown,
    }),
    visibleError && h("p", { id: errorId, className: "bureau-room-send-error", role: "alert" },
      t(visibleError, { ...labels, limit: maxMessageChars.toLocaleString(language) })),
    h("div", { className: "bureau-room-compose-bar" },
      h("span", { id: hintId, className: "bureau-room-wake-preview" }, wakeText,
        !!disabledNames?.length && h("span", null, " · ", new Intl.ListFormat(language).format(disabledNames))),
      h("kbd", { className: "bureau-room-send-key" }, "Ctrl / ⌘ ↵"),
      button(t(sending ? "messageSending" : "messageSend"), { type: "submit", className: "bureau-room-send",
        disabled: sending || !draft.text.trim(), "aria-keyshortcuts": "Control+Enter Meta+Enter" })))
}
