import { afterEach, expect, it, vi } from "vitest"
import { createServer } from "node:http"
import { once } from "node:events"
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openRoomMessages } from "../src/host/room-messages.js"
import { createBureau } from "../src/host/bureau.js"
import { memoryBureauStorage } from "../src/host/bureau-storage.js"
import { createDirectory } from "../src/host/directory.js"
import { createRooms } from "../src/host/rooms.js"
import { roomsHandler } from "../src/host/rooms-http.js"

const cleanup: (() => void)[] = []
afterEach(() => { for (const dispose of cleanup.splice(0).reverse()) dispose() })

function fixture(beforeEmployeeDelete?: () => Promise<void>, wake?: Parameters<typeof createRooms>[0]["wake"], onChange?: (id: string) => void,
  taskStatus?: Parameters<typeof createRooms>[0]["taskStatus"], wasWakeHandedOff?: Parameters<typeof createRooms>[0]["wasWakeHandedOff"]) {
  const temp = mkdtempSync(join(tmpdir(), "bureau-rooms-"))
  cleanup.push(() => rmSync(temp, { recursive: true, force: true }))
  let messages: ReturnType<typeof openRoomMessages> | undefined
  const close = () => { messages?.close(); messages = undefined }
  cleanup.push(close)
  const storage = memoryBureauStorage()
  const open = () => {
    const directory = createDirectory({ storage, skills: { list: async () => [] }, mcp: { list: async () => [] },
      async onEmployeeDelete(id) { await rooms.removeEmployee(id); await beforeEmployeeDelete?.() } })
    const rooms = createRooms({ storage, directory, messages: messages ??= openRoomMessages(join(temp, "messages.db")),
      isCoordinator: async id => id === "coordinator-a" || id === "coordinator-b", wake, onChange, taskStatus, wasWakeHandedOff,
      isDirect: async id => id === "direct-a",
      workspaces: async () => [{ path: "/registered", name: "Registered" }],
    })
    return createBureau({ storage: { ready: async () => true } }, {
      storage: async () => storage, directory: async () => directory, rooms: async () => rooms,
    })
  }
  const sql = (statement: string) => {
    const db = new DatabaseSync(join(temp, "messages.db"))
    try { db.exec(statement) } finally { db.close() }
  }
  return { open, close, storage, sql }
}

it("revokes only this participant's queued wake and records one reason without sending a wake", async () => {
  const wake = vi.fn(async () => undefined)
  const bureau = fixture(undefined, wake).open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const employeeId = lin!.id
  const input = { title: "Release", workspacePath: "/registered", participantIds: [employeeId, sam!.id] }
  const room = await rooms.create("coordinator-a", input)
  const other = await rooms.create("coordinator-a", input)
  await rooms.postUserMessage(room.id, { content: "Work on release", mentions: [employeeId, sam!.id, "coordinator"] })
  await rooms.postUserMessage(other.id, { content: "Separate work", mentions: [employeeId] })
  wake.mockClear()

  expect(await bureau.stopMember("coordinator-a", room.id, employeeId, "  Wrong direction  ")).toEqual({ roomId: room.id, employeeId, result: "stopped" })
  expect(await bureau.stopMember("coordinator-a", room.id, employeeId, "Repeated")).toEqual({ roomId: room.id, employeeId, result: "nothing_to_stop" })
  expect((await rooms.memberStatus("coordinator-a", room.id)).members).toMatchObject([{ queuedWakes: 0 }, { queuedWakes: 1 }])
  expect((await rooms.memberStatus("coordinator-a", other.id, employeeId)).members).toMatchObject([{ queuedWakes: 1 }])
  expect((await rooms.readMessages(room.id, { afterSeq: 1 })).messages).toMatchObject([
    { kind: "system", senderKind: "system", content: "秘书长停止了 Lin：Wrong direction", mentions: [] },
  ])
  expect(wake).not.toHaveBeenCalled()
})

it.each(["status", "receipt", "approval list"])("lets unrelated writes proceed while room A awaits %s", async waitFor => {
  let signalEntered!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { signalEntered = resolve })
  const released = new Promise<void>(resolve => { release = resolve })
  let rooms!: Awaited<ReturnType<ReturnType<typeof createBureau>["rooms"]>>
  const block = async () => { signalEntered(); await released }
  const bureau = fixture(undefined, async ({ room, target }) => {
    rooms.wakes.bind(room.id, target, "task-a")
    rooms.wakes.claim(rooms.wakes.next(room.id, target)!.id)
    return undefined
  }, undefined, async () => {
    if (waitFor !== "receipt") await block()
    return { running: false }
  }, async () => {
    if (waitFor === "receipt") await block()
    return false
  }).open()
  rooms = await bureau.rooms()
  const directory = await bureau.directory()
  const { changedEmployees: [lin, sam] } = await directory.setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const a = await rooms.create("coordinator-a", { title: "A", workspacePath: "/registered", participantIds: [lin!.id] })
  const b = await rooms.create("coordinator-b", { title: "B", workspacePath: "/registered", participantIds: [sam!.id] })
  await rooms.bindRoomSession(a.id, lin!.id, "task-a")
  if (waitFor === "receipt") await rooms.postUserMessage(a.id, { content: "Wake A", mentions: [lin!.id] })
  const read = waitFor === "approval list" ? rooms.listWithPendingApproval() : rooms.detailsWithMemberStatus(a.id)
  let saved, changed
  try {
    await entered
    const post = rooms.sendMessage("coordinator-b", b.id, { content: "Post in B" }).then(value => { saved = value })
    const edit = directory.setEmployees([{ id: lin!.id, name: "Lin renamed" }]).then(value => { changed = value })
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(saved).toMatchObject({ seq: 1 })
    expect(changed).toMatchObject({ changedEmployees: [{ name: "Lin renamed" }] })
    await Promise.all([post, edit])
  } finally {
    release()
    const result = await read
    if ("detail" in result) {
      expect(result.detail.participants).toMatchObject([{ name: "Lin" }])
      expect(result.status.members).toMatchObject([{ name: "Lin", sessionId: "task-a", queuedWakes: waitFor === "receipt" ? 1 : 0 }])
    }
  }
})

