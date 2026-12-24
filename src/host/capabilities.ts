/** Bureau-owned ports. DSH types and object lifetimes belong in the Host adapter. */
export interface SessionCapability {
  create(input: { cwd: string }): Promise<string>
  resume(sessionId: string): Promise<void>
  wake(sessionId: string, prompt: string): Promise<void>
}
export interface WorkspaceCapability { list(): Promise<readonly string[]> }
export interface SkillCapability { list(): Promise<readonly string[]> }
export interface McpCapability { list(): Promise<readonly string[]> }
export interface StorageCapability { ready(): Promise<boolean> }

export interface BureauCapabilities {
  sessions: SessionCapability
  workspaces: WorkspaceCapability
  skills: SkillCapability
  mcp: McpCapability
  storage: StorageCapability
}
