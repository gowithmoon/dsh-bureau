import type { BureauCapabilities } from "../src/host/capabilities.js"

export function memoryCapabilities(options: {
  storageReady?: boolean
  workspaces?: readonly string[]
  skills?: readonly string[]
  mcp?: readonly string[]
} = {}): BureauCapabilities {
  const sessions = new Map<string, { cwd: string; inbox: string[] }>()
  function requireSession(id: string) {
    const session = sessions.get(id)
    if (!session) throw new Error(`Unknown session: ${id}`)
    return session
  }
  return {
    sessions: {
      async create({ cwd }) {
        const id = `session-${sessions.size + 1}`
        sessions.set(id, { cwd, inbox: [] })
        return id
      },
      async resume(id) { requireSession(id) },
      async wake(id, prompt) { requireSession(id).inbox.push(prompt) },
    },
    workspaces: { async list() { return options.workspaces ?? [] } },
    skills: { async list() { return options.skills ?? [] } },
    mcp: { async list() { return options.mcp ?? [] } },
    storage: { async ready() { return options.storageReady ?? true } },
  }
}