it("lists an employee's current task sessions and progress, including archived and not-yet-awakened rooms", async () => {
  const wake = vi.fn(), onChange = vi.fn()
  const bureau = fixture(undefined, wake, onChange).open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const launch = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [lin!.id, sam!.id] })
  await rooms.setProgress("coordinator-a", launch.id, [
    { title: "Start", status: "running" }, { title: "Approval", status: "blocked", detail: "Owner only needs a summary here" },
  ])
  await rooms.bindRoomSession(launch.id, lin!.id, "task-a")
  await rooms.bindRoomSession(launch.id, sam!.id, "task-b")
  await rooms.archive(launch.id)
  const review = await rooms.create("coordinator-b", { title: "Review", workspacePath: "/registered", participantIds: [lin!.id] })
  await rooms.create("coordinator-a", { title: "Unrelated", workspacePath: "/registered", participantIds: [sam!.id] })
  onChange.mockClear()
  const sessions = await bureau.employeeTaskSessions(lin!.id)
  expect(sessions).toHaveLength(2)
  expect(sessions).toEqual(expect.arrayContaining([
    { roomId: launch.id, title: "Launch", archived: true, sessionId: "task-a", current: { title: "Approval", status: "blocked" } },
    { roomId: review.id, title: "Review", archived: false, sessionId: null, current: null },
  ]))
  expect(onChange).not.toHaveBeenCalled()
  expect(wake).not.toHaveBeenCalled()
})

it("includes never-awakened former participants in archived rooms without creating sessions or sending wakes", async () => {
  const wake = vi.fn()
  const bureau = fixture(undefined, wake).open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.archive(room.id)
  await rooms.removeEmployee(member!.id)
  await expect(bureau.employeeTaskSessions(member!.id)).resolves.toEqual([
    { roomId: room.id, title: "Launch", archived: true, sessionId: null, current: null, former: true },
  ])
  expect(wake).not.toHaveBeenCalled()
})

it("reports an employee deleted from the directory as unknown in the task sessions query", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await directory.setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task-a")
  await directory.execute({ action: "employee.delete", id: member!.id, confirmed: true })
  await expect(bureau.employeeTaskSessions(member!.id)).rejects.toMatchObject({ code: "unknown_employee" })
})

it("reports a task turn failure with only a safe reason and wakes the owning coordinator", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const bureau = fixture(undefined, wake).open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task-a")
  await bureau.handleTurnEnd("task-a", { turn: 1, reason: { kind: "error", error: {
    code: "RATE_LIMIT", message: "PRIVATE_PROMPT sk-test-credential\n    at privateStack:1",
  } } })
  const { messages } = await rooms.readRoom("coordinator-a", room.id, {})
  expect(messages).toMatchObject([{ kind: "error", senderKind: "system", content: "Lin：模型请求过于频繁。" }])
  await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce())
  expect(wake).toHaveBeenCalledWith(expect.objectContaining({ target: "coordinator", reason: "error", room }))
})

it("coalesces unread failures per member and never replays a seen turn after the owner reads or the store reopens", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const { open, close } = fixture(undefined, wake)
  let bureau = open()
  let rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [lin!.id, sam!.id] })
  await rooms.bindRoomSession(room.id, lin!.id, "task-a")
  await rooms.bindRoomSession(room.id, sam!.id, "task-b")
  const fail = (sessionId: string, turn: number) => bureau.handleTurnEnd(sessionId, { turn, reason: { kind: "error", error: { code: "TIMEOUT" } } })
  await Promise.all([fail("task-a", 1), fail("task-a", 1), fail("task-a", 2), fail("task-b", 1)])
  expect((await rooms.readMessages(room.id, {})).messages.map(message => message.content)).toEqual([
    "Lin：模型请求超时。", "Sam：模型请求超时。",
  ])
  await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(2))
  expect((await rooms.readRoom("coordinator-a", room.id, {})).messages).toHaveLength(2)
  close()
  bureau = open()
  rooms = await bureau.rooms()
  await fail("task-a", 1)
  await fail("task-a", 2)
  await fail("task-a", 3)
  expect((await rooms.readRoom("coordinator-a", room.id, {})).messages).toMatchObject([{ seq: 3, content: "Lin：模型请求超时。" }])
  await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(3))
})

it("ignores stops, other non-failure endings, non-task failures and failures in archived rooms", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const { open, storage } = fixture(undefined, wake)
  const bureau = open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task-a")
  const failure = { kind: "error", error: { code: "UNKNOWN" } }
  await bureau.handleTurnEnd("task-a", { turn: 1, reason: { kind: "aborted", reason: { kind: "user" } } })
  await bureau.handleTurnEnd("task-a", { turn: 2, reason: { kind: "aborted", reason: { kind: "disposed" } } })
  await bureau.handleTurnEnd("task-a", { turn: 3, reason: { kind: "completed" } })
  await bureau.handleTurnEnd("coordinator-a", { turn: 1, reason: failure })
  await bureau.handleTurnEnd("direct-a", { turn: 1, reason: failure })
  await storage.table("rooms", value => value).put(room.id, { ...room, archived: true })
  await bureau.handleTurnEnd("task-a", { turn: 4, reason: failure })
  expect((await rooms.readRoom("coordinator-a", room.id, {})).messages).toEqual([])
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(wake).not.toHaveBeenCalled()
})

