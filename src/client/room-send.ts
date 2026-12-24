import { maxMessageChars } from "../shared/rooms.js"

interface Mention { id: string; start: number; end: number }
export interface Draft { text: string; mentions: Mention[] }
export type SendError = "messageTooLong" | "messageSendFailed"
type SendResult = { draft: Draft; error?: SendError }

export async function sendRoomDraft(url: URL, roomId: string, draft: Draft, signal: AbortSignal, post = fetch): Promise<SendResult> {
  if (draft.text.length > maxMessageChars) return { draft, error: "messageTooLong" }
  try {
    const response = await post(url, {
      method: "POST", credentials: "same-origin", signal,
      headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
      body: JSON.stringify({ action: "send", roomId, content: draft.text,
        mentions: [...new Set(draft.mentions.map(mention => mention.id))] }),
    })
    if (response.ok) return { draft: { text: "", mentions: [] } }
    if ((await response.json())?.code === "message_too_long") return { draft, error: "messageTooLong" }
  } catch { /* Network failures and invalid error responses both leave the draft intact. */ }
  return { draft, error: "messageSendFailed" }
}
