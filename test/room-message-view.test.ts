import { describe, expect, it } from "vitest"
import type { RoomMessage } from "../src/shared/rooms.js"
import { groupRoomMessages, previewRoomWake, roomMentionQuery, splitRoomMentions } from "../src/client/room-message-view.js"

const message = (id: string, createdAt: number): RoomMessage => ({
  id, seq: Number(id), createdAt, senderKind: "user", kind: "text", content: id, mentions: [],
})

describe("room message timeline", () => {
  it("groups messages by local calendar day, including across a month boundary", () => {
    const now = new Date(2026, 11, 1, 0, 1)
    const messages = [message("1", +new Date(2026, 10, 29, 23, 59)),
      message("2", +new Date(2026, 10, 30, 0, 1)), message("3", +new Date(2026, 10, 30, 23, 59)),
      message("4", +now)]
    expect(groupRoomMessages(messages, "en-US", now).map(({ day, date, messages }) => [day, date, messages.map(({ id }) => id)])).toEqual([
      ["date", "Nov 29, 2026", ["1"]], ["yesterday", undefined, ["2", "3"]], ["today", undefined, ["4"]],
    ])
    expect(groupRoomMessages(messages, "zh-CN", now)[0]?.date).toBe("2026年11月29日")
  })

  it("only highlights names in the message's stored mentions, with localized punctuation and whole-name boundaries", () => {
    const content = "@安，@Ann Marie! mail@Ann @Anna"
    const people = new Map([["an", "安"], ["ann", "Ann"], ["ann-marie", "Ann Marie"]])
    expect(splitRoomMentions({ content, mentions: [] }, people)).toEqual([{ text: content, mention: false }])
    expect(splitRoomMentions({ content, mentions: ["an", "ann-marie"] }, people)).toEqual([
      { text: "@安", mention: true }, { text: "，", mention: false },
      { text: "@Ann Marie", mention: true }, { text: "! mail@Ann @Anna", mention: false },
    ])
    expect(splitRoomMentions({ content: "@Ann Marie and @Ann", mentions: ["ann"] }, people)).toEqual([
      { text: "@Ann Marie and ", mention: false }, { text: "@Ann", mention: true },
    ])
    expect(splitRoomMentions({ content: "@Ann, @Ann", mentions: ["ann"] }, people)).toEqual([
      { text: "@Ann, @Ann", mention: false },
    ])
  })

  it("starts the @ chooser after punctuation or whitespace, not in an address, and preserves multi-word queries", () => {
    expect(roomMentionQuery("请看，@", 4)).toEqual({ start: 3, query: "" })
    expect(roomMentionQuery("see: @", 6)).toEqual({ start: 5, query: "" })
    expect(roomMentionQuery("see:@Ann Mar and more", 12)).toEqual({ start: 4, query: "Ann Mar" })
    expect(roomMentionQuery("mail@", 5)).toBeUndefined()
    expect(roomMentionQuery("@@", 2)).toBeUndefined()
    expect(roomMentionQuery("@Ann\nnext", 9)).toBeUndefined()
  })

  it("previews the same targets as room delivery, separating disabled members and avoiding guesses when the directory failed", () => {
    const room = { archived: false, participantIds: ["lin", "zhou"] }
    const employees = [{ id: "lin", disabled: false }, { id: "zhou", disabled: true }]
    expect(previewRoomWake(room, [], undefined)).toEqual({ targets: ["coordinator"], disabled: [] })
    expect(previewRoomWake(room, ["zhou"], employees)).toEqual({ targets: [], disabled: ["zhou"] })
    expect(previewRoomWake(room, ["lin", "zhou", "coordinator", "lin"], employees))
      .toEqual({ targets: ["lin", "coordinator"], disabled: ["zhou"] })
    expect(previewRoomWake(room, ["lin"], undefined)).toBeUndefined()
  })
})