it("upgrades v3 message history and retries the same failure when durable wake enqueue rolls back", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const { open, close, sql } = fixture(undefined, wake)
  let bureau = open()
  let rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task-a")
  await rooms.sendMessage("coordinator-a", room.id, { content: "Old history" })
  close()
  sql(`DROP TABLE error_events; DROP TABLE silent_reminders; DROP TABLE task_wake_origins; DROP TABLE task_wake_rounds;
    DROP INDEX task_signals; ALTER TABLE messages DROP COLUMN notice;
    ALTER TABLE wakes DROP COLUMN multiple_silent; ALTER TABLE wakes DROP COLUMN has_stopped; PRAGMA user_version = 3`)
  bureau = open()
  rooms = await bureau.rooms()
  const fail = () => bureau.handleTurnEnd("task-a", { turn: 1, reason: { kind: "error", error: { code: "PRIVATE_DATA" } } })
  sql("CREATE TRIGGER refuse_error_wake BEFORE INSERT ON wakes BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END")
  await expect(fail()).rejects.toThrow("queue unavailable")
  expect((await rooms.readMessages(room.id, {})).messages).toMatchObject([{ seq: 1, content: "Old history" }])
  expect(wake).not.toHaveBeenCalled()
  sql("DROP TRIGGER refuse_error_wake")
  await fail()
  expect((await rooms.readMessages(room.id, { afterSeq: 1 })).messages).toMatchObject([
    { seq: 2, kind: "error", content: "Lin：任务回合异常结束，请在原生会话中查看详情。" },
  ])
  await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce())
})

it("hides archived rooms by default, persists the state across reopen, and restores idempotently", async () => {
  const { open, close } = fixture()
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered" })
  await expect(rooms.archive("missing")).rejects.toMatchObject({ code: "unknown_room" })
  await expect(rooms.restore("missing")).rejects.toMatchObject({ code: "unknown_room" })
  const archived = await rooms.archive(room.id)
  expect(archived.archived).toBe(true)
  expect(await rooms.archive(room.id)).toEqual(archived)
  expect(await rooms.list()).toEqual([])
  expect(await rooms.list({ includeArchived: true })).toMatchObject([archived])
  expect(await rooms.list({ archivedOnly: true })).toMatchObject([archived])
  close()
  const reopened = await open().rooms()
  expect((await reopened.details(room.id)).room).toEqual(archived)
  const restored = await reopened.restore(room.id)
  expect(restored.archived).toBe(false)
  expect(await reopened.restore(room.id)).toEqual(restored)
  expect(await reopened.list()).toMatchObject([restored])
  expect(await reopened.list({ archivedOnly: true })).toEqual([])
})

it("discards scheduled and recovered wakes while archived and preserves historical state and read cursors", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const onChange = vi.fn()
  const { open, close } = fixture(undefined, wake, onChange)
  const bureau = open()
  const rooms = await bureau.rooms()
  const directory = await bureau.directory()
  const { changedEmployees: [member] } = await directory.setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task")
  await rooms.setProgress("coordinator-a", room.id, [{ title: "Ship", status: "done" }])
  await rooms.queueUserMessage(room.id, { content: "History", mentions: [member!.id] })
  await rooms.archive(room.id)
  await new Promise(resolve => setImmediate(resolve))
  expect(wake).not.toHaveBeenCalled()
  const before = await rooms.details(room.id)
  const history = await rooms.readMessages(room.id, {})
  onChange.mockClear()
  for (const operation of [
    () => rooms.postUserMessage(room.id, { content: "No", mentions: [member!.id] }),
    () => rooms.queueUserMessage(room.id, { content: "No" }),
    () => rooms.sendMessage("coordinator-a", room.id, { content: "No" }),
    () => rooms.sendMessage("task", room.id, { content: "No", kind: "report" }),
    () => rooms.addParticipants("coordinator-a", room.id, []),
    () => rooms.setProgress("coordinator-a", room.id, []),
    () => rooms.rename(room.id, "No"),
  ]) await expect(operation()).rejects.toMatchObject({ code: "room_archived" })
  expect(await rooms.readMessages(room.id, {})).toEqual(history)
  expect(onChange).not.toHaveBeenCalled()
  expect((await rooms.readRoom("task", room.id, {})).messages).toHaveLength(1)
  close()
  const reopenedBureau = open()
  const reopened = await reopenedBureau.rooms()
  await reopened.recoverWake(room.id, member!.id)
  expect(wake).not.toHaveBeenCalled()
  await reopened.restore(room.id)
  expect((await reopened.details(room.id)).participants).toEqual(before.participants)
  expect((await reopened.details(room.id)).progress).toEqual(before.progress)
  expect(await reopened.readMessages(room.id, {})).toEqual(history)
  expect((await reopened.readRoom("task", room.id, {})).messages).toEqual([])
  await reopened.archive(room.id)
  await (await reopenedBureau.directory()).execute({ action: "employee.delete", id: member!.id, confirmed: true })
  expect((await reopened.details(room.id)).participants).toEqual([])
})

