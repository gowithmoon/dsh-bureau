import { afterEach, expect, it, vi } from "vitest"
import { conversationTitle, createConversation, groupConversationRooms, loadConversationRooms, openConversation } from "../src/client/conversation-data.js"
import type { RoomListItem } from "../src/shared/rooms.js"

it("groups active and archived rooms by owning conversation, not by workspace", () => {
  const room = (id: string, ownerSessionId: string, archived = false): RoomListItem => ({
    id, ownerSessionId, archived, title: id, workspacePath: "/shared", participantIds: [],
    createdAt: 0, updatedAt: 0, progressSummary: null,
  })
  const active = room("active", "first")
  const archived = room("archived", "first", true)
  const other = room("other", "second")
  const grouped = groupConversationRooms([active, other, archived])

  expect(grouped.get("first")).toEqual([active, archived])
  expect(grouped.get("second")).toEqual([other])
  expect(grouped.get("third")).toBeUndefined()
})

const baseURI = "https://dsh.example.invalid/bureau"
afterEach(() => vi.unstubAllGlobals())

it("uses the conversation title or falls back to workspace name and formatted creation time", () => {
  const workspace = { name: "Studio", path: "/work/studio" }
  expect(conversationTitle({ title: "Plan the launch", workspace }, "Dec 24, 2026, 1:00 PM")).toBe("Plan the launch")
  expect(conversationTitle({ workspace }, "Dec 24, 2026, 1:00 PM")).toBe("Studio · Dec 24, 2026, 1:00 PM")
})

it("retries a newly created conversation by opening its existing session without creating another", async () => {
  vi.stubGlobal("document", { baseURI })
  const actions: object[] = []
  vi.stubGlobal("fetch", vi.fn(async (_url: URL, request: RequestInit) => {
    actions.push(JSON.parse(String(request.body)))
    return Response.json({ sessionId: "created-session" })
  }))
  const open = vi.fn<(id: string, signal: AbortSignal) => Promise<void>>()
    .mockRejectedValueOnce(new Error("open_failed")).mockResolvedValueOnce(undefined)
  const signal = new AbortController().signal

  const id = await createConversation("/registered", signal)
  await expect(openConversation(id, signal, open)).rejects.toThrow("open_failed")
  await expect(openConversation(id, signal, open)).resolves.toBeUndefined()
  expect(open).toHaveBeenNthCalledWith(2, "created-session", signal)
  expect(actions).toEqual([
    { action: "create", cwd: "/registered" }, { action: "open", sessionId: "created-session" },
    { action: "open", sessionId: "created-session" },
  ])
})

it("allows another open attempt even if the native session handoff never settles", async () => {
  vi.stubGlobal("document", { baseURI })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: "existing" })))
  const controller = new AbortController()
  let beginHandoff!: () => void
  const handoff = new Promise<void>(resolve => { beginHandoff = resolve })
  const open = vi.fn(() => { beginHandoff(); return new Promise<void>(() => {}) })
  const pending = openConversation("existing", controller.signal, open)
  await handoff
  const timeout = new DOMException("Native session open timed out", "TimeoutError")
  controller.abort(timeout)

  const nextTurn = new Promise(resolve => setTimeout(resolve, 0))
  await expect(Promise.race([pending, nextTurn])).rejects.toBe(timeout)
})

it("loads the existing task-room list with archived rooms included", async () => {
  const rooms = [{ id: "active", archived: false }, { id: "archived", archived: true }]
  const fetch = vi.fn(async () => Response.json(rooms))
  vi.stubGlobal("document", { baseURI })
  vi.stubGlobal("fetch", fetch)
  const signal = new AbortController().signal

  await expect(loadConversationRooms(signal)).resolves.toEqual(rooms)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL("/api/bureau/rooms?includeArchived=true", baseURI), {
    signal, credentials: "same-origin", cache: "no-store",
  })
})
