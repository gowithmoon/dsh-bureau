import type { BureauCapabilities } from "./capabilities.js"
import type { BureauStatus } from "../shared/status.js"
import type { BureauStorage } from "./bureau-storage.js"
import type { createDirectory } from "./directory.js"
import type { createRooms } from "./rooms.js"

interface Modules {
  storage(): Promise<BureauStorage>
  directory(): Promise<ReturnType<typeof createDirectory>>
  rooms(): Promise<ReturnType<typeof createRooms>>
}

/** Operations shared by the authenticated Web API and future Bureau tools. */
export function createBureau(capabilities: Pick<BureauCapabilities, "storage">, modules?: Modules) {
  const unavailable = async (): Promise<never> => { throw new Error("Bureau storage unavailable") }
  return {
    async status(): Promise<BureauStatus> { return { ready: await capabilities.storage.ready() } },
    storage: modules?.storage ?? unavailable,
    directory: modules?.directory ?? unavailable,
    rooms: modules?.rooms ?? unavailable,
  }
}