it("lists current progress without exposing full step details", async () => {
  const rooms = await fixture().open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered" })
  const summary = async () => (await rooms.list()).map(item => item.progressSummary)
  expect(await summary()).toEqual([null])

  const steps = [
    { title: "Ship", status: "done" }, { title: "Follow up", status: "pending" },
    { title: "Review", status: "running" }, { title: "Verify", status: "failed", detail: "Internal detail" },
    { title: "Release", status: "blocked" },
  ]
  const { updatedAt } = await rooms.setProgress("coordinator-a", room.id, steps)
  expect(await summary()).toEqual([{
    current: { title: "Verify", status: "failed" }, counts: { done: 1, pending: 1, running: 1, failed: 1, blocked: 1 },
    total: 5, updatedAt,
  }])
  for (const [card, current] of [
    [steps.slice(0, 3), steps[2]], [steps.slice(0, 2), steps[1]],
    [[steps[0], { title: "Publish", status: "done" }], { title: "Publish", status: "done" }],
    [[steps[4]], steps[4]],
  ] as const) {
    await rooms.setProgress("coordinator-a", room.id, card)
    expect(await summary()).toMatchObject([{ current, total: card.length }])
  }
  await rooms.setProgress("coordinator-a", room.id, [])
  expect(await summary()).toEqual([null])
})

it("uses the participant's first colored department and recomputes after deletion", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  async function department(name: string, color?: string) {
    const { departments } = await directory.execute({ action: "department.create",
      input: { name, color, duty: "", defaultPersona: "", defaultSkills: [], defaultMcp: [], order: 0 } })
    return departments.find(item => item.name === name)!.id
  }
  const plain = await department("Plain")
  const blue = await department("Blue", "#234567")
  const amber = await department("Amber", "#ab8234")
  const { changedEmployees: [lin, sam] } = await directory.setEmployees([
    { name: "Lin", title: "Lead", departmentIds: [plain, blue, amber] }, { name: "Sam", departmentIds: [plain] },
  ])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [lin!.id, sam!.id] })
  const participants = async () => (await rooms.details(room.id)).participants
  expect(await participants()).toEqual([
    { id: lin!.id, name: "Lin", title: "Lead", departments: ["Plain", "Blue", "Amber"], color: "#234567" },
    { id: sam!.id, name: "Sam", title: "", departments: ["Plain"] },
  ])
  expect((await rooms.readRoom("coordinator-a", room.id, {})).participants[0]).not.toHaveProperty("color")
  await directory.execute({ action: "department.delete", id: blue, confirmed: true })
  expect((await participants())[0]).toMatchObject({ departments: ["Plain", "Amber"], color: "#ab8234" })
  await directory.execute({ action: "department.delete", id: amber, confirmed: true })
  expect((await participants())[0]).not.toHaveProperty("color")
})

it("returns only progress for rooms associated with the requested session", async () => {
  const bureau = fixture().open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const input = { workspacePath: "/registered", participantIds: [member!.id] }
  const release = await rooms.create("coordinator-a", { ...input, title: "Release" })
  const support = await rooms.create("coordinator-a", { ...input, title: "Support" })
  const unrelated = await rooms.create("coordinator-b", { ...input, title: "Other" })
  await rooms.bindRoomSession(release.id, member!.id, "release-task")
  await rooms.bindRoomSession(support.id, member!.id, "support-task")
  await rooms.setProgress("coordinator-a", release.id, [{ title: "Prepare", status: "running", detail: "On track" }])
  const card = await rooms.details(release.id)

  const owner = await bureau.sessionProgress("coordinator-a")
  expect(owner.kind).toBe("coordinator")
  expect(owner.rooms).toHaveLength(2)
  expect(owner.rooms).toEqual(expect.arrayContaining([
    { id: release.id, title: "Release", progress: card.progress },
    { id: support.id, title: "Support", progress: null },
  ]))
  expect(owner.rooms.map(room => room.id)).not.toContain(unrelated.id)
  await expect(bureau.sessionProgress("release-task")).resolves.toEqual({ kind: "task",
    rooms: [{ id: release.id, title: "Release", progress: card.progress }] })
  await expect(bureau.sessionProgress("direct-a")).resolves.toEqual({ kind: "direct", rooms: [] })
  await expect(bureau.sessionProgress("unknown")).resolves.toEqual({ kind: "unrelated", rooms: [] })
})

it("orders recent room activity, filters archived rooms, and reads replaced cards", async () => {
  const { open } = fixture()
  const bureau = open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const input = { workspacePath: "/registered", participantIds: [member!.id] }
  const now = vi.spyOn(Date, "now")
  try {
    now.mockReturnValue(1000)
    const first = await rooms.create("coordinator-a", { ...input, title: "First" })
    now.mockReturnValue(2000)
    const second = await rooms.create("coordinator-a", { ...input, title: "Second" })
    await rooms.bindRoomSession(second.id, member!.id, "archived-task")
    expect((await bureau.sessionProgress("coordinator-a")).rooms.map(room => room.id)).toEqual([second.id, first.id])
    now.mockReturnValue(3000)
    await rooms.setProgress("coordinator-a", first.id, [{ title: "Old", status: "pending" }])
    expect((await bureau.sessionProgress("coordinator-a")).rooms.map(room => room.id)).toEqual([first.id, second.id])
    now.mockReturnValue(4000)
    const steps = [{ title: "Shipped", status: "done" }]
    await rooms.setProgress("coordinator-a", first.id, steps)
    await rooms.archive(second.id)
    await expect(bureau.sessionProgress("coordinator-a")).resolves.toEqual({ kind: "coordinator", rooms: [
      { id: first.id, title: "First", progress: { roomId: first.id, updatedAt: 4000, steps } },
    ] })
    await expect(bureau.sessionProgress("archived-task")).resolves.toEqual({ kind: "task", rooms: [] })
  } finally { now.mockRestore() }
})

