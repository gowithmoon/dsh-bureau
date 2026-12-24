import type { BureauStorage } from "./bureau-storage.js"
import { StorageError } from "./storage.js"

// Only a session marker survives removal: no employee, room, or workspace association.
export const memberHistory = (storage: BureauStorage) => storage.table("former_member_sessions", value => {
  if (value !== true) throw new StorageError("storage_invalid")
  return true
})
