import { roomEventsPath } from "../shared/rooms.js"

export const roomFallbackMs = 2000

interface RoomStream {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
  close(): void
}

export function watchRoomUpdates(url: URL, changed: () => void,
  connect: (url: URL) => RoomStream = url => new EventSource(url)): () => void {
  const events = connect(url)
  let polling: ReturnType<typeof setInterval> | undefined
  const ready = () => { clearInterval(polling); polling = undefined; changed() }
  const disconnected = () => { polling ??= setInterval(changed, roomFallbackMs) }
  events.addEventListener("ready", ready)
  events.addEventListener("room", changed)
  events.addEventListener("error", disconnected)
  return () => {
    events.removeEventListener("ready", ready)
    events.removeEventListener("room", changed)
    events.removeEventListener("error", disconnected)
    events.close()
    clearInterval(polling)
  }
}

// Only active workbench consumers subscribe. The sidebar has a separate lifecycle.
const listeners = new Set<() => void>()
let close: (() => void) | undefined
export function subscribeRoomUpdates(changed: () => void) {
  const listener = () => changed()
  listeners.add(listener)
  close ??= watchRoomUpdates(new URL(roomEventsPath, document.baseURI), () => {
    for (const listener of listeners) listener()
  })
  return () => {
    listeners.delete(listener)
    if (!listeners.size) { close?.(); close = undefined }
  }
}
