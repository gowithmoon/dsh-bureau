import { roomsPath } from "../shared/rooms.js"

export type RoomAction = { roomId: string } & ({ action: "rename"; title: string } | { action: "archive" | "restore" })

export async function requestRoom<T>(signal: AbortSignal, options: { id?: string; includeArchived?: boolean; action?: RoomAction } = {}): Promise<T> {
  const url = new URL(roomsPath, document.baseURI)
  if (options.id !== undefined) url.searchParams.set("id", options.id)
  if (options.includeArchived) url.searchParams.set("includeArchived", "true")
  const response = await fetch(url, { signal, credentials: "same-origin", cache: "no-store",
    ...(options.action && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" },
      body: JSON.stringify(options.action) }),
  })
  if (!response.ok) throw new Error("Room request failed")
  return response.json()
}

export function createRoomRefresh() {
  let pending: AbortController | undefined
  return {
    cancel() { pending?.abort(); pending = undefined },
    read<T>(load: (signal: AbortSignal) => Promise<T>, accept: (value: T) => void, fail: () => void, settled?: () => void) {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
      const done = load(signal).then(value => {
        if (!controller.signal.aborted) { signal.throwIfAborted(); accept(value) }
      }).catch(() => { if (!controller.signal.aborted) fail() })
        .finally(() => {
          if (pending === controller) pending = undefined
          if (!controller.signal.aborted) settled?.()
        })
      return { done, dispose: () => controller.abort() }
    },
  }
}
