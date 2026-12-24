import { coordinatorPath } from "../shared/coordinator.js"

export async function coordinatorRequest<T>(signal: AbortSignal, action?: object): Promise<T> {
  const response = await fetch(new URL(coordinatorPath, document.baseURI), {
    credentials: "same-origin", cache: "no-store", signal,
    ...(action && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" }, body: JSON.stringify(action) }),
  })
  if (!action && (response.status === 404 || response.status === 503)) throw new Error("bureau_unavailable")
  const value = await response.json()
  if (!response.ok) throw new Error(typeof value?.code === "string" ? value.code : "operation_failed")
  return value
}

export type RoomOwnerOpenError = "sessionNotFound" | "roomOwnerOpenFailed" | "failed"

export function openRoomOwner(sessionId: string, open: (id: string, signal: AbortSignal) => Promise<void>):
  (signal: AbortSignal) => Promise<RoomOwnerOpenError | void> {
  return async (signal: AbortSignal) => {
    let onAbort!: () => void
    const abort = new Promise<never>((_resolve, reject) => { onAbort = () => reject(signal.reason) })
    signal.addEventListener("abort", onAbort, { once: true })
    try {
      signal.throwIfAborted()
      await Promise.race([abort, (async () => {
        await coordinatorRequest(signal, { action: "open", sessionId })
        signal.throwIfAborted()
        await open(sessionId, signal)
      })()])
      signal.throwIfAborted()
    } catch (error) {
      if (signal.aborted) return signal.reason?.name === "TimeoutError" ? "roomOwnerOpenFailed" : undefined
      if (error instanceof Error && error.message === "session_not_found") return "sessionNotFound"
      if (error instanceof Error && error.message === "open_failed") return "roomOwnerOpenFailed"
      return "failed"
    } finally {
      signal.removeEventListener("abort", onAbort)
    }
  }
}
