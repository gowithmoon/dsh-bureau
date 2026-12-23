import type { BureauCapabilities } from "./capabilities.js"
import type { BureauStatus } from "../shared/status.js"

/** Entry point for Bureau operations; callers never access Host capabilities directly. */
export function createBureau(capabilities: Pick<BureauCapabilities, "storage">) {
  return {
    async status(): Promise<BureauStatus> {
      return { ready: await capabilities.storage.ready() }
    },
  }
}
