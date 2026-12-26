import { randomUUID } from "node:crypto"
import { maxMessageChars, progressStatuses, type ProgressCard, type MessagePage, type Room, type RoomDetails, type RoomListItem, type RoomMessage, type SessionProgress } from "../shared/rooms.js"
import type { Workspace } from "../shared/coordinator.js"
import type { EmployeeTaskSession } from "../shared/employee-task-sessions.js"
import type { BureauStorage } from "./bureau-storage.js"
import type { createDirectory } from "./directory.js"
import { decodeDepartment, decodeEmployee } from "./directory-validation.js"
import type { openRoomMessages } from "./room-messages.js"
import { serialQueue, StorageError } from "./storage.js"
import type { StopMemberResult, StopRoomResult, WakeWarning } from "../shared/rooms.js"
import { planRoomWakes, summarizeProgress, type RoomWakeTarget } from "../shared/room-rules.js"
import { memberHistory } from "./member-history.js"
import type { TaskStatus } from "./task-status.js"
import type { MemberStatus, RoomMemberStatus } from "../shared/member-status.js"

const messages = {
  unknown_caller: "This operation requires a Bureau coordinator conversation.",
  invalid_workspace: "Choose a workspace registered in DSH: pass one of options as workspacePath, exactly as listed.",
  invalid_input: "Check the room operation parameters.",
  message_too_long: `Room messages cannot exceed ${maxMessageChars} characters.`,
  unknown_room: "This room does not exist.",
  unknown_employee: "An employee does not exist.",
  disabled_employee: "A disabled employee cannot join a room.",
  forbidden: "This room belongs to another coordinator conversation.",
  not_participant: "This task session is not a participant in the requested room.",
  room_archived: "Archived rooms cannot be changed.",
} as const
export class RoomError extends Error {
  constructor(readonly code: keyof typeof messages,
    readonly detail?: { field: string; value: unknown; options?: readonly string[] }) { super(messages[code]) }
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
function integer(value: unknown, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new RoomError("invalid_input")
  return value
}
interface MessageInput { content?: unknown; mentions?: unknown; kind?: unknown }
export type RoomWake = {
  room: Room; target: string; reason: RoomWakeTarget["reason"] | "error" | "silent" | "stopped"
  author: Pick<RoomMessage, "senderKind" | "senderName">
}
export type { WakeWarning } from "../shared/rooms.js"
export const maxStopReasonChars = 500
export type { StopMemberResult } from "../shared/rooms.js"
export interface TaskSessionIdentity { sessionId: string; workspacePath: string }
export interface TaskStopOutcome { stopped: boolean; unavailable?: boolean; active?: boolean }
interface ReadCursor { roomId: string; sessionId: string; lastReadSeq: number }
interface RoomSession { roomId: string; employeeId: string; sessionId: string; initialSessionId?: string }
interface FormerParticipation { roomId: string; employeeId: string; sessionId: string | null }
function decodeSession(value: unknown): RoomSession {
  const v = value as Partial<RoomSession> | null
  if (!v || !isId(v.roomId) || !isId(v.employeeId) || !isId(v.sessionId) ||
    (v.initialSessionId !== undefined && !isId(v.initialSessionId))) throw new StorageError("storage_invalid")
  return v as RoomSession
}
const bindingKey = (binding: RoomSession) => binding.initialSessionId ?? binding.sessionId
const cursorKey = (roomId: string, sessionId: string) => Buffer.from(JSON.stringify([roomId, sessionId])).toString("base64url")
const participationKey = ({ roomId, employeeId }: FormerParticipation) => Buffer.from(JSON.stringify([roomId, employeeId])).toString("base64url")
function decodeFormerParticipation(value: unknown): FormerParticipation {
  const v = value as Partial<FormerParticipation> | null
  if (!v || !isId(v.roomId) || !isId(v.employeeId) || (v.sessionId !== null && !isId(v.sessionId)))
    throw new StorageError("storage_invalid")
  return { roomId: v.roomId, employeeId: v.employeeId, sessionId: v.sessionId }
}
function steps(value: unknown): ProgressCard["steps"] {
  if (!Array.isArray(value) || value.length > 20) throw new RoomError("invalid_input")
  return value.map((step: Partial<ProgressCard["steps"][number]> | null) => {
    if (!step || !isId(step.title) || step.title.length > 200 || !step.status || !progressStatuses.includes(step.status) ||
      (step.detail !== undefined && (typeof step.detail !== "string" || step.detail.length > 2000)))
      throw new RoomError("invalid_input")
    return { title: step.title.trim(), status: step.status, ...(step.detail !== undefined && { detail: step.detail }) }
  })
}
function decodeProgress(value: unknown): ProgressCard {
  const v = value as Partial<ProgressCard> | null
  if (!v || !isId(v.roomId) || typeof v.updatedAt !== "number" || !Number.isSafeInteger(v.updatedAt))
    throw new StorageError("storage_invalid")
  try { return { roomId: v.roomId, updatedAt: v.updatedAt, steps: steps(v.steps) } }
  catch { throw new StorageError("storage_invalid") }
}
function decodeCursor(value: unknown): ReadCursor {
  const v = value as Partial<ReadCursor> | null
  if (!v || !isId(v.roomId) || !isId(v.sessionId) || typeof v.lastReadSeq !== "number" ||
      !Number.isSafeInteger(v.lastReadSeq) || v.lastReadSeq < 1) throw new StorageError("storage_invalid")
  return v as ReadCursor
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
  messages: ReturnType<typeof openRoomMessages>
  directory: ReturnType<typeof createDirectory>
  isCoordinator(id: string): Promise<boolean>
  isDirect?(id: string): Promise<boolean>
  workspaces(): Promise<readonly Workspace[]>
  onChange?(id: string): void
  wake?(request: RoomWake): Promise<WakeWarning | "skipped" | undefined>
  onTaskRemoved?(sessionId: string): void
  onSessionRolesChange?(): void
  taskStatus?(sessionId: string, diagnostics?: boolean): Promise<TaskStatus> | undefined
  taskHasWork?(task: TaskSessionIdentity): Promise<boolean>
  wasWakeHandedOff?(wakeId: string, sessionId: string): boolean | Promise<boolean>
  stopTask?(task: TaskSessionIdentity): Promise<TaskStopOutcome>
  stopCoordinator?(sessionId: string): StopRoomResult["coordinator"]
  roomStopText?(): string
  memberStopText?(): Promise<(name: string, reason: string) => string>
}

export function createRooms(deps: Dependencies) {
  const table = deps.storage.table("rooms", decodeRoom)
  const employees = deps.storage.table("employees", decodeEmployee)
  const departments = deps.storage.table("departments", decodeDepartment)
  const run = serialQueue()
  // UI confirmation for a successful stop which may not end a native turn.
  // Real turn outcomes remain owned by the native event projection.
  const stoppedTasks = new Set<string>()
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
  const cursors = deps.storage.table("read_cursors", decodeCursor)
  const sessions = deps.storage.table("room_sessions", decodeSession)
  const progress = deps.storage.table("progress", decodeProgress)
  const formerParticipation = deps.storage.table("former_room_participation", decodeFormerParticipation)
  function formerRecords() {
    return formerParticipation.entries().map(([key, row]) => {
      if (key !== participationKey(row)) throw new StorageError("storage_invalid")
      return row
    })
  }
  function taskRecords() {
    const pairs = new Set<string>()
    const identities = new Set<string>()
    return sessions.entries().map(([key, binding]) => {
      const pair = JSON.stringify([binding.roomId, binding.employeeId])
      if (key !== bindingKey(binding) || pairs.has(pair) || identities.has(binding.sessionId)) throw new StorageError("storage_invalid")
      pairs.add(pair)
      identities.add(binding.sessionId)
      return binding
    })
  }
  async function otherRole(sessionId: string) {
    return await deps.isCoordinator(sessionId) || await deps.isDirect?.(sessionId)
  }
  function taskSnapshot(binding: RoomSession | undefined) {
    if (!binding) return
    const employee = employees.get(binding.employeeId)
    const room = table.get(binding.roomId)
    if (room?.id !== binding.roomId || employee?.id !== binding.employeeId ||
      !room.participantIds.includes(binding.employeeId)) return
    return { ...binding, workspacePath: room.workspacePath, archived: room.archived }
  }
  async function verifiedTask(binding: RoomSession | undefined) {
    const snapshot = taskSnapshot(binding)
    if (snapshot && !await otherRole(snapshot.sessionId)) return snapshot
  }
  function findTask(sessionId: string) {
    const initial = sessions.get(sessionId)
    if (initial?.sessionId === sessionId) return taskSnapshot(initial)
    return taskSnapshot(sessions.entries().find(([, binding]) => binding.sessionId === sessionId)?.[1])
  }
  async function dropTask(binding: RoomSession) {
    stoppedTasks.delete(binding.sessionId)
    await memberHistory(deps.storage).put(binding.sessionId, true)
    await cursors.delete(cursorKey(binding.roomId, bindingKey(binding)))
    await sessions.delete(bindingKey(binding))
    deps.messages.taskWakeOrigins.forgetSession(binding.sessionId)
    deps.onTaskRemoved?.(binding.sessionId)
    deps.onSessionRolesChange?.()
  }
  const readProgress = (roomId: string) => progress.get(roomId) ?? null
  const progressSummary = ({ id, title }: Room): SessionProgress["rooms"][number] => ({ id, title, progress: readProgress(id) })
  function listItem(room: Room): RoomListItem {
    const card = readProgress(room.id)
    const summary = card && summarizeProgress(card.steps)
    const current = summary?.current
    return { ...room, lastMessageAt: deps.messages.latestAt(room.id), progressSummary: card && summary && current ? {
      current: { title: current.title, status: current.status }, counts: summary.counts, total: summary.total, updatedAt: card.updatedAt,
    } : null }
  }
  function listRooms(options: { includeArchived?: boolean; archivedOnly?: boolean }) {
    return records().filter(room => options.archivedOnly ? room.archived : options.includeArchived || !room.archived)
      .map(listItem)
      .sort((a, b) => (b.lastMessageAt ?? b.createdAt) - (a.lastMessageAt ?? a.createdAt) || a.id.localeCompare(b.id))
  }
  function details(room: Room, includeParticipantColor = false): RoomDetails {
    const people = new Map(employees.entries())
    const groups = new Map(departments.entries())
    const wakeWarnings = deps.messages.wakes.warnings(room.id)
    return { room, progress: readProgress(room.id), ...(wakeWarnings.length && { wakeWarnings }), participants: room.participantIds.flatMap(id => {
      const employee = people.get(id)
      if (!employee) return []
      const membership = employee.departmentIds.map(key => groups.get(key)).filter(item => item !== undefined)
      const color = includeParticipantColor ? membership.find(item => item.color)?.color : undefined
      return [{ id, name: employee.name, title: employee.title, departments: membership.map(item => item.name), ...(color && { color }) }]
    }) }
  }
  async function ownedRoom(sessionId: unknown, roomId: unknown) {
    const owner = await requireCoordinator(sessionId)
    const room = find(roomId)
    if (room.ownerSessionId !== owner) throw new RoomError("forbidden")
    return room
  }
  // Capture directory, room and queue data together, then release the mutation
  // queues before consulting the Host (which may replay a cold native log).
  function memberStatusSnapshot(room: Room, employeeId?: unknown) {
    if (employeeId !== undefined && (!isId(employeeId) || !room.participantIds.includes(employeeId)))
      throw new RoomError("invalid_input")
    const bindings = new Map(taskRecords().filter(row => row.roomId === room.id).map(row => [row.employeeId, row]))
    const participants = (employeeId === undefined ? room.participantIds : [employeeId]).flatMap(id => {
      const employee = employees.get(id)
      if (!employee) return []
      return [{ id, name: employee.name, disabled: employee.disabled, binding: taskSnapshot(bindings.get(id)), wakes: deps.messages.wakes.forTarget(room.id, id) }]
    })
    return { roomId: room.id, participants }
  }
  async function projectMemberStatus({ roomId, participants }: ReturnType<typeof memberStatusSnapshot>, diagnostics = true): Promise<RoomMemberStatus> {
    const members = await Promise.all(participants.map(async ({ id, name, disabled, binding: candidate, wakes }): Promise<MemberStatus> => {
      const binding = candidate && !await otherRole(candidate.sessionId) ? candidate : undefined
      const [status, queuedWakes] = await Promise.all([
        binding && deps.taskStatus?.(binding.sessionId, diagnostics),
        undelivered(wakes),
      ])
      const state = !binding ? "not_started" : status?.running
        ? status.pendingApproval ? "awaiting_approval" : "working"
        : queuedWakes > 0 ? "queued" : "idle"
      return { employeeId: id, name, disabled,
        state, queuedWakes, ...(binding && { sessionId: binding.sessionId }),
        ...(state === "idle" && binding && (status?.stopped || stoppedTasks.has(binding.sessionId)) && { stopped: true as const }),
        ...(status?.running && status.startedAt !== undefined && { turn: { startedAt: status.startedAt, runningMs: Math.max(0, Date.now() - status.startedAt) } }),
        ...(status?.running && status.pendingApproval && { pendingApproval: status.pendingApproval }),
        background: status?.background ?? { jobs: [], subagents: [] },
        ...(diagnostics && { lastActivity: status?.lastActivity, activeTool: status?.activeTool, lastOutput: status?.lastOutput, lastTurn: status?.lastTurn }) }
    }))
    return { roomId, members }
  }
  async function roomCaller(sessionId: unknown, roomId: unknown) {
    if (!isId(sessionId)) throw new RoomError("unknown_caller")
    if (await deps.isCoordinator(sessionId)) {
      const room = find(roomId)
      if (room.ownerSessionId !== sessionId) throw new RoomError("forbidden")
      return { room, sessionId, author: { senderKind: "coordinator" } as const }
    }
    const binding = taskRecords().find(row => row.sessionId === sessionId)
    if (!binding) throw new RoomError("unknown_caller")
    if (binding.roomId !== roomId) throw new RoomError("not_participant")
    const room = find(roomId)
    const employee = employees.get(binding.employeeId)
    if (employee?.id !== binding.employeeId || !room.participantIds.includes(employee.id) || await deps.isDirect?.(sessionId))
      throw new RoomError("not_participant")
    if (employee.disabled) throw new RoomError("disabled_employee")
    return { room, sessionId, cursorSessionId: bindingKey(binding),
      author: { senderKind: "employee", senderEmployeeId: employee.id, senderName: employee.name } as const }
  }
  function withAuthors(page: MessagePage): MessagePage {
    return { ...page, messages: page.messages.map(item => {
      if (!item.senderEmployeeId) return item
      const employee = employees.get(item.senderEmployeeId)
      return employee ? { ...item, senderTitle: employee.title, senderDeleted: false } : { ...item, senderDeleted: true }
    }) }
  }
  function post(room: Room, input: MessageInput, author: Pick<RoomMessage, "senderKind" | "senderEmployeeId" | "senderName">) {
    assertEditable(room)
    const { content, kind = "text" } = input
    if (typeof content === "string" && content.length > maxMessageChars) throw new RoomError("message_too_long")
    if (typeof content !== "string" || !content.trim() ||
      (kind !== "text" && !(kind === "report" && author.senderKind === "employee"))) throw new RoomError("invalid_input")
    const mentions = ids(input.mentions, true)
    if (mentions.some(id => id !== "coordinator" && !room.participantIds.includes(id))) throw new RoomError("invalid_input")
    const participants = mentions.flatMap(id => {
      const employee = id === "coordinator" ? undefined : employees.get(id)
      return employee ? [{ id, disabled: employee.disabled }] : []
    })
    const { targets } = planRoomWakes({ archived: room.archived, participants }, { ...author, kind, mentions })
    const requests: RoomWake[] = targets.map(target => ({ room, ...target,
      author: { senderKind: author.senderKind, senderName: author.senderName } }))
    const saved = deps.messages.append(room.id, { content, mentions, kind, ...author }, deps.wake ? requests : [])
    deps.onChange?.(room.id)
    return { saved, requests }
  }
  async function deliver(request: RoomWake): Promise<WakeWarning | "skipped" | undefined> {
    if (!await prepareWake(request.room.id, request.target, () => true)) return "skipped"
    let result
    try { result = await deps.wake?.(request) } catch { result = "wake_failed" as const }
    const warning = result
    if (warning && warning !== "skipped") await prepareWake(request.room.id, request.target, () => {
      if (deps.messages.wakes.warn(request.room.id, request.target, warning)) deps.onChange?.(request.room.id)
    })
    return result
  }
  function dispatchAllowed(roomId: string, employeeId?: string) {
    const room = table.get(roomId)
    if (room?.id !== roomId || room.archived) return false
    if (employeeId === undefined) return true
    const employee = employees.get(employeeId)
    return employee?.id === employeeId && !employee.disabled && room.participantIds.includes(employeeId)
  }
  const canDispatch = (roomId: string, employeeId?: string) => membership(async () => dispatchAllowed(roomId, employeeId))
  function cancelWake(roomId: string, target: string) {
    if (deps.messages.wakes.cancel(roomId, target)) deps.onChange?.(roomId)
  }
  async function undelivered(wakes: ReturnType<typeof deps.messages.wakes.forTarget>) {
    const received = await Promise.all(wakes.map(async wake =>
      wake.claimed !== 0 && wake.sessionId !== null && await deps.wasWakeHandedOff?.(wake.id, wake.sessionId)))
    return received.filter(value => !value).length
  }
  async function revokeWakes(roomId: string, target: string) {
    const wakes = workWakes(roomId, target)
    const revoked = (await undelivered(wakes)) > 0
    if (wakes.length) {
      if (target === "coordinator") cancelRegularWakes(roomId, target)
      else cancelWake(roomId, target)
    }
    return revoked
  }
  function workWakes(roomId: string, target: string) {
    return deps.messages.wakes.forTarget(roomId, target).filter(wake => wake.reason !== "stopped")
  }
  function cancelRegularWakes(roomId: string, target: string) {
    if (deps.messages.wakes.cancelRegular(roomId, target)) deps.onChange?.(roomId)
  }
  // Call under membership: wake handoff, rebinding and newly assigned work
  // must not cross this cancellation boundary. Leave logging to the caller.
  async function stopMemberWork(room: Room, employeeId: string, revoked: boolean) {
    const candidate = taskRecords().find(row => row.roomId === room.id && row.employeeId === employeeId)
    const binding = await verifiedTask(candidate)
    const outcome = candidate && !binding ? { stopped: false, unavailable: true } : binding && await deps.stopTask?.(binding)
    const stopped = revoked || outcome?.stopped === true
    const result: StopMemberResult = outcome?.unavailable ? "unavailable" : stopped ? "stopped" : "nothing_to_stop"
    if (binding && result === "stopped") stoppedTasks.add(binding.sessionId)
    return { result, stopped, active: stopped || outcome?.active === true }
  }
  const prepareWake = <T>(roomId: string, target: string, handoff: () => T) => membership(async () => {
    if (target === "coordinator" && table.get(roomId)?.archived) {
      cancelRegularWakes(roomId, target)
      if (deps.messages.wakes.hasStopped(roomId, target)) return handoff()
    }
    if (!dispatchAllowed(roomId, target === "coordinator" ? undefined : target)) {
      cancelWake(roomId, target)
      return
    }
    return handoff()
  })
  function scheduleDelivery({ saved, requests }: ReturnType<typeof post>) {
    if (deps.wake && requests.length) setImmediate(() => {
      for (const request of requests) void deliver(request).catch(error =>
        console.error("Bureau background wake failed", { roomId: request.room.id, target: request.target }, error))
    })
    return saved
  }
  const taskErrorText = {
    rate_limit: "模型请求过于频繁。",
    model_auth: "模型服务认证失败。",
    model_quota: "模型服务配额不足。",
    model_connection: "无法连接模型服务。",
    model_timeout: "模型请求超时。",
    model_server: "模型服务出错。",
    turn_failed: "任务回合异常结束，请在原生会话中查看详情。",
    session_unavailable: "无法打开成员的任务会话。",
  } as const
  function saveTaskError(roomId: string, employeeId: string, reason: keyof typeof taskErrorText, eventId?: string) {
    const room = table.get(roomId)
    const employee = employees.get(employeeId)
    if (room?.id !== roomId || room.archived || employee?.id !== employeeId || !room.participantIds.includes(employeeId)) return
    const request: RoomWake = { room, target: "coordinator", reason: "error", author: { senderKind: "system", senderName: employee.name } }
    const ownerReadSeq = cursors.get(cursorKey(roomId, room.ownerSessionId))?.lastReadSeq ?? 0
    const saved = deps.messages.appendError(roomId, employeeId, ownerReadSeq, eventId, {
      senderKind: "system", mentions: [], content: `${employee.name}：${taskErrorText[reason]}`,
    }, deps.wake ? [request] : [])
    if (!saved) return
    deps.onChange?.(roomId)
    return { saved, requests: [request] }
  }
  async function notify({ saved, requests }: ReturnType<typeof post>) {
    const notified: string[] = []
    const warnings: { target: string; code: WakeWarning }[] = []
    const wake = deps.wake
    if (wake) {
      const outcomes = await Promise.all(requests.map(deliver))
      requests.forEach(({ target }, index) => {
        const code = outcomes[index]
        if (code === undefined) notified.push(target)
        else if (code !== "skipped") warnings.push({ target, code })
      })
    }
    return { ...saved, notified, ...(warnings.length && { warnings }) }
  }
  const setArchived = (roomId: unknown, archived: boolean) => run(async () => {
    const room = find(roomId)
    if (room.archived === archived) return room
    const next = { ...room, archived, updatedAt: Date.now() }
    await table.put(room.id, next)
    deps.onChange?.(room.id)
    return next
  })
  return {
    archive: (roomId: unknown) => setArchived(roomId, true),
    restore: (roomId: unknown) => setArchived(roomId, false),
    validateStorage() {
      records()
      taskRecords()
      formerRecords()
      for (const [key, card] of progress.entries()) if (key !== card.roomId) throw new StorageError("storage_invalid")
      for (const [key, cursor] of cursors.entries())
        if (key !== cursorKey(cursor.roomId, cursor.sessionId)) throw new StorageError("storage_invalid")
    },
    wakes: deps.messages.wakes,
    wasMember: (id: string) => memberHistory(deps.storage).get(id) === true,
    clearWakeWarning(roomId: string, target: string) {
      if (deps.messages.wakes.clearWarning(roomId, target)) deps.onChange?.(roomId)
    },
    notifyTaskError: (roomId: string, employeeId: string, reason: "session_unavailable", wakeId: string) =>
      membership(async () => {
        if (deps.messages.wakes.next(roomId, employeeId)?.id === wakeId) return saveTaskError(roomId, employeeId, reason)
      }).then(result => result && scheduleDelivery(result)),
    taskSignal: deps.messages.taskSignal,
    taskStarted: (sessionId: string) => { stoppedTasks.delete(sessionId) },
    taskWakeOrigins: deps.messages.taskWakeOrigins,
    notifyTaskSilence: (sessionId: string, roomId: string, employeeId: string, describe: (name: string) => string) => membership(async () => {
      if (!dispatchAllowed(roomId, employeeId)) return
      const binding = await verifiedTask(taskRecords().find(row => row.sessionId === sessionId))
      if (binding?.roomId !== roomId || binding.employeeId !== employeeId) return
      const room = find(roomId)
      const name = employees.get(employeeId)!.name
      const request: RoomWake = { room, target: "coordinator", reason: "silent", author: { senderKind: "system", senderName: name } }
      const saved = deps.messages.appendSilent(roomId, employeeId, { senderKind: "system", senderName: name, mentions: [], content: describe(name) },
        deps.wake ? [request] : [])
      if (!saved) return
      deps.onChange?.(roomId)
      return { saved, requests: [request] }
    }).then(result => result && scheduleDelivery(result)),
    notifyTaskTurnFailure: (sessionId: string, turn: number, code: unknown) => membership(async () => {
      const binding = await verifiedTask(taskRecords().find(row => row.sessionId === sessionId))
      if (binding?.sessionId !== sessionId) return
      const reason = (() => {
        // Provider messages (and even unknown codes) may contain arbitrary sensitive material.
        switch (code) {
          case "RATE_LIMIT": return "rate_limit"
          case "AUTH": case "MISSING_CREDENTIAL": return "model_auth"
          case "QUOTA": case "ACCOUNT_QUOTA": return "model_quota"
          case "TRANSPORT": case "STREAM_CLOSED": return "model_connection"
          case "TIMEOUT": return "model_timeout"
          case "SERVER": return "model_server"
          default: return "turn_failed"
        }
      })()
      return saveTaskError(binding.roomId, binding.employeeId, reason, JSON.stringify([sessionId, turn]))
    }).then(result => result && scheduleDelivery(result)),
    async recoverWake(roomId: string, target: string) {
      const batch = deps.messages.wakes.next(roomId, target)
      if (!batch) return
      const room = table.get(roomId)
      if (!room) { cancelWake(roomId, target); return }
      await deliver({ room, target, reason: batch.hasStopped ? "stopped" : batch.reason,
        author: { senderKind: batch.senderKind, senderName: batch.senderName ?? undefined } })
    },
    async taskSession(sessionId: string) {
      // DSH awaits agent/created while a direct open can hold its queue.
      // Unbound agents have no task scope to restore; do not wait for directory deletion.
      if (!sessions.get(sessionId) && !sessions.entries().some(([, binding]) => binding.sessionId === sessionId)) return
      return membership(() => verifiedTask(taskRecords().find(row => row.sessionId === sessionId)))
    },
    // Synchronous candidate for capturing an exact native turn boundary, even
    // before tool setup finishes. Silence still revalidates the full binding.
    taskScopeSnapshot(sessionId: string, workspacePath: string | undefined) {
      const task = findTask(sessionId)
      if (task?.workspacePath === workspacePath) return task
    },
    taskBindings: () => taskRecords().map(({ sessionId, employeeId }) => ({ sessionId, employeeId })),
    employeeTaskSessions: (employeeId: string | null): Promise<EmployeeTaskSession[]> => membership(async () => {
      if (!isId(employeeId)) throw new RoomError("invalid_input")
      if (employees.get(employeeId)?.id !== employeeId) throw new RoomError("unknown_employee")
      const bindings = new Map(taskRecords().filter(row => row.employeeId === employeeId).map(row => [row.roomId, row]))
      const former = new Map(formerRecords().filter(row => row.employeeId === employeeId).map(row => [row.roomId, row]))
      return Promise.all(records().filter(room => room.participantIds.includes(employeeId) || former.has(room.id))
        .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
        .map(async ({ id, title, archived, participantIds }) => {
          const active = participantIds.includes(employeeId)
          const session = active ? await verifiedTask(bindings.get(id)) : former.get(id)
          const { current } = summarizeProgress(readProgress(id)?.steps ?? [])
          return { roomId: id, title, archived, sessionId: session?.sessionId ?? null,
            current: current && { title: current.title, status: current.status }, ...(!active && { former: true as const }) }
        }))
    }),
    taskSessionFor: (roomId: string, employeeId: string) => membership(() =>
      verifiedTask(taskRecords().find(row => row.roomId === roomId && row.employeeId === employeeId))),
    canDispatch,
    canDispatchWake: (roomId: string, target: string) => prepareWake(roomId, target, () => true),
    cancelWake,
    // Keep the synchronous native handoff inside the archive state check.
    dispatchWake: prepareWake<"deferred" | "retry" | "sent" | WakeWarning>,
    pruneTaskSessions: () => membership(async () => {
      for (const binding of taskRecords()) {
        const room = table.get(binding.roomId)
        if (room?.id !== binding.roomId || !room.participantIds.includes(binding.employeeId) ||
          employees.get(binding.employeeId)?.id !== binding.employeeId) await dropTask(binding)
      }
    }),
    setProgress: (sessionId: unknown, roomId: unknown, value: unknown) => run(async () => {
      const room = await ownedRoom(sessionId, roomId)
      assertEditable(room)
      const card = { roomId: room.id, updatedAt: Date.now(), steps: steps(value) }
      await progress.put(room.id, card)
      deps.onChange?.(room.id)
      return { roomId: card.roomId, updatedAt: card.updatedAt }
    }),
    async memberStatus(sessionId: unknown, roomId: unknown, employeeId?: unknown) {
      if (!isId(roomId)) throw new RoomError("invalid_input")
      const owner = await requireCoordinator(sessionId)
      const snapshot = await membership(async () => {
        const room = find(roomId)
        if (room.ownerSessionId !== owner) throw new RoomError("forbidden")
        return memberStatusSnapshot(room, employeeId)
      })
      return projectMemberStatus(snapshot)
    },
    stopMember: (sessionId: unknown, roomId: unknown, employeeId: unknown, reason: unknown) => membership(async () => {
      const trimmed = typeof reason === "string" ? reason.trim() : ""
      if (!isId(roomId) || !isId(employeeId) || !trimmed || [...trimmed].length > maxStopReasonChars) throw new RoomError("invalid_input")
      const room = await ownedRoom(sessionId, roomId)
      const employee = employees.get(employeeId)
      if (!room.participantIds.includes(employeeId) || employee?.id !== employeeId) throw new RoomError("invalid_input")
      const format = await deps.memberStopText?.()
      const { result } = await stopMemberWork(room, employeeId, await revokeWakes(room.id, employeeId))
      if (result === "stopped") {
        deps.messages.append(roomId, { kind: "system", senderKind: "system", mentions: [],
          content: format?.(employee.name, trimmed) ?? `秘书长停止了 ${employee.name}：${trimmed}` })
        deps.onChange?.(roomId)
      }
      return { roomId, employeeId, result }
    }),
    stopRoom: (roomId: unknown): Promise<StopRoomResult> => membership(async () => {
      const room = find(roomId)
      const alreadyNotified = deps.messages.wakes.hasStopped(room.id, "coordinator")
      const revoked = new Set<string>()
      for (const { target } of deps.messages.wakes.forRoom(room.id))
        if (await revokeWakes(room.id, target)) revoked.add(target)
      let stopped = revoked.size > 0
      let active = stopped
      const members: StopRoomResult["members"] = []
      for (const employeeId of room.participantIds) {
        const outcome = await stopMemberWork(room, employeeId, revoked.has(employeeId))
        stopped ||= outcome.stopped
        active ||= outcome.active
        members.push({ employeeId, result: outcome.result })
      }
      const coordinator = active ? deps.stopCoordinator?.(room.ownerSessionId) ?? "unavailable" : "idle"
      stopped ||= coordinator === "stopped"
      const request: RoomWake | undefined = stopped && !alreadyNotified && deps.wake && records().some(other =>
        other.ownerSessionId === room.ownerSessionId && other.id !== room.id && !other.archived)
        ? { room, target: "coordinator", reason: "stopped", author: { senderKind: "system" } } : undefined
      if (stopped) {
        deps.messages.append(room.id, { kind: "system", senderKind: "system", mentions: [],
          content: deps.roomStopText?.() ?? "用户停止了全部工作" }, request ? [request] : [])
        deps.onChange?.(room.id)
      }
      return { stopped, members, coordinator, request }
    }).then(async ({ request, ...result }) => ({ ...result, coordinatorWoken: !!request && await deliver(request) === undefined })),
    // Owner-gated host routes may reuse the projection without a coordinator caller.
    readMemberStatus: (roomId: unknown, employeeId?: unknown, diagnostics = true) =>
      membership(async () => memberStatusSnapshot(find(roomId), employeeId)).then(snapshot => projectMemberStatus(snapshot, diagnostics)),
    bindRoomSession: (roomId: string, employeeId: string, sessionId: string, replaces?: string) => membership(async () => {
      const room = find(roomId)
      assertEditable(room)
      if (!room.participantIds.includes(employeeId)) throw new RoomError("forbidden")
      eligible([employeeId])
      if (!isId(sessionId) || await otherRole(sessionId)) throw new RoomError("invalid_input")
      const records = taskRecords()
      const existing = records.find(item => item.roomId === roomId && item.employeeId === employeeId)
      if (replaces === undefined && existing?.sessionId === sessionId) return
      if (existing?.sessionId !== replaces || records.some(item => item.sessionId === sessionId || bindingKey(item) === sessionId))
        throw new RoomError("forbidden")
      if (existing) {
        // Mark former membership first; an active binding still takes precedence.
        // Publish with one record overwrite, leaving the read cursor at its stable address.
        const key = bindingKey(existing)
        await memberHistory(deps.storage).put(existing.sessionId, true)
        await sessions.put(key, { roomId, employeeId, sessionId, initialSessionId: key })
        stoppedTasks.delete(existing.sessionId)
        deps.messages.taskWakeOrigins.forgetSession(existing.sessionId)
        deps.onTaskRemoved?.(existing.sessionId)
      } else {
        await sessions.put(sessionId, { roomId, employeeId, sessionId })
      }
      deps.onSessionRolesChange?.()
      deps.onChange?.(roomId)
    }),
    postUserMessage: (roomId: unknown, input: MessageInput) =>
      run(async () => post(find(roomId), input, { senderKind: "user" })).then(notify),
    queueUserMessage: (roomId: unknown, input: MessageInput) =>
      run(async () => post(find(roomId), input, { senderKind: "user" })).then(scheduleDelivery),
    sendMessage: (sessionId: unknown, roomId: unknown, input: MessageInput) => membership(async () => {
      const { room, author } = await roomCaller(sessionId, roomId)
      return post(room, input, author)
    }).then(scheduleDelivery),
    readMessages: (roomId: unknown, input: { beforeSeq?: unknown; afterSeq?: unknown; limit?: unknown }) => membership(async () => {
      const room = find(roomId)
      const { beforeSeq, afterSeq } = input
      if (beforeSeq !== undefined && afterSeq !== undefined) throw new RoomError("invalid_input")
      const limit = integer(input.limit, 50, 1, 100)
      return withAuthors(afterSeq === undefined
        ? deps.messages.page(room.id, "before", integer(beforeSeq, Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER), limit)
        : deps.messages.page(room.id, "after", integer(afterSeq, 0, 0, Number.MAX_SAFE_INTEGER), limit))
    }),
    readRoom: (caller: unknown, roomId: unknown, input: { afterSeq?: unknown; limit?: unknown }) => membership(async () => {
      const { room, sessionId, cursorSessionId = sessionId } = await roomCaller(caller, roomId)
      const key = cursorKey(room.id, cursorSessionId)
      const automatic = input.afterSeq === undefined
      const afterSeq = automatic ? cursors.get(key)?.lastReadSeq ?? 0 : integer(input.afterSeq, 0, 0, Number.MAX_SAFE_INTEGER)
      const page = deps.messages.page(room.id, "after", afterSeq, integer(input.limit, 50, 1, 100))
      const { nextAfterSeq } = page
      if (automatic && nextAfterSeq > afterSeq) await cursors.put(key, { roomId: room.id, sessionId: cursorSessionId, lastReadSeq: nextAfterSeq })
      return { ...details(room), ...withAuthors(page) }
    }),
    requireCoordinator,
    workspaces: deps.workspaces,
    create: (sessionId: unknown, input: { title?: unknown; workspacePath?: unknown; participantIds?: unknown }) => membership(async () => {
      const ownerSessionId = await requireCoordinator(sessionId)
      const workspaces = await deps.workspaces()
      const workspace = workspaces.find(item => item.path === input.workspacePath)
      if (!workspace) throw new RoomError("invalid_workspace",
        { field: "workspacePath", value: input.workspacePath, options: workspaces.map(item => item.path) })
      const participantIds = ids(input.participantIds, true)
      eligible(participantIds)
      const now = Date.now()
      const room: Room = { id: randomUUID(), title: title(input.title), workspacePath: workspace.path,
        ownerSessionId, participantIds, archived: false, createdAt: now, updatedAt: now }
      await table.put(room.id, room)
      deps.onChange?.(room.id)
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
      // If post-removal cleanup was interrupted, do not make an orphan binding active again.
      for (const binding of taskRecords()) if (binding.roomId === room.id && newIds.includes(binding.employeeId) &&
        !room.participantIds.includes(binding.employeeId)) await dropTask(binding)
      const next = { ...room, participantIds, updatedAt: Date.now() }
      await table.put(room.id, next)
      deps.onChange?.(room.id)
      return next
    }),
    list: (options: { includeArchived?: boolean; archivedOnly?: boolean } = {}) => run(async () => listRooms(options)),
    async listWithPendingApproval(options: { includeArchived?: boolean } = {}) {
      const { list, bindings } = await membership(async () => {
        const list = listRooms(options)
        if (!list.length || !deps.taskStatus) return { list, bindings: [] }
        const roomIds = new Set(list.map(room => room.id))
        return { list, bindings: taskRecords().filter(row => roomIds.has(row.roomId)).flatMap(row => taskSnapshot(row) ?? []) }
      })
      const approvals = new Set<string>()
      await Promise.all(bindings.map(async ({ roomId, sessionId }) => {
        if (await otherRole(sessionId)) return
        // Approval depends only on the live turn, not on delivery or diagnostic history.
        const status = await deps.taskStatus?.(sessionId, false)
        if (status?.running && status.pendingApproval) approvals.add(roomId)
      }))
      return list.map(room => ({ ...room, hasPendingApproval: approvals.has(room.id) }))
    },
    details: (roomId: unknown): Promise<RoomDetails> => membership(async () => details(find(roomId), true)),
    async detailsWithMemberStatus(roomId: unknown) {
      const { detail, snapshot, coordinatorWakes } = await membership(async () => {
        const room = find(roomId)
        return { detail: details(room, true), snapshot: memberStatusSnapshot(room),
          coordinatorWakes: workWakes(room.id, "coordinator") }
      })
      const status = await projectMemberStatus(snapshot, false)
      const stoppable = status.members.some(member => member.queuedWakes > 0) ||
        (await undelivered(coordinatorWakes)) > 0 ||
        (await Promise.all(status.members.map(({ sessionId, state }) => sessionId && deps.taskHasWork
          ? deps.taskHasWork({ sessionId, workspacePath: detail.room.workspacePath }) : state === "working" || state === "awaiting_approval"))).some(Boolean)
      return { detail, status, stoppable }
    },
    sessionProgress: (sessionId: string): Promise<SessionProgress> => membership(async () => {
      if (await deps.isCoordinator(sessionId)) {
        const own = records().filter(room => room.ownerSessionId === sessionId && !room.archived).map(room => {
          const summary = progressSummary(room)
          const updated = Math.max(room.updatedAt, summary.progress?.updatedAt ?? 0, deps.messages.latestAt(room.id) ?? 0)
          return { summary, updated }
        })
        own.sort((a, b) => b.updated - a.updated || a.summary.id.localeCompare(b.summary.id))
        return { kind: "coordinator", rooms: own.map(item => item.summary) }
      }
      if (await deps.isDirect?.(sessionId)) return { kind: "direct", rooms: [] }
      const task = await verifiedTask(taskRecords().find(row => row.sessionId === sessionId))
      return task ? { kind: "task", rooms: task.archived ? [] : [progressSummary(find(task.roomId))] } : { kind: "unrelated", rooms: [] }
    }),
    rename: (roomId: unknown, value: unknown) => run(async () => {
      const room = find(roomId)
      assertEditable(room)
      const next = { ...room, title: title(value), updatedAt: Date.now() }
      await table.put(room.id, next)
      deps.onChange?.(room.id)
      return next
    }),
    // The directory deletion callback already holds the directory queue.
    removeEmployee: (employeeId: string) => run(async () => {
      const bindings = taskRecords().filter(session => session.employeeId === employeeId)
      const byRoom = new Map(bindings.map(session => [session.roomId, session]))
      const affected = records().filter(room => room.participantIds.includes(employeeId))
      for (const room of affected) {
        const row = { roomId: room.id, employeeId, sessionId: byRoom.get(room.id)?.sessionId ?? null }
        await formerParticipation.put(participationKey(row), row)
      }
      deps.messages.wakes.cancelEmployee(employeeId)
      // Publish membership removal before discarding its binding so a retry can still
      // capture the session if the room write failed. A current membership hides a staged row.
      for (const room of affected) {
        await table.put(room.id, { ...room, participantIds: room.participantIds.filter(id => id !== employeeId), updatedAt: Date.now() })
        deps.onChange?.(room.id)
      }
      for (const binding of bindings) await dropTask(binding)
    }),
  }
}
