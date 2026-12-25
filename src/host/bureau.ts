import type { BureauCapabilities } from "./capabilities.js"
import type { BureauStatus } from "../shared/status.js"
import type { BureauStorage } from "./bureau-storage.js"
import type { createCoordinatorPersona } from "./coordinator.js"
import type { createDirectory } from "./directory.js"
import type { createRooms } from "./rooms.js"
import { StorageError } from "./storage.js"
import { readSessionRoles } from "./session-roles.js"

import type { MemberAgent } from "./member-access.js"

interface Modules {
  attachMember?(agent: MemberAgent, employeeId?: string, task?: () => Promise<{ title: string; workspacePath: string } | undefined>): Promise<() => void>
  storage(): Promise<BureauStorage>
  coordinatorPersona?(): Promise<ReturnType<typeof createCoordinatorPersona>>
  directory(): Promise<ReturnType<typeof createDirectory>>
  rooms(): Promise<ReturnType<typeof createRooms>>
}

/** Operations shared by the authenticated Web API and future Bureau tools. */
export function createBureau(capabilities: Pick<BureauCapabilities, "storage">, modules?: Modules) {
  const unavailable = async (): Promise<never> => { throw new Error("Bureau storage unavailable") }
  return {
    async status(): Promise<BureauStatus> {
      try { return { ready: await capabilities.storage.ready() } }
      catch (error) {
        return error instanceof StorageError ? { ready: false, code: error.code } : { ready: false }
      }
    },
    storage: modules?.storage ?? unavailable,
    attachMember: modules?.attachMember ?? unavailable,
    coordinatorPersona: modules?.coordinatorPersona ?? unavailable,
    directory: modules?.directory ?? unavailable,
    rooms: modules?.rooms ?? unavailable,
    async stopMember(sessionId: unknown, roomId: unknown, employeeId: unknown, reason: unknown) {
      return (await (modules?.rooms ?? unavailable)()).stopMember(sessionId, roomId, employeeId, reason)
    },
    async handleTurnEnd(sessionId: string, payload: unknown) {
      const event = payload as { turn?: unknown; reason?: { kind?: unknown; error?: { code?: unknown } } } | null | undefined
      if (event?.reason?.kind !== "error" || typeof event.turn !== "number" || !Number.isSafeInteger(event.turn) || event.turn < 0) return
      const rooms = await (modules?.rooms ?? unavailable)()
      await rooms.notifyTaskTurnFailure(sessionId, event.turn, event.reason.error?.code)
    },
    async sessionProgress(sessionId: string) {
      return (await (modules?.rooms ?? unavailable)()).sessionProgress(sessionId)
    },
    async employeeTaskSessions(employeeId: string | null) {
      return (await (modules?.rooms ?? unavailable)()).employeeTaskSessions(employeeId)
    },
    async sessionRoles() {
      const [store, rooms] = await Promise.all([(modules?.storage ?? unavailable)(), (modules?.rooms ?? unavailable)()])
      return readSessionRoles(store, rooms.taskBindings)
    },
  }
}
