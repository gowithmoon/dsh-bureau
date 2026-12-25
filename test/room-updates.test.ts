import { expect, it, vi } from "vitest"
import { createRoomRefresh, readRoomDetails, requestRoom } from "../src/client/room-request.js"
import { watchRoomUpdates } from "../src/client/room-updates.js"
import type { WebRoomDetails, WebRoomListItem } from "../src/shared/rooms.js"

it("refreshes from SSE, polls after disconnect, stops polling on reconnection and cleans up on exit", () => {
  vi.useFakeTimers()
  try {
    const stream = new EventTarget()
    const close = vi.fn()
    const changed = vi.fn()
    const stop = watchRoomUpdates(new URL("https://bureau.test/api/bureau/rooms/events"), changed,
      () => Object.assign(stream, { close }))
    stream.dispatchEvent(new Event("ready"))
    stream.dispatchEvent(new Event("room"))
    vi.advanceTimersByTime(4000)
    expect(changed).toHaveBeenCalledTimes(2)
    stream.dispatchEvent(new Event("error"))
    stream.dispatchEvent(new Event("error"))
    vi.advanceTimersByTime(1999)
    expect(changed).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1)
    expect(changed).toHaveBeenCalledTimes(3)
    stream.dispatchEvent(new Event("ready"))
    vi.advanceTimersByTime(4000)
    expect(changed).toHaveBeenCalledTimes(4)
    stream.dispatchEvent(new Event("error"))
    stop()
    stream.dispatchEvent(new Event("room"))
    vi.advanceTimersByTime(4000)
    expect(changed).toHaveBeenCalledTimes(4)
    expect(close).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

it("rereads the active detail and the list approval marker on room events, while offline, and on reconnect", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  const stream = new EventTarget()
  const listRefresh = createRoomRefresh()
  const detailRefresh = createRoomRefresh()
  let state = "working"
  let detail: WebRoomDetails | undefined
  let list: WebRoomListItem[] | undefined
  vi.stubGlobal("fetch", async (url: URL) => {
    const waiting = state === "awaiting_approval"
    return url.searchParams.has("id") ? Response.json({ room: { id: "launch" }, participants: [{ id: "lin" }], progress: null, stoppable: state !== "idle",
      memberStatus: [{ employeeId: "lin", sessionId: "task", disabled: false, state, queuedWakes: 0,
        ...(waiting && { pendingApprovalToolName: "bash" }) }] }) : Response.json([{ id: "launch", hasPendingApproval: waiting }])
  })
  let done: Promise<unknown>
  const failure = vi.fn()
  const stop = watchRoomUpdates(new URL("https://bureau.test/api/bureau/rooms/events"), () => {
    done = Promise.all([
      listRefresh.read(signal => requestRoom<WebRoomListItem[]>(signal), value => { list = value }, failure).done,
      detailRefresh.read(signal => readRoomDetails("launch", signal), value => { detail = value }, failure).done,
    ])
  }, () => Object.assign(stream, { close() {} }))
  async function expectView(isWaiting: boolean, current: string) {
    await done
    expect(failure).not.toHaveBeenCalled()
    expect(list?.[0]?.hasPendingApproval).toBe(isWaiting)
    expect(detail?.memberStatus[0]?.state).toBe(current)
  }
  try {
    stream.dispatchEvent(new Event("ready"))
    await expectView(false, "working")
    state = "awaiting_approval"
    stream.dispatchEvent(new Event("room"))
    await expectView(true, "awaiting_approval")
    stream.dispatchEvent(new Event("error"))
    state = "queued"
    vi.advanceTimersByTime(1999)
    await expectView(true, "awaiting_approval")
    vi.advanceTimersByTime(1)
    await expectView(false, "queued")
    state = "idle"
    stream.dispatchEvent(new Event("ready"))
    await expectView(false, "idle")
  } finally {
    stop()
    listRefresh.cancel()
    detailRefresh.cancel()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
