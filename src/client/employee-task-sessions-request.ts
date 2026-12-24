import { employeeTaskSessionsPath, type EmployeeTaskSession } from "../shared/employee-task-sessions.js"

type TaskSessionsResult = { kind: "denied" } | { kind: "missing" } | { kind: "loaded"; sessions: EmployeeTaskSession[] }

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
