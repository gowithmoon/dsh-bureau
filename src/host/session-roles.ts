import type { SessionRole, SessionRoles } from "../shared/session-roles.js"
import type { BureauStorage } from "./bureau-storage.js"
import { coordinatorBindings, coordinatorLabels } from "./coordinator.js"
import { directBindings } from "./direct.js"
import { decodeEmployee } from "./directory-validation.js"
import { memberHistory } from "./member-history.js"

export async function readSessionRoles(store: BureauStorage,
  taskBindings: () => readonly { sessionId: string; employeeId: string }[]): Promise<SessionRoles> {
  const storage = async () => store
  const [coordinators, directs, labels] = await Promise.all([
    coordinatorBindings(storage).read(), directBindings(storage).read(), coordinatorLabels(storage).read(),
  ])
  const people = store.table("employees", decodeEmployee)
  const roles = new Map<string, SessionRole>()
  for (const [id] of memberHistory(store).entries()) roles.set(id, { kind: "employee" })
  for (const { sessionId, employeeId } of [...taskBindings(), ...directs]) {
    roles.set(sessionId, { kind: "employee", name: people.get(employeeId)?.name })
  }
  for (const { sessionId } of coordinators) roles.set(sessionId, { kind: "coordinator" })
  return { roles: Object.fromEntries(roles), labels }
}
