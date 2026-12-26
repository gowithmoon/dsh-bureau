import type { createBureau } from "./bureau.js"
import { DirectoryError, object } from "./directory-validation.js"
import { RoomError } from "./rooms.js"
import { StorageError } from "./storage.js"

type Bureau = ReturnType<typeof createBureau>
interface Agent { id: string; ctx: { tools: { register(options: object): () => void } } }
type Property = { type?: string; enum?: readonly unknown[]; [keyword: string]: unknown }
type Shape = { properties: Record<string, Property>; required: string[] }
const string = { type: "string", minLength: 1 }
const boolean = { type: "boolean" }
const strings = { type: "array", items: string }
const shape = (properties: Record<string, Property>, required: string[] = []) => ({ type: "object", additionalProperties: false, properties, required })

class ArgumentError extends Error { constructor(readonly field: string, message: string) { super(message) } }
const fits = ({ type, enum: values }: Property, value: unknown) => (values === undefined || values.includes(value)) &&
  (type === undefined || (type === "array" ? Array.isArray(value) : type === "integer" ? Number.isSafeInteger(value)
    : type === "object" ? !!value && typeof value === "object" && !Array.isArray(value) : typeof value === type))
// Do not rely on the host to enforce the schema. Name the top-level field to correct so a misnamed key
// does not read as an absent value; nested fields stay with the domain validators.
function checkArguments(args: Record<string, unknown>, { properties, required }: Shape) {
  const names = Object.keys(properties)
  const missing = required.filter(key => args[key] === undefined)
  const unknown = Object.keys(args).filter(key => !names.includes(key))
  const mistyped = names.filter(key => args[key] !== undefined && !fits(properties[key]!, args[key]))
  const field = missing[0] ?? unknown[0] ?? mistyped[0]
  if (field === undefined) return
  const expected = (key: string) => properties[key]!.type ?? `one of ${(properties[key]!.enum ?? []).join(", ")}`
  throw new ArgumentError(field, [
    missing.length ? `Missing required fields: ${missing.join(", ")}.` : "",
    unknown.length ? `Unknown fields: ${unknown.join(", ")}.` : "",
    mistyped.length ? `Wrong type: ${mistyped.map(key => `${key} must be ${expected(key)}`).join("; ")}.` : "",
    `Expected arguments: { ${names.map(key => required.includes(key) ? key : `${key}?`).join(", ")} }.`,
  ].filter(Boolean).join(" "))
}

