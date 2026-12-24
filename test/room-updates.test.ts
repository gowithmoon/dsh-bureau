import { expect, it, vi } from "vitest"
import { watchRoomUpdates } from "../src/client/room-updates.js"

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
