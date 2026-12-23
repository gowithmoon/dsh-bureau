import { randomUUID } from "node:crypto"
import type { Room, RoomDetails } from "../shared/rooms.js"
import type { Workspace } from "../shared/coordinator.js"
import type { BureauStorage } from "./bureau-storage.js"
import type { createDirectory } from "./directory.js"
import { decodeDepartment, decodeEmployee } from "./directory-validation.js"
import { serialQueue, StorageError } from "./storage.js"

const messages = {
  unknown_caller: "This operation requires a Bureau coordinator conversation.",
  invalid_workspace: "Choose a workspace registered in DSH.",
  invalid_input: "Provide a valid room title and participant identifiers.",
  unknown_room: "This room does not exist.",
  unknown_employee: "An employee does not exist.",
  disabled_employee: "A disabled employee cannot join a room.",
  forbidden: "This room belongs to another coordinator conversation.",
  room_archived: "Archived rooms cannot be changed.",
} as const
export class RoomError extends Error {
  constructor(readonly code: keyof typeof messages) { super(messages[code]) }
}

function isId(value: unknown): value is string { return typeof value === "string" && !!value.trim() }
function ids(value: unknown, allowOmitted = false): string[] {
  if (allowOmitted && value === undefined) return []
  if (!Array.isArray(value) || !value.every(isId)) throw new RoomError("invalid_input")
  return [...new Set(value)]
}
function title(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new RoomError("invalid_input")
  return value.trim()
}
function decodeRoom(value: unknown): Room {
  const v = value as Partial<Room> | null
  if (!v || !isId(v.id) || !isId(v.title) || !isId(v.ownerSessionId) || !isId(v.workspacePath) ||
    !Array.isArray(v.participantIds) || !v.participantIds.every(isId) || new Set(v.participantIds).size !== v.participantIds.length ||
    typeof v.archived !== "boolean" || !Number.isSafeInteger(v.createdAt) || !Number.isSafeInteger(v.updatedAt))
    throw new StorageError("storage_invalid")
  return v as Room
}

interface Dependencies {
  storage: BureauStorage
  directory: ReturnType<typeof createDirectory>
  isCoordinator(id: string): Promise<boolean>
  workspaces(): Promise<readonly Workspace[]>
}

export function createRooms(deps: Dependencies) {
  const table = deps.storage.table("rooms", decodeRoom)
  const employees = deps.storage.table("employees", decodeEmployee)
  const departments = deps.storage.table("departments", decodeDepartment)
  const run = serialQueue()
  function records() {
    return table.entries().map(([key, room]) => {
      if (key !== room.id) throw new StorageError("storage_invalid")
      return room
    })
  }
  function find(roomId: unknown) {
    const room = records().find(item => item.id === roomId)
    if (!room) throw new RoomError("unknown_room")
    return room
  }
  async function requireCoordinator(sessionId: unknown) {
    if (!isId(sessionId) || !await deps.isCoordinator(sessionId)) throw new RoomError("unknown_caller")
    return sessionId
  }
  function eligible(participantIds: string[]) {
    const people = new Map(employees.entries())
    for (const id of participantIds) {
      const person = people.get(id)
      if (!person) throw new RoomError("unknown_employee")
      if (person.disabled) throw new RoomError("disabled_employee")
    }
  }
  function assertEditable(room: Room) {
    if (room.archived) throw new RoomError("room_archived")
  }
  // Room membership mutations share the directory queue with employee deletion.
  // The lock order is directory then room, including the deletion callback.
  const membership = <T>(task: () => Promise<T>) => deps.directory.withEmployeeRecords(() => run(task))
  return {
    requireCoordinator,
    workspaces: deps.workspaces,
    create: (sessionId: unknown, input: { title?: unknown; workspacePath?: unknown; participantIds?: unknown }) => membership(async () => {
      const ownerSessionId = await requireCoordinator(sessionId)
      const workspace = (await deps.workspaces()).find(item => item.path === input.workspacePath)
      if (!workspace) throw new RoomError("invalid_workspace")
      const participantIds = ids(input.participantIds, true)
      eligible(participantIds)
      const now = Date.now()
      const room: Room = { id: randomUUID(), title: title(input.title), workspacePath: workspace.path,
        ownerSessionId, participantIds, archived: false, createdAt: now, updatedAt: now }
      await table.put(room.id, room)
      return room
    }),
    addParticipants: (sessionId: unknown, roomId: unknown, employeeIds: unknown) => membership(async () => {
      const owner = await requireCoordinator(sessionId)
      const room = find(roomId)
      if (room.ownerSessionId !== owner) throw new RoomError("forbidden")
      assertEditable(room)
      const newIds = ids(employeeIds)
      eligible(newIds)
      const participantIds = [...new Set([...room.participantIds, ...newIds])]
      if (participantIds.length === room.participantIds.length) return room
      const next = { ...room, participantIds, updatedAt: Date.now() }
      await table.put(room.id, next)
      return next
    }),
    list: (options: { includeArchived?: boolean } = {}) => run(async () => records()
      .filter(room => options.includeArchived || !room.archived)
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))),
    details: (roomId: unknown): Promise<RoomDetails> => run(async () => {
      const room = find(roomId)
      const people = new Map(employees.entries())
      const names = new Map(departments.entries().map(([id, item]) => [id, item.name]))
      return { room, participants: room.participantIds.flatMap(id => {
        const employee = people.get(id)
        return employee ? [{ id, name: employee.name, title: employee.title,
          departments: employee.departmentIds.flatMap(key => names.has(key) ? [names.get(key)!] : []) }] : []
      }) }
    }),
    rename: (roomId: unknown, value: unknown) => run(async () => {
      const room = find(roomId)
      assertEditable(room)
      const next = { ...room, title: title(value), updatedAt: Date.now() }
      await table.put(room.id, next)
      return next
    }),
    removeEmployee: (employeeId: string) => run(async () => {
      for (const room of records()) if (room.participantIds.includes(employeeId)) {
        await table.put(room.id, { ...room, participantIds: room.participantIds.filter(id => id !== employeeId), updatedAt: Date.now() })
      }
    }),
  }
}
