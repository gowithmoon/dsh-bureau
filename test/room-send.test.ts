import { expect, it, vi } from "vitest"
import { editRoomDraft, sendRoomDraft } from "../src/client/room-send.js"
import { previewRoomWake } from "../src/client/room-message-view.js"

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

it.each([
  [403, "forbidden", "messageForbidden"],
  [404, "unknown_room", "messageUnknownRoom"],
  [422, "message_too_long", "messageTooLong"],
  [422, "room_archived", "messageRoomArchived"],
  [422, "invalid_input", "messageInvalidInput"],
  [422, "not_participant", "messageNotParticipant"],
  [422, "unknown_caller", "messageUnknownCaller"],
  [422, "disabled_employee", "messageDisabledEmployee"],
  [422, "unrecognized_code", "messageRejected"],
])("shows the reason for HTTP %i %s and keeps the draft and mention", async (status, code, error) => {
  const draft = { text: "@Lin release", mentions: [{ id: "employee-1", start: 0, end: 4 }] }
  const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code }, { status }))

  expect(await sendRoomDraft(new URL("https://bureau.test/api/bureau/rooms"), "room-1", draft,
    new AbortController().signal, post)).toEqual({ draft, error })
})

it("preserves the draft and reports an unconfirmed save when a POST can fail after appending", async () => {
  const draft = { text: "@Lin release", mentions: [{ id: "employee-1", start: 0, end: 4 }] }
  const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: "operation_failed" }, { status: 503 }))

  expect(await sendRoomDraft(new URL("https://bureau.test/api/bureau/rooms"), "room-1", draft,
    new AbortController().signal, post)).toEqual({ draft, error: "messageSendFailed" })
  expect(post).toHaveBeenCalledTimes(1)
})

it.each([
  ["an HTML error page", "<html>Unavailable</html>", 503],
  ["an invalid success response", "<html>Sign in</html>", 200],
  ["a response without a receipt", "{}", 201],
  ["an error response without a code", "{}", 422],
])("leaves saving unconfirmed for %s and keeps the draft and mention", async (_reason, body, status) => {
  const draft = { text: "@Lin release", mentions: [{ id: "employee-1", start: 0, end: 4 }] }
  const post = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }))

  expect(await sendRoomDraft(new URL("https://bureau.test/api/bureau/rooms"), "room-1", draft,
    new AbortController().signal, post)).toEqual({ draft, error: "messageSendFailed" })
})

it("keeps selected mentions across adjacent punctuation and does not send manually typed lookalikes", async () => {
  const selected = { text: "@安 @Lin", mentions: [{ id: "an", start: 0, end: 2 }] }
  const draft = editRoomDraft(selected, "@安，@Lin", { text: selected.text, start: 2, end: 3, kind: "insertText" })
  const room = { archived: false, participantIds: ["an", "lin"] }
  const employees = [{ id: "an", disabled: false }, { id: "lin", disabled: false }]
  expect(previewRoomWake(room, draft.mentions.map(item => item.id), employees)).toEqual({ targets: ["an"], disabled: [] })
  const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ messageId: "msg-1", seq: 1 }, { status: 201 }))
  await sendRoomDraft(new URL("https://bureau.test/api/bureau/rooms"), "room-1", draft, new AbortController().signal, post)
  expect(JSON.parse(String(post.mock.calls[0]?.[1]?.body))).toEqual({ action: "send", roomId: "room-1", content: "@安，@Lin", mentions: ["an"] })
  expect(editRoomDraft(draft, "@安全，@Lin", { text: draft.text, start: 2, end: 2, kind: "insertText" }).mentions).toEqual([])
})