it("rejects a send when its durable intent cannot be stored and admits a clean retry", async () => {
  const wake = vi.fn().mockResolvedValue(undefined)
  const { open, sql } = fixture(undefined, wake)
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered" })
  sql("CREATE TRIGGER refuse_wake BEFORE INSERT ON wakes BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END")
  const input = { content: "Retry this" }
  await expect(rooms.queueUserMessage(room.id, input)).rejects.toThrow("queue unavailable")
  expect((await rooms.readMessages(room.id, {})).messages).toEqual([])
  expect(wake).not.toHaveBeenCalled()
  sql("DROP TRIGGER refuse_wake")
  expect(await rooms.queueUserMessage(room.id, input)).toMatchObject({ seq: 1 })
  await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce())
})

it("acknowledges a tool send before delivery and keeps it recoverable if the warning write fails", async () => {
  let finish!: (result: "session_unavailable") => void
  const result = new Promise<"session_unavailable">(resolve => { finish = resolve })
  const wake = vi.fn().mockReturnValueOnce(result).mockResolvedValue(undefined)
  const { open, close, sql } = fixture(undefined, wake)
  const bureau = open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [member!.id] })
  sql("CREATE TRIGGER refuse_warning BEFORE INSERT ON wake_warnings BEGIN SELECT RAISE(ABORT, 'warning unavailable'); END")
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    expect(await rooms.sendMessage("coordinator-a", room.id, { content: "Do work", mentions: [member!.id] }))
      .toEqual({ seq: 1, messageId: expect.any(String) })
    await vi.waitFor(() => expect(wake).toHaveBeenCalledOnce())
    finish("session_unavailable")
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    close()
    const reopened = await open().rooms()
    expect((await reopened.readMessages(room.id, {})).messages).toMatchObject([{ content: "Do work" }])
    await reopened.recoverWake(room.id, member!.id)
    expect(wake).toHaveBeenCalledTimes(2)
  } finally { finish("session_unavailable"); log.mockRestore() }
}, 1000)

