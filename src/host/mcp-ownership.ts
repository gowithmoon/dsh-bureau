import type { ToolDefinition } from "./member-access.js"

interface StatusHandle { registers(definition: ToolDefinition): boolean }
interface Instance { ready: Promise<StatusHandle> }
interface Manager {
  list(): readonly { name: string; configured: boolean }[]
  instances?: Map<string, { retired?: boolean; instance?: Instance }>
}

// rc.4 compatibility seam: the public manager list deliberately exposes no connection
// handles. Read only the current instance identity and its live registration predicate;
// never inspect its settings, credentials, or tool-name namespace for authorization.
export function createMcpOwnership(manager: () => Manager | undefined) {
  const ready = new WeakMap<Instance, StatusHandle | undefined>()
  function resolve(definition?: ToolDefinition) {
    const live = manager()
    const configured = live?.list().filter(row => row.configured).map(row => row.name) ?? []
    const owners: string[] = []
    const seen = new Set<ToolDefinition>()
    for (let tool = definition; tool && !seen.has(tool); tool = tool.origin) seen.add(tool)
    if (!(live?.instances instanceof Map)) return { configured: [], owners }
    for (const name of configured) {
      const record = live.instances.get(name)
      const instance = record?.retired ? undefined : record?.instance
      if (!instance) continue
      if (!ready.has(instance)) {
        ready.set(instance, undefined)
        void instance.ready.then(cell => { if (typeof cell.registers === "function") ready.set(instance, cell) }).catch(() => {})
      }
      const cell = ready.get(instance)
      if (cell && [...seen].some(tool => cell.registers(tool))) owners.push(name)
    }
    return { configured, owners }
  }
  return resolve
}
