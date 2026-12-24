export const statusPath = "api/bureau/status"
export interface BureauStatus { ready: boolean; code?: "storage_incompatible" | "storage_invalid" }