it("returns a successful HTTP send before delivery finishes and exposes a later delivery failure across reopen", async () => {
  let finish!: (value: "session_unavailable") => void
  const delivery = new Promise<"session_unavailable">(resolve => { finish = resolve })
  const { open, close } = fixture(undefined, () => delivery)
  const bureau = open()
  const rooms = await bureau.rooms()
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered" })
  const server = createServer((req, res) => void roomsHandler(bureau)(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  const url = `http://127.0.0.1:${address.port}/api/bureau/rooms`
  try {
    const post = (body: string) => fetch(url, { method: "POST", signal: AbortSignal.timeout(700),
      headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" }, body })
    expect((await post("{")).status).toBe(400)
    expect((await post(JSON.stringify({ content: "字".repeat(70_000) }))).status).toBe(413)
    const tooLong = await post(JSON.stringify({ action: "send", roomId: room.id, content: "x".repeat(32_001) }))
    expect(tooLong.status).toBe(422)
    expect(await tooLong.json()).toEqual({ code: "message_too_long" })
    const response = await post(JSON.stringify({ action: "send", roomId: room.id, content: "Save first", mentions: ["coordinator"] }))
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ messageId: expect.any(String), seq: 1 })
    expect(await (await fetch(`${url}?id=${room.id}&view=messages`)).json()).toMatchObject({
      messages: [{ content: "Save first", mentions: ["coordinator"] }],
    })
    finish("session_unavailable")
    await vi.waitFor(async () => {
      expect(await (await fetch(`${url}?id=${room.id}`)).json()).toMatchObject({
        wakeWarnings: [{ target: "coordinator", code: "session_unavailable" }],
      })
    })
    close()
    expect(await (await open().rooms()).details(room.id)).toMatchObject({
      wakeWarnings: [{ target: "coordinator", code: "session_unavailable" }],
    })
  } finally { finish("session_unavailable") }
})

it("shows only the participant summary on the owner Web API and marks rooms waiting for approval", async () => {
  let waiting = true
  const status = { running: true, startedAt: 1000, activeTool: { name: "bash", arguments: "secret argument", argumentsTruncated: false, runningMs: 500 },
    lastOutput: { text: "secret output", truncated: false, at: 1400 }, pendingApproval: { toolName: "bash", askedAt: 1500, arguments: "secret approval" } }
  const bureau = fixture(undefined, undefined, undefined, async id => id === "task-a"
    ? { ...status, pendingApproval: waiting ? status.pendingApproval : undefined } : { running: false }).open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const room = await rooms.create("coordinator-a", { title: "Launch", workspacePath: "/registered", participantIds: [lin!.id, sam!.id] })
  const other = await rooms.create("coordinator-b", { title: "Other", workspacePath: "/registered" })
  await rooms.bindRoomSession(room.id, lin!.id, "task-a")

  const url = await webRooms(bureau)
  const read = async (query = "") => {
    const response = await fetch(`${url}${query}`, { signal: AbortSignal.timeout(1000) })
    expect(response.status).toBe(200)
    return response.json()
  }
  expect((await read(`?id=${room.id}`)).memberStatus).toEqual([
    { employeeId: lin!.id, state: "awaiting_approval", sessionId: "task-a", queuedWakes: 0, startedAt: 1000, pendingApprovalToolName: "bash", pendingApprovalAskedAt: 1500, disabled: false },
    { employeeId: sam!.id, state: "not_started", queuedWakes: 0, disabled: false },
  ])
  expect((await read()).map(({ id, hasPendingApproval, memberStatus }: Record<string, unknown>) => [id, hasPendingApproval, memberStatus]))
    .toEqual(expect.arrayContaining([[room.id, true, undefined], [other.id, false, undefined]]))
  waiting = false
  expect((await read(`?id=${room.id}`)).memberStatus[0]).toEqual({ employeeId: lin!.id, state: "working", sessionId: "task-a", queuedWakes: 0, startedAt: 1000, disabled: false })
  expect((await read()).find(({ id }: { id: string }) => id === room.id).hasPendingApproval).toBe(false)
})

async function webRooms(bureau: ReturnType<typeof createBureau>) {
  const server = createServer((req, res) => void roomsHandler(bureau)(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  return `http://127.0.0.1:${address.port}/api/bureau/rooms`
}

async function webMessagePages(bureau: ReturnType<typeof createBureau>, roomId: string) {
  const url = await webRooms(bureau)
  return async (query: string) => {
    const response = await fetch(`${url}?id=${roomId}&view=messages${query}`)
    expect(response.status).toBe(200)
    return response.json()
  }
}

it("continues a Web message page at the returned boundary without skips or repeats", async () => {
  const bureau = fixture().open()
  const rooms = await bureau.rooms()
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered" })
  const page = await webMessagePages(bureau, room.id)
  for (const content of ["One", "Two", "Three", "Four"]) await rooms.postUserMessage(room.id, { content })

  const first = await page("&afterSeq=0&limit=2")
  expect(first).toMatchObject({ messages: [{ seq: 1 }, { seq: 2 }], nextAfterSeq: 2, hasMore: true })
  const last = await page(`&afterSeq=${first.nextAfterSeq}&limit=2`)
  expect(last).toMatchObject({ messages: [{ seq: 3 }, { seq: 4 }], nextAfterSeq: 4, hasMore: false })
  expect(await page(`&afterSeq=${last.nextAfterSeq}&limit=2`)).toEqual({ messages: [], nextAfterSeq: 4, hasMore: false })
  await rooms.postUserMessage(room.id, { content: "Five" })
  expect(await page(`&afterSeq=${last.nextAfterSeq}&limit=2`)).toMatchObject({
    messages: [{ seq: 5 }], nextAfterSeq: 5, hasMore: false,
  })
})

it("opens with the newest Web messages and loads strictly older history in ascending order", async () => {
  const bureau = fixture().open()
  const rooms = await bureau.rooms()
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered" })
  const page = await webMessagePages(bureau, room.id)
  expect(await page("")).toEqual({ messages: [], nextAfterSeq: 0, hasMore: false })
  for (const content of ["One", "Two", "Three", "Four", "Five"]) await rooms.postUserMessage(room.id, { content })

  const newest = await page("&limit=2")
  expect(newest).toMatchObject({ messages: [{ seq: 4 }, { seq: 5 }], nextAfterSeq: 5, hasMore: true })
  const older = await page(`&beforeSeq=${newest.messages[0].seq}&limit=2`)
  expect(older).toMatchObject({ messages: [{ seq: 2 }, { seq: 3 }], nextAfterSeq: 3, hasMore: true })
  const oldest = await page(`&beforeSeq=${older.messages[0].seq}&limit=2`)
  expect(oldest).toMatchObject({ messages: [{ seq: 1 }], nextAfterSeq: 1, hasMore: false })
  expect(await page(`&beforeSeq=${oldest.messages[0].seq}&limit=2`)).toEqual({ messages: [], nextAfterSeq: 0, hasMore: false })
})

it("does not move the coordinator or task session read cursor when the Web view pages messages", async () => {
  const bureau = fixture().open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [member] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [member!.id] })
  await rooms.bindRoomSession(room.id, member!.id, "task-a")
  for (const content of ["One", "Two", "Three", "Four"]) await rooms.postUserMessage(room.id, { content })
  await rooms.readRoom("coordinator-a", room.id, { limit: 1 })
  await rooms.readRoom("task-a", room.id, { limit: 2 })

  const page = await webMessagePages(bureau, room.id)
  await page("&limit=1")
  await page("&beforeSeq=4&limit=1")
  await page("&afterSeq=2")

  expect((await rooms.readRoom("coordinator-a", room.id, {})).messages.map(({ seq }) => seq)).toEqual([2, 3, 4])
  expect((await rooms.readRoom("task-a", room.id, {})).messages.map(({ seq }) => seq)).toEqual([3, 4])
})

it("wakes only the eligible targets after saving, without passing the message body to delivery", async () => {
  const wake = vi.fn<NonNullable<Parameters<typeof createRooms>[0]["wake"]>>().mockResolvedValue(undefined)
  const bureau = fixture(undefined, wake).open()
  const rooms = await bureau.rooms()
  const directory = await bureau.directory()
  const { changedEmployees: [lin, sam] } = await directory.setEmployees([{ name: "Lin" }, { name: "Sam" }])
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id, sam!.id] })
  await rooms.bindRoomSession(room.id, lin!.id, "room-session")
  await directory.setEmployees([{ id: sam!.id, disabled: true }])
  wake.mockImplementation(async () => {
    expect((await rooms.readMessages(room.id, {})).messages.length).toBeGreaterThan(0)
    return undefined
  })
  expect(await rooms.postUserMessage(room.id, { content: "secret", mentions: [lin!.id, lin!.id, sam!.id] }))
    .toMatchObject({ notified: [lin!.id] })
  expect(await rooms.postUserMessage(room.id, { content: "secret" })).toMatchObject({ notified: ["coordinator"] })
  expect(await rooms.sendMessage("room-session", room.id, { kind: "report", content: "secret", mentions: [lin!.id, "coordinator"] }))
    .toMatchObject({ seq: 3 })
  expect(await rooms.sendMessage("coordinator-a", room.id, { content: "secret", mentions: ["coordinator", lin!.id] }))
    .toMatchObject({ seq: 4 })
  await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(4))
  expect(wake.mock.calls.map(([request]) => [request.target, request.reason])).toEqual([
    [lin!.id, "mention"], ["coordinator", "user"], ["coordinator", "report"], [lin!.id, "mention"],
  ])
  expect(JSON.stringify(wake.mock.calls)).not.toContain("secret")
})

