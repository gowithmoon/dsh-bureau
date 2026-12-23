import type { Employee } from "../shared/directory.js"

export const askUser = "ask_user_question"
const resourceTools = new Set(["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"])
export const isMcpTool = (name: string) => name.startsWith("mcp__") || resourceTools.has(name)
interface Call { name: string; args?: unknown; owners?: readonly string[]; configured?: readonly string[] }
export function decideMemberCall(employee: Pick<Employee, "disabled" | "mcp"> | undefined, call: Call) {
  if (call.name === askUser) return { code: "UNKNOWN_TOOL", reason: "This tool is not available to Bureau members." }
  if (!isMcpTool(call.name) && !call.name.startsWith("bureau_")) return
  if (!employee) return { code: "unknown_caller", reason: "No Bureau member is bound to this session." }
  if (employee.disabled) return { code: "disabled_employee", reason: "This Bureau member is disabled." }
  if (!isMcpTool(call.name)) return
  const args = call.args as { server?: unknown } | null | undefined
  const server = resourceTools.has(call.name) ? args?.server : call.owners?.length === 1 ? call.owners[0] : undefined
  if (typeof server !== "string" || !call.configured?.includes(server) || !employee.mcp.includes(server))
    return { code: "unknown_mcp", reason: typeof server === "string" ? `MCP server ${JSON.stringify(server)} is not assigned or available.` : "MCP server ownership is missing or ambiguous." }
}

export interface ToolDefinition { name: string; origin?: ToolDefinition }
interface Presentation { sections: { name: string; text: string }[] }
export interface MemberAgent {
  id: string
  ctx: {
    tools: {
      getAll(agent: MemberAgent): readonly ToolDefinition[]
      restrict(filter: { deny: string[] }): () => void
      guard(check: (exec: { name: string; arguments: unknown; agent?: { id: string }; definition?: ToolDefinition }) =>
        { reason: string; info: { code: string; name: string } } | undefined): () => void
    }
    on(event: "system-prompt/assemble", handler: (input: Presentation, context: unknown, next: () => Promise<Presentation>) => Promise<Presentation>): () => void
    systemPrompt: { section(section: { name: string; order: number; text: () => string; interpolate: boolean }): () => void }
  }
}
export interface MemberAccess {
  employee(): Employee | undefined
  description?(employee: Employee): Promise<string>
  skills(): Promise<readonly string[]>
  mcp(definition?: ToolDefinition): { configured: readonly string[]; owners: readonly string[] }
}
export function attachMemberAccess(agent: MemberAgent, access: MemberAccess) {
  const ctx = agent.ctx
  const undo: (() => void)[] = []
  let hide: (() => void) | undefined
  let recommendations: readonly string[] = []
  const read = () => { try { return access.employee() } catch { return undefined } }
  const check = (name: string, employee: Employee | undefined, args?: unknown, definition?: ToolDefinition) => {
    let ownership
    if (isMcpTool(name)) try { ownership = access.mcp(definition) } catch { /* unknown ownership denies */ }
    return decideMemberCall(employee, { name, args, ...ownership })
  }
  function refreshVisibility() {
    const employee = read()
    // Lift only our own auxiliary visibility rule before sampling tool definitions.
    hide?.(); hide = undefined
    const knownDenied = ctx.tools.getAll(agent).filter(tool => {
      if (!tool.name.startsWith("mcp__")) return false
      const ownership = access.mcp(tool)
      return ownership.owners.length === 1 && !!decideMemberCall(employee, { name: tool.name, ...ownership })
    }).map(tool => tool.name)
    if (knownDenied.length) hide = ctx.tools.restrict({ deny: knownDenied })
  }
  const dispose = () => { hide?.(); hide = undefined; for (const release of undo.splice(0).reverse()) release() }
  try {
    undo.push(ctx.tools.guard(exec => {
      const denial = check(exec.name, exec.agent?.id === agent.id ? read() : undefined, exec.arguments, exec.definition)
      return denial && { reason: denial.reason, info: { code: denial.code, name: "BureauAccessDenied" } }
    }))
    undo.push(ctx.tools.restrict({ deny: [askUser] }))
    const text = async () => {
      const employee = read()
      if (!employee || employee.disabled) return "This Bureau member is unavailable."
      const skills = employee.skills.filter(skill => recommendations.includes(skill))
      return [await access.description?.(employee) ?? `You are ${employee.name}${employee.title ? ` (${employee.title})` : ""}, a Bureau member.`, employee.persona,
        `Recommended skills (guidance only; the global DSH skill catalog remains available): ${skills.length ? skills.join(", ") : "none"}.`,
        "Use a text message rather than a question card."].filter(Boolean).join("\n")
    }
    undo.push(ctx.systemPrompt.section({ name: "bureau_member", order: 500, interpolate: false, text: () => "This is a Bureau member session. Use a text message rather than a question card." }))
    undo.push(ctx.on("system-prompt/assemble", async (_input, _context, next) => {
      const [presentation, skills] = await Promise.all([next(), access.skills().catch(() => [])])
      recommendations = skills
      try { refreshVisibility() } catch { /* Auxiliary visibility must not affect the turn or the guard. */ }
      const rendered = await text()
      return { ...presentation, sections: presentation.sections.map(section => section.name === "bureau_member" ? { ...section, text: rendered } : section) }
    }))
  } catch (error) { dispose(); throw error }
  try { refreshVisibility() } catch { /* The guard still runs. */ }
  return { dispose, refreshVisibility }
}