export function installRoomTools(agent: Agent, bureau: Bureau, role: "coordinator" | "employee" = "coordinator") {
  const disposers: (() => void)[] = []
  const dispose = () => { for (const undo of disposers.splice(0).reverse()) undo() }
  function register(name: string, description: string, parameters: Shape,
    run: (args: Record<string, unknown>, sessionId: string) => Promise<unknown>) {
    disposers.push(agent.ctx.tools.register({ name, description, parameters, host: "independent",
      output: { schema: { type: "string" }, render: (_args: unknown, text: string) => [{ type: "text", text }] },
      async execute(raw: unknown, exec?: { agent?: Agent }) {
        try {
          if (exec?.agent !== agent) throw new RoomError("unknown_caller")
          const args = object(raw)
          checkArguments(args, parameters)
          return JSON.stringify(await run(args, exec.agent.id))
        } catch (error) {
          if (error instanceof ArgumentError) return JSON.stringify({ code: "invalid_input", field: error.field, message: error.message })
          if (error instanceof DirectoryError) {
            const { code, field, value } = error
            return JSON.stringify({ code, field, value, message: field === undefined
              ? "Check the tool arguments against the schema."
              : `Correct the ${field} field (${code}).` })
          }
          if (error instanceof RoomError || error instanceof StorageError) {
            const code = error instanceof RoomError && error.code === "message_too_long" ? "invalid_input" : error.code
            return JSON.stringify({ code, message: error.message, ...(error instanceof RoomError && error.detail) })
          }
          console.error("Bureau tool operation failed", error)
          return JSON.stringify({ code: "operation_failed", message: "Bureau could not complete the operation." })
        }
      },
    }))
  }
  const directory = async (id: string) => {
    await (await bureau.rooms()).requireCoordinator(id)
    return bureau.directory()
  }
  try {
    const cursor = { type: "integer", minimum: 0 }
    register("bureau_send_message", "Save a plain-text task room message.",
      shape({ roomId: string, content: { ...string, maxLength: 32_000 }, mentions: strings, kind: { enum: ["text", "report"] } }, ["roomId", "content"]),
      async (args, id) => (await bureau.rooms()).sendMessage(id, args.roomId, args))
    register("bureau_read_room", "Read task room details and messages. Omit afterSeq to advance this session’s read cursor.",
      shape({ roomId: string, afterSeq: cursor, limit: { type: "integer", minimum: 1, maximum: 100 } }, ["roomId"]),
      async (args, id) => (await bureau.rooms()).readRoom(id, args.roomId, args))
    if (role === "employee") return dispose
    register("bureau_member_status", "Inspect the current member status in a task room owned by this coordinator conversation.",
      shape({ roomId: string, employeeId: string }, ["roomId"]),
      async (args, id) => (await bureau.rooms()).memberStatus(id, args.roomId, args.employeeId))
    // The domain applies the character limit after trimming the reason.
    register("bureau_stop_member", "Stop one participant in this coordinator's task room after checking bureau_member_status. Give a reason of at most 500 characters after trimming. Does not wake anyone or prevent reassignment.",
      shape({ roomId: string, employeeId: string, reason: string }, ["roomId", "employeeId", "reason"]),
      async (args, id) => bureau.stopMember(id, args.roomId, args.employeeId, args.reason))
    register("bureau_progress", "Replace the current progress card of a task room owned by this coordinator conversation.",
      shape({ roomId: string, steps: { type: "array", maxItems: 20, items: shape({
        title: { ...string, maxLength: 200 }, status: { enum: ["pending", "running", "done", "blocked", "failed"] },
        detail: { type: "string", maxLength: 2000 },
      }, ["title", "status"]) } }, ["roomId", "steps"]),
      async (args, id) => (await bureau.rooms()).setProgress(id, args.roomId, args.steps))
    register("bureau_toolset", "List registered workspaces, departments, skills and configured MCP servers for Bureau.", shape({}), async (_args, id) => {
      const toolset = await (await directory(id)).readToolset()
      const rooms = await bureau.rooms()
      try { return { ...toolset, workspaces: await rooms.workspaces() } } catch {
        return { ...toolset, workspaces: [], warnings: [...toolset.warnings, "workspaces"] }
      }
    })
    register("bureau_list_employees", "Find existing Bureau employees by optional department. Disabled employees are excluded by default.",
      shape({ departmentId: string, includeDisabled: boolean }), async (args, id) => {
        const { employees, departments } = await (await directory(id)).listEmployees(args)
        return { employees: employees.map(({ id, name, title, departmentIds, skills, mcp, disabled }) => ({ id, name, title, departmentIds, skills, mcp, disabled })),
          departments: departments.map(({ id, name }) => ({ id, name })) }
      })
    register("bureau_set_employees", "Recruit or update Bureau employees. Omit id and provide name to recruit; provide id to update only supplied fields.",
      shape({ employees: { type: "array", minItems: 1, maxItems: 100, items: shape({
        id: string, name: string, title: { type: "string" }, persona: { type: "string" },
        departmentIds: strings, skills: strings, mcp: strings, disabled: boolean,
      }) } }, ["employees"]), async (args, id) => ({ employees: (await (await directory(id)).setEmployees(args.employees)).changedEmployees }))
    register("bureau_create_room", "Create a task room in a registered workspace, optionally with eligible employees.",
      shape({ title: string, workspacePath: string, participantIds: strings }, ["title", "workspacePath"]), async (args, id) => {
        const { id: roomId, title, workspacePath, participantIds } = await (await bureau.rooms()).create(id, args)
        return { roomId, title, workspacePath, participantIds }
      })
    register("bureau_add_participant", "Add eligible employees to a task room owned by this coordinator conversation.",
      shape({ roomId: string, employeeIds: strings }, ["roomId", "employeeIds"]), async (args, id) => {
        const { id: roomId, participantIds } = await (await bureau.rooms()).addParticipants(id, args.roomId, args.employeeIds)
        return { roomId, participantIds }
      })
  } catch (error) { dispose(); throw error }
  return dispose
}
