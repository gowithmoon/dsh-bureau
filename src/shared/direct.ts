export const directPath = "api/bureau/direct"
export interface DirectWorkspace { id: string; path: string; title: string }
export type DirectResult = { sessionId: string; workspaces?: never } | { workspaces: readonly DirectWorkspace[]; sessionId?: never }
