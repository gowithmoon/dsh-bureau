import { afterEach, expect, it, vi } from "vitest"
import { mergeRoomMessagePage, readRoomMessagePage, readRoomMessageUpdates } from "../src/client/room-message-request.js"
import { roomMessageAuthor } from "../src/client/room-message-view.js"
import type { MessagePage, RoomMessage } from "../src/shared/rooms.js"

function message(seq: number, content = `Message ${seq}`): RoomMessage {
  return { id: `m${seq}`, seq, createdAt: seq, senderKind: "user", kind: "text", content, mentions: [] }
}

afterEach(() => vi.unstubAllGlobals())

it("requests only messages after the newest loaded message and joins all pages in order", async () => {
  vi.stubGlobal("document", { baseURI: "http://bureau.test/" })
  const fetch = vi.fn<(url: URL) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ messages: [message(8, "Overlapping copy"), message(9)], nextAfterSeq: 9, hasMore: true } satisfies MessagePage))
    .mockResolvedValueOnce(Response.json({ messages: [message(9), message(10)], nextAfterSeq: 10, hasMore: false } satisfies MessagePage))
  vi.stubGlobal("fetch", fetch)
  const loaded = { messages: [message(7), message(8, "Original content")], older: true }

  const updates = await readRoomMessageUpdates("room-1", new AbortController().signal, loaded)

  expect(fetch.mock.calls.map(([url]) => url.search)).toEqual([
    "?id=room-1&view=messages&afterSeq=8",
    "?id=room-1&view=messages&afterSeq=9",
  ])
  expect(mergeRoomMessagePage(loaded, updates, "append")).toEqual({
    messages: [message(7), message(8, "Original content"), message(9), message(10)], older: true,
  })
})

it("keeps both older and newer messages when their requests overlap", async () => {
  vi.stubGlobal("document", { baseURI: "http://bureau.test/" })
  let finishUpdates!: (response: Response) => void
  const fetch = vi.fn<(url: URL) => Promise<Response>>()
    .mockReturnValueOnce(new Promise(resolve => { finishUpdates = resolve }))
    .mockResolvedValueOnce(Response.json({ messages: [message(1), message(2)], nextAfterSeq: 2, hasMore: false } satisfies MessagePage))
  vi.stubGlobal("fetch", fetch)
  const signal = new AbortController().signal
  const loaded = { messages: [message(3), message(4)], older: true }

  const updates = readRoomMessageUpdates("room-1", signal, loaded)
  const older = await readRoomMessagePage("room-1", signal, { beforeSeq: 3 })
  finishUpdates(Response.json({ messages: [message(5)], nextAfterSeq: 5, hasMore: false } satisfies MessagePage))

  expect(fetch.mock.calls.map(([url]) => url.search)).toEqual([
    "?id=room-1&view=messages&afterSeq=4",
    "?id=room-1&view=messages&beforeSeq=3",
  ])
  expect(mergeRoomMessagePage(mergeRoomMessagePage(loaded, older, "prepend"), await updates, "append")).toEqual({
    messages: [message(1), message(2), message(3), message(4), message(5)], older: false,
  })
})

it("keeps a new author live despite a stale directory and updates cached authors from a later directory", () => {
  const newMessage: RoomMessage = { ...message(1), senderKind: "employee", senderEmployeeId: "lin",
    senderName: "Lin", senderTitle: "Lead", senderDeleted: false }
  const history = mergeRoomMessagePage(undefined, { messages: [newMessage], nextAfterSeq: 1, hasMore: false }, "append", 20)
  const author = () => history.authors?.get("lin")

  // A directory request already in flight while the first message arrived does not prove deletion.
  expect(roomMessageAuthor(history.messages[0]!, author(), { requestedAt: 10 })).toEqual({ title: "Lead", deleted: false })
  expect(roomMessageAuthor(history.messages[0]!, author(), { requestedAt: 12, employee: { title: "Old title" } }))
    .toEqual({ title: "Lead", deleted: false })
  expect(roomMessageAuthor(history.messages[0]!, author(), { requestedAt: 30, employee: { title: "Principal" } }))
    .toEqual({ title: "Principal", deleted: false })
  expect(roomMessageAuthor(history.messages[0]!, author(), { requestedAt: 40 })).toEqual({ deleted: true })
  expect(history.messages).toEqual([newMessage])
})