it("returns a wake warning without rolling back, and does not deliver for archived rooms", async () => {
  const wake = vi.fn().mockRejectedValue(new Error("offline"))
  const { open, storage } = fixture(undefined, wake)
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered" })
  expect(await rooms.postUserMessage(room.id, { content: "Keep this" })).toMatchObject({ seq: 1, notified: [],
    warnings: [{ code: "wake_failed", target: "coordinator" }] })
  expect((await rooms.readMessages(room.id, {})).messages).toMatchObject([{ content: "Keep this" }])
  await storage.table("rooms", value => value).put(room.id, { ...room, archived: true })
  await expect(rooms.postUserMessage(room.id, { content: "Do not send" })).rejects.toMatchObject({ code: "room_archived" })
  expect(wake).toHaveBeenCalledTimes(1)
})

it("verifies room session identity across reopen and rejects bindings to other conversation roles", async () => {
  const { open } = fixture()
  const bureau = open()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id] })
  await expect(rooms.bindRoomSession(room.id, lin!.id, "coordinator-a")).rejects.toMatchObject({ code: "invalid_input" })
  await rooms.bindRoomSession(room.id, lin!.id, "task-session")
  const reopened = await open().rooms()
  expect(await reopened.taskSession("task-session")).toMatchObject({ roomId: room.id, employeeId: lin!.id, workspacePath: "/registered" })
  expect(await reopened.taskSession("unrelated-session")).toBeUndefined()
  await (await bureau.directory()).setEmployees([{ id: lin!.id, disabled: true }])
  expect(await reopened.canDispatch(room.id, lin!.id)).toBe(false)
  expect(await reopened.taskSession("task-session")).toMatchObject({ employeeId: lin!.id })
  await (await bureau.directory()).execute({ action: "employee.delete", id: lin!.id, confirmed: true })
  expect(await reopened.taskSession("task-session")).toBeUndefined()
})

it("binds a coordinator-created room to a registered workspace and restores it through the room list", async () => {
  const { open } = fixture()
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "  Release  ", workspacePath: "/registered" })
  const restarted = await open().rooms()
  expect(await restarted.list()).toEqual([expect.objectContaining({ id: room.id, title: "Release",
    ownerSessionId: "coordinator-a", workspacePath: "/registered", archived: false, participantIds: [] })])
})

it("lists rooms by latest message and not later title edits", async () => {
  const clock = vi.spyOn(Date, "now")
  try {
    const rooms = await fixture().open().rooms()
    clock.mockReturnValue(100)
    const first = await rooms.create("coordinator-a", { title: "First", workspacePath: "/registered" })
    clock.mockReturnValue(200)
    const second = await rooms.create("coordinator-a", { title: "Second", workspacePath: "/registered" })
    expect((await rooms.list()).map(r => r.id)).toEqual([second.id, first.id])
    clock.mockReturnValue(300)
    await rooms.postUserMessage(first.id, { content: "Latest activity" })
    clock.mockReturnValue(400)
    await rooms.rename(second.id, "Edited")
    expect((await rooms.list()).map(r => r.id)).toEqual([first.id, second.id])
  } finally { clock.mockRestore() }
})

it("rejects unauthorized callers, unregistered workspaces and ineligible participants without changing the room", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  const create = (caller: unknown, workspacePath: string, participantIds: string[] = []) =>
    rooms.create(caller, { title: "Release", workspacePath, participantIds })
  const disabled = (await directory.execute({ action: "employee.create", input: { name: "Off duty", disabled: true } })).employees[0]!
  await expect(create(undefined, "/registered")).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(create("ordinary", "/registered")).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(create("coordinator-a", "/outside")).rejects.toMatchObject({ code: "invalid_workspace" })
  await expect(create("coordinator-a", "/registered", ["missing"])).rejects.toMatchObject({ code: "unknown_employee" })
  await expect(create("coordinator-a", "/registered", [disabled.id])).rejects.toMatchObject({ code: "disabled_employee" })
  expect(await rooms.list()).toEqual([])
  const room = await create("coordinator-a", "/registered")
  await expect(rooms.addParticipants("coordinator-b", room.id, [])).rejects.toMatchObject({ code: "forbidden" })
  await expect(rooms.addParticipants("coordinator-a", room.id, [disabled.id])).rejects.toMatchObject({ code: "disabled_employee" })
  expect((await rooms.details(room.id)).room.participantIds).toEqual([])
})

