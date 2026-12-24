import type { Labels } from "./coordinator.js"

export const sessionRolesPath = "/api/bureau/session-roles"
export const sessionRolesEvent = "session-roles"

export type SessionRole = { kind: "coordinator" } | { kind: "employee"; name?: string }
export interface SessionRoles {
  roles: Record<string, SessionRole>
  labels: Partial<Labels>
}
