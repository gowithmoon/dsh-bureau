import { memberStates } from "../shared/member-status.js"
import { roomsPath, type RoomMemberSummary, type WebRoomDetails } from "../shared/rooms.js"

export type RoomAction = { roomId: string } & ({ action: "rename"; title: string } | { action: "archive" | "restore" })
type RoomMutation = RoomAction | { action: "stop"; roomId: string }

export async function requestRoom<T>(signal: AbortSignal, options: { id?: string; includeArchived?: boolean; action?: RoomMutation } = {}): Promise<T> {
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

function validSummary(value: unknown): value is RoomMemberSummary {
  const item = value as Partial<RoomMemberSummary> | null
  return !!item && typeof item.employeeId === "string" && typeof item.disabled === "boolean" &&
    item.state !== undefined && memberStates.includes(item.state) &&
    typeof item.queuedWakes === "number" && Number.isSafeInteger(item.queuedWakes) && item.queuedWakes >= 0 &&
    (item.sessionId === undefined || typeof item.sessionId === "string") &&
    (item.stopped === undefined || item.stopped === true) &&
    (item.startedAt === undefined || Number.isFinite(item.startedAt)) &&
    (item.pendingApprovalToolName === undefined || typeof item.pendingApprovalToolName === "string") &&
    (item.pendingApprovalAskedAt === undefined || Number.isFinite(item.pendingApprovalAskedAt))
}

export async function readRoomDetails(id: string, signal: AbortSignal): Promise<WebRoomDetails> {
  const value = await requestRoom<WebRoomDetails | null>(signal, { id })
  if (value?.room?.id !== id || !Array.isArray(value.participants) || !Array.isArray(value.memberStatus) ||
    !value.memberStatus.every(validSummary) || typeof value.stoppable !== "boolean") throw new Error("Invalid room detail response")
  return value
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
