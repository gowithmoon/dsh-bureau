import type { BureauCapabilities } from "./capabilities.js"
import type { BureauStatus } from "../shared/status.js"
import type { BureauStorage } from "./bureau-storage.js"
import type { createDirectory } from "./directory.js"
import type { createRooms } from "./rooms.js"
import { StorageError } from "./storage.js"

import type { MemberAgent } from "./member-access.js"

interface Modules {
  attachMember?(agent: MemberAgent, employeeId?: string, task?: () => Promise<{ title: string; workspacePath: string } | undefined>): Promise<() => void>
  storage(): Promise<BureauStorage>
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
    directory: modules?.directory ?? unavailable,
    rooms: modules?.rooms ?? unavailable,
  }
}
