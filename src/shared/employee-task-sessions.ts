import { directoryPath } from "./directory.js"
import type { ProgressCard } from "./rooms.js"

export const employeeTaskSessionsPath = `api/${directoryPath}/task-sessions`

export interface EmployeeTaskSession {
  roomId: string
  title: string
  archived: boolean
  sessionId: string | null
  current: Pick<ProgressCard["steps"][number], "title" | "status"> | null
  former?: true
}
