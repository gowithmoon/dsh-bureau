import { employeeTaskSessionsPath, type EmployeeTaskSession } from "../shared/employee-task-sessions.js"
import { roomFallbackMs, subscribeRoomUpdates } from "./room-updates.js"

type TaskSessionsResult = { kind: "denied" } | { kind: "missing" } | { kind: "loaded"; sessions: EmployeeTaskSession[] }
export type TaskSessionsState = TaskSessionsResult | { kind: "failed" }

export async function readEmployeeTaskSessions(employeeId: string, signal: AbortSignal): Promise<TaskSessionsResult> {
  const url = new URL(employeeTaskSessionsPath, document.baseURI)
  url.searchParams.set("employeeId", employeeId)
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal })
  if (response.status === 401 || response.status === 403) return { kind: "denied" }
  if (response.status === 404) return { kind: "missing" }
  if (!response.ok) throw new Error("Task sessions unavailable")
  const sessions = await response.json()
  if (!Array.isArray(sessions)) throw new Error("Invalid task sessions response")
  return { kind: "loaded", sessions }
}

export function watchEmployeeTaskSessions(employeeId: string, publish: (result: TaskSessionsState) => void,
  subscribe = subscribeRoomUpdates) {
  const controller = new AbortController()
  let retry: ReturnType<typeof setTimeout> | undefined
  let reading = false
  let changedDuringRead = false
  async function read() {
    if (controller.signal.aborted) return
    if (reading) { changedDuringRead = true; return }
    reading = true
    changedDuringRead = false
    clearTimeout(retry)
    try {
      const result = await readEmployeeTaskSessions(employeeId, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      if (!controller.signal.aborted) publish(result)
    } catch {
      if (!controller.signal.aborted) {
        publish({ kind: "failed" })
        // A healthy stream can be quiet indefinitely after a failed read.
        retry = setTimeout(() => void read(), roomFallbackMs)
      }
    } finally {
      reading = false
      if (changedDuringRead) void read()
    }
  }
  const unsubscribe = subscribe(() => void read())
  void read()
  return () => { controller.abort(); clearTimeout(retry); unsubscribe() }
}
