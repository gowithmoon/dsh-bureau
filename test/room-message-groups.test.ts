import { expect, it } from "vitest"
import { groupRoomMessages } from "../src/shared/room-message-groups.js"
import type { RoomMessage } from "../src/shared/rooms.js"

const message = (id: string, createdAt: number): RoomMessage => ({
  id, seq: Number(id), createdAt, senderKind: "user", kind: "text", content: id, mentions: [],
})

it("groups room messages by local calendar day, including across a month boundary", () => {
  const now = new Date(2026, 11, 1, 0, 1)
  const messages = [message("1", +new Date(2026, 10, 29, 23, 59)),
    message("2", +new Date(2026, 10, 30, 0, 1)), message("3", +new Date(2026, 10, 30, 23, 59)),
    message("4", +now)]
  expect(groupRoomMessages(messages, "en-US", now).map(({ day, date, messages }) => [day, date, messages.map(({ id }) => id)])).toEqual([
    ["date", "Nov 29, 2026", ["1"]], ["yesterday", undefined, ["2", "3"]], ["today", undefined, ["4"]],
  ])
  expect(groupRoomMessages(messages, "zh-CN", now)[0]?.date).toBe("2026年11月29日")
})
