import { maxMessageChars } from "../shared/rooms.js"
import { hasRoomMentionBoundaries } from "./room-message-view.js"

interface Mention { id: string; start: number; end: number }
export interface Draft { text: string; mentions: Mention[] }
export interface DraftEdit { text: string; start: number; end: number; kind: string }
const refusalMessages = new Map([
  ["message_too_long", "messageTooLong"],
  ["room_archived", "messageRoomArchived"],
  ["invalid_input", "messageInvalidInput"],
  ["unknown_room", "messageUnknownRoom"],
  ["forbidden", "messageForbidden"],
  ["not_participant", "messageNotParticipant"],
  ["unknown_caller", "messageUnknownCaller"],
  ["disabled_employee", "messageDisabledEmployee"],
] as const)
export type SendError = NonNullable<ReturnType<typeof refusalMessages.get>> | "messageRejected" | "messageSendFailed"
type SendResult = { draft: Draft; error?: SendError }

export function editRoomDraft(previous: Draft, text: string, edit: DraftEdit | undefined): Draft {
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
    return next && hasRoomMentionBoundaries(text, next.start, next.end) ? [next] : []
  }) }
}

export async function sendRoomDraft(url: URL, roomId: string, draft: Draft, signal: AbortSignal, post = fetch): Promise<SendResult> {
  if (draft.text.length > maxMessageChars) return { draft, error: "messageTooLong" }
  try {
    const response = await post(url, {
      method: "POST", credentials: "same-origin", signal,
      headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
      body: JSON.stringify({ action: "send", roomId, content: draft.text,
        mentions: [...new Set(draft.mentions.map(mention => mention.id))] }),
    })
    const body = await response.json()
    if (response.ok) {
      if (typeof body?.messageId === "string" && body.messageId && Number.isSafeInteger(body.seq) && body.seq > 0)
        return { draft: { text: "", mentions: [] } }
    } else if (typeof body?.code === "string" && body.code) {
      // The host can fail after appending, so this is not a definitive refusal.
      if (body.code !== "operation_failed") return { draft, error: refusalMessages.get(body.code) ?? "messageRejected" }
    }
  } catch { /* Network failures and invalid error responses both leave the draft intact. */ }
  return { draft, error: "messageSendFailed" }
}
