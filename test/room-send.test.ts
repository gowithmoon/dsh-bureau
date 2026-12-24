import { expect, it, vi } from "vitest"
import { sendRoomDraft } from "../src/client/room-send.js"

it("keeps an overlong draft and its mentions without posting it", async () => {
  const draft = { text: "@Lin " + "a".repeat(32_000), mentions: [{ id: "employee-1", start: 0, end: 4 }] }
  const post = vi.fn<typeof fetch>()
  expect(await sendRoomDraft(new URL("https://bureau.test/api/bureau/rooms"), "room-1", draft,
    new AbortController().signal, post)).toEqual({ draft, error: "messageTooLong" })
  expect(post).not.toHaveBeenCalled()
})

it("keeps the message and structured mention on length rejection, and clears them only once retry succeeds", async () => {
  const draft = { text: "@Lin release", mentions: [{ id: "employee-1", start: 0, end: 4 }] }
  const post = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ code: "message_too_long" }, { status: 422 }))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(Response.json({ messageId: "msg-1", seq: 1 }, { status: 201 }))
  const url = new URL("https://bureau.test/api/bureau/rooms")
  const signal = new AbortController().signal

  const failed = await sendRoomDraft(url, "room-1", draft, signal, post)
  expect(failed).toEqual({ draft, error: "messageTooLong" })
  const offline = await sendRoomDraft(url, "room-1", failed.draft, signal, post)
  expect(offline).toEqual({ draft, error: "messageSendFailed" })
  expect(await sendRoomDraft(url, "room-1", offline.draft, signal, post)).toEqual({ draft: { text: "", mentions: [] } })
  expect(post.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { action: "send", roomId: "room-1", content: "@Lin release", mentions: ["employee-1"] },
    { action: "send", roomId: "room-1", content: "@Lin release", mentions: ["employee-1"] },
    { action: "send", roomId: "room-1", content: "@Lin release", mentions: ["employee-1"] },
  ])
})