it("recruits through the shared directory, selects existing members and removes deleted participants", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await directory.setEmployees([
    { name: "Lin", title: "Lead", departmentIds: ["product"] }, { name: "Sam" },
  ])
  await expect(directory.setEmployees([{ name: "Missing skill", skills: ["missing"] }]))
    .rejects.toMatchObject({ code: "unknown_skill" })
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id, lin!.id] })
  await rooms.addParticipants("coordinator-a", room.id, [lin!.id, sam!.id])
  expect((await rooms.details(room.id)).participants).toEqual([
    { id: lin!.id, name: "Lin", title: "Lead", departments: ["Product"] },
    { id: sam!.id, name: "Sam", title: "", departments: [] },
  ])
  await directory.execute({ action: "employee.delete", id: lin!.id, confirmed: true })
  expect((await rooms.details(room.id)).room.participantIds).toEqual([sam!.id])
})

it("paginates in sequence order, remembers tool reads across restart, and does not mark UI or explicit history reads as read", async () => {
  const { open, close } = fixture()
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered" })
  for (const content of ["One", "Two", "Three", "Four"]) await rooms.postUserMessage(room.id, { content })
  const page = await rooms.readMessages(room.id, { limit: 2, beforeSeq: 4 })
  expect(page.messages.map(item => [item.seq, item.content])).toEqual([[2, "Two"], [3, "Three"]])
  expect(page.hasMore).toBe(true)
  const explicit = await rooms.readRoom("coordinator-a", room.id, { afterSeq: 2 })
  expect(explicit.messages.map(item => item.seq)).toEqual([3, 4])
  expect(await rooms.readRoom("coordinator-a", room.id, { limit: 2 })).toMatchObject({
    messages: [{ seq: 1 }, { seq: 2 }], nextAfterSeq: 2, hasMore: true,
  })
  close()
  const restarted = await open().rooms()
  expect(await restarted.readRoom("coordinator-a", room.id, {})).toMatchObject({
    messages: [{ seq: 3 }, { seq: 4 }], nextAfterSeq: 4, hasMore: false,
  })
  const next = await restarted.postUserMessage(room.id, { content: "Five" })
  expect(next.seq).toBe(5)
  expect((await restarted.readRoom("coordinator-a", room.id, {})).messages.map(item => item.seq)).toEqual([5])
})

it("keeps the original author name after employee rename and deletion and removes the room binding", async () => {
  const bureau = fixture().open()
  const rooms = await bureau.rooms()
  const directory = await bureau.directory()
  const { changedEmployees: [lin] } = await directory.setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id] })
  await rooms.bindRoomSession(room.id, lin!.id, "room-session")
  await rooms.sendMessage("room-session", room.id, { content: "First report", kind: "report" })
  await directory.setEmployees([{ id: lin!.id, name: "Changed", title: "Lead" }])
  expect((await rooms.readMessages(room.id, {})).messages[0]).toMatchObject({ senderName: "Lin", senderTitle: "Lead", senderDeleted: false })
  await directory.execute({ action: "employee.delete", id: lin!.id, confirmed: true })
  expect((await rooms.details(room.id)).participants).toEqual([])
  const [deleted] = (await rooms.readMessages(room.id, {})).messages
  expect(deleted).toMatchObject({ senderName: "Lin", senderDeleted: true, content: "First report" })
  expect(deleted).not.toHaveProperty("senderTitle")
  await expect(rooms.readRoom("room-session", room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
})

it("returns a deleted author snapshot even if history is requested as soon as room references are cleaned up", async () => {
  let reached!: () => void
  let finish!: () => void
  const cleanupReached = new Promise<void>(resolve => { reached = resolve })
  const finishDeletion = new Promise<void>(resolve => { finish = resolve })
  const bureau = fixture(async () => { reached(); await finishDeletion }).open()
  const rooms = await bureau.rooms()
  const directory = await bureau.directory()
  const { changedEmployees: [lin] } = await directory.setEmployees([{ name: "Lin" }])
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id] })
  await rooms.bindRoomSession(room.id, lin!.id, "room-session")
  await rooms.sendMessage("room-session", room.id, { content: "Report", kind: "report" })
  const deletion = directory.execute({ action: "employee.delete", id: lin!.id, confirmed: true })
  await cleanupReached
  const page = rooms.readMessages(room.id, {})
  try {
    await new Promise(resolve => setImmediate(resolve))
  } finally { finish() }
  await deletion
  expect((await page).messages[0]).toMatchObject({ senderName: "Lin", senderDeleted: true })
})

it("exposes an empty progress card and persists owner-only whole-card replacement", async () => {
  const { open } = fixture()
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered" })
  expect((await rooms.details(room.id)).progress).toBeNull()
  await expect(rooms.setProgress("coordinator-b", room.id, [])).rejects.toMatchObject({ code: "forbidden" })
  await expect(rooms.setProgress("ordinary", room.id, [])).rejects.toMatchObject({ code: "unknown_caller" })
  await rooms.setProgress("coordinator-a", room.id, [{ title: "Prepare", status: "running", detail: "Reviewing" }])
  await expect(rooms.setProgress("coordinator-a", room.id, [{ title: "Bad", status: "other" }])).rejects.toMatchObject({ code: "invalid_input" })
  expect((await rooms.details(room.id)).progress?.steps[0]?.title).toBe("Prepare")
  await rooms.setProgress("coordinator-a", room.id, [{ title: "Release", status: "blocked" }])
  expect((await (await open().rooms()).readRoom("coordinator-a", room.id, {})).progress?.steps).toEqual([{ title: "Release", status: "blocked" }])
})
