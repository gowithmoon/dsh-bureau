import { coordinatorPath } from "../shared/coordinator.js"

export async function coordinatorRequest<T>(signal: AbortSignal, action?: object): Promise<T> {
  const response = await fetch(new URL(coordinatorPath, document.baseURI), {
    credentials: "same-origin", cache: "no-store", signal,
    ...(action && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" }, body: JSON.stringify(action) }),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(typeof value?.code === "string" ? value.code : "operation_failed")
  return value
}

export type RoomOwnerOpenError = "sessionNotFound" | "roomOwnerOpenFailed" | "failed"

export function openRoomOwner(sessionId: string, open: (id: string, signal: AbortSignal) => Promise<void>):
  (signal: AbortSignal) => Promise<RoomOwnerOpenError | void> {
  return async (signal: AbortSignal) => {
    try {
      await coordinatorRequest(signal, { action: "open", sessionId })
      if (!signal.aborted) await open(sessionId, signal)
    } catch (error) {
      if (error instanceof Error && error.message === "session_not_found") return "sessionNotFound"
      if (error instanceof Error && error.message === "open_failed") return "roomOwnerOpenFailed"
      return "failed"
    }
  }
}
