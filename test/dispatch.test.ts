import { afterEach, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { once } from "node:events"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBureau } from "../src/host/bureau.js"
import { memoryBureauStorage, type BureauStorage } from "../src/host/bureau-storage.js"
import { coordinatorBindings, coordinatorLabels, coordinatorPersona, createCoordinatorPersona } from "../src/host/coordinator.js"
import { installCoordinator } from "../src/host/coordinator-host.js"
import { createDirectory } from "../src/host/directory.js"
import { createMemberAttachment, installDirect } from "../src/host/direct-host.js"
import { createDirect } from "../src/host/direct.js"
import { createRoomEvents } from "../src/host/room-events.js"
import { openRoomMessages } from "../src/host/room-messages.js"
import { createRooms } from "../src/host/rooms.js"
import { roomsHandler } from "../src/host/rooms-http.js"
import { installRoomTools } from "../src/host/room-tools.js"
import { installTaskHost } from "../src/host/task-host.js"
import { coordinatorPath } from "../src/shared/coordinator.js"

type Host = Parameters<Parameters<typeof installTaskHost>[0]['inject']>[1] extends (host: infer H) => void ? H : never
type Agent = ReturnType<Host['agents']['list']>[number]
type NativeInput = { id: string; source?: { kind: string; form?: string; senderSessionId?: string } }
type Guard = Parameters<Agent['ctx']['tools']['guard']>[0]
interface Tool { name: string; execute(args: unknown, exec: { agent: Agent }): Promise<string>; output: { render(args: unknown, value: string): unknown } }
const cleanup: (() => void)[] = []
afterEach(() => { for (const undo of cleanup.splice(0).reverse()) undo() })

function nativeAgent(id: string, cwd: string) {
  const tools = new Map<string, Tool>()
  const guards = new Set<Guard>()
  const sections = new Map<string, () => string>()
  const hooks = new Set<Parameters<Agent["ctx"]["on"]>[1]>()
  const events: Awaited<ReturnType<Agent["session"]["readEvents"]>>[number][] = []
  const nextTurn: NativeInput[] = []
  const nextStep: NativeInput[] = []
  const agent: Agent & { status: "idle" | "running" } = { id, status: "idle", session: { header: { id, cwd }, get seq() { return events.length }, async readEvents(from?: number, to?: number) { return events.slice(from, to) } },
    inbox: { nextTurn, nextStep, remove(id: string) {
      for (const queue of [nextStep, nextTurn]) {
        const index = queue.findIndex(message => message.id === id)
        if (index !== -1) { queue.splice(index, 1); return true }
      }
      return false
    } }, cancel: vi.fn<Agent["cancel"]>(),
    followup: vi.fn(message => { events.push({ type: "agent/inbox/spliced", data: { inserted: [message] } }) }), ctx: {
    tools: {
      register(options) { const tool = options as Tool; tools.set(tool.name, tool); return () => { tools.delete(tool.name) } },
      getAll: () => [], restrict: () => () => {},
      guard(check) { guards.add(check); return () => { guards.delete(check) } },
    },
    on: (_event, hook) => { hooks.add(hook); return () => { hooks.delete(hook) } },
    systemPrompt: { section({ name, text }) { sections.set(name, text); return () => { sections.delete(name) } } },
  } }
  return { agent, tools, sections, append(event: (typeof events)[number]) {
    const committed = { ...event, seq: events.length }
    events.push(committed)
    return committed
  }, async prompt() {
    const input = { sections: [...sections].map(([name, text]) => ({ name, text: text() })) }
    const next = [...hooks].reduceRight<() => Promise<typeof input>>((next, hook) => () => hook(input, {}, next), async () => input)
    return (await next()).sections.map(s => s.text).join("\n")
  }, check(name: string) {
    return [...guards].map(guard => guard({ name, arguments: {}, agent })).find(Boolean)?.info.code
  } }
}

async function fixture(events?: ReturnType<typeof createRoomEvents>, language?: () => "zh" | "en" | undefined) {
  const temp = mkdtempSync(join(tmpdir(), "bureau-dispatch-"))
  cleanup.push(() => rmSync(temp, { recursive: true, force: true }))
  let messages = openRoomMessages(join(temp, "messages.db"))
  cleanup.push(() => messages.close())
  const memory = memoryBureauStorage()
  let failBindingWrite = false
  let failBindingDelete = false
  let failRoomWrite = false
  let onDepartmentRead: (() => void) | undefined
  const state: BureauStorage = { ...memory, table(name, decode) {
    const table = memory.table(name, decode)
    return { ...table, entries() {
      if (name === "departments" && onDepartmentRead) {
        const notify = onDepartmentRead
        onDepartmentRead = undefined
        notify()
      }
      return table.entries()
    }, async delete(key) {
      if (name === "room_sessions" && failBindingDelete) {
        failBindingDelete = false
        throw new Error("room session store delete failed")
      }
      return table.delete(key)
    }, async put(key, value) {
      if (name === "rooms" && failRoomWrite) {
        failRoomWrite = false
        throw new Error("room store write failed")
      }
      if (name === "room_sessions" && failBindingWrite) {
        failBindingWrite = false
        throw new Error("room session store write failed")
      }
      return table.put(key, value)
    } }
  } }
  const storage = async () => state
  const bindings = coordinatorBindings(storage)
  await bindings.update(() => [{ kind: "coordinator", sessionId: "owner", workspace: { path: "/one", name: "One" }, preset: "default", createdAt: 1 }])
  const labels = coordinatorLabels(storage)
  await labels.update(() => ({ room: "项目区", report: "回执" }))
  const workspaces = [{ id: "one", path: "/one" }, { id: "two", path: "/two" }]
  const listWorkspaces = vi.fn(async () => workspaces.map(({ id, path }) => ({ name: id, path })))
  const owner = nativeAgent("owner", "/one")
  const direct = nativeAgent("direct", "/one")
  const agents = new Map([["owner", owner], ["direct", direct]])
  const listeners: {
    "agent/created"?: (event: { agent: Agent }) => void | Promise<undefined>
    "agent/disposed"?: (event: { agent: Agent }) => void | Promise<undefined>
    "agent/status"?: (event: { agent: Agent; status: Agent["status"] }) => void
    "agent/inbox/inserted"?: (event: { agent: Agent; message: NativeInput }) => void
    "agent/inbox/claimed"?: (event: { agent: Agent; message: Parameters<Agent["followup"]>[0]; turn: number }) => void
    "subagent/start"?: (event: { runId: string; provider: string; parentSessionId: string; id: string; local: boolean }) => void
    "subagent/end"?: (event: { runId: string; provider: string; parentSessionId: string; id: string; local: boolean; stopReason: string }) => void
    "session/event"?: Parameters<Extract<Host["on"], (event: "session/event", callback: never) => unknown>>[1]
  } = {}
  const member = createMemberAttachment({ effect: acquire => cleanup.push(acquire()), get: () => undefined }, storage)
  const create = vi.fn<Host["sessionController"]["create"]>(async ({ workspaceId, sessionId }) => {
    const item = nativeAgent(sessionId, workspaces.find(workspace => workspace.id === workspaceId)!.path)
    agents.set(sessionId, item)
    await listeners["agent/created"]?.({ agent: item.agent })
    return { sessionId, agentPreset: "default" }
  })
  const resolve = vi.fn<Host["sessionController"]["resolveAgent"]>(async id => {
    const item = agents.get(id)
    return item ? { agent: item.agent } : { error: { code: "session/not-found" } }
  })
  let disposeTask: () => void
  const readNative = vi.fn(async (_id: string): Promise<{ events: Awaited<ReturnType<Agent["session"]["readEvents"]>> }> => ({ events: [] }))
  const jobs = vi.fn((_owner: string): { id: string; owner?: string; label?: string; status: string }[] => [])
  const kill = vi.fn<(_id: string, _owner: string, _reason: string) => "requested" | "already-finished">(() => "requested")
  const jobWaiters = new Map<string, () => void>()
  function waitJob(id: string, _timeout: number, owner: string, signal: AbortSignal) {
    return new Promise<void>(resolve => {
      const key = JSON.stringify([owner, id])
      const done = () => { jobWaiters.delete(key); signal.removeEventListener("abort", done); resolve() }
      jobWaiters.set(key, done)
      signal.addEventListener("abort", done, { once: true })
    })
  }
  const subagents = vi.fn(async (_owner: string): Promise<{ id: string; kind: string; label?: string; activity?: string; mode?: string; parentId?: string }[]> => [])
  const interrupt = vi.fn<(_id: string, _authority: { kind: "user" }) => void>()
  const flush = vi.fn<Host["sessions"]["flush"]>(async () => true)
  const host: Host = {
    get: key => key === "jobs" ? { list: jobs, kill, wait: waitJob } : key === "subagents" ? { listDescendants: subagents, interrupt } : undefined,
    inject: (_deps, apply) => apply(host), effect: acquire => { disposeTask = acquire(); cleanup.push(() => disposeTask()) },
    on: (event, callback) => { Object.assign(listeners, { [event]: callback }) },
    agents: { list: () => [...agents.values()].map(item => item.agent) },
    sessions: { flush },
    sessionController: { create, resolveAgent: resolve }, sessionQuery: { readSession: readNative }, workspaceRegistry: { list: () => workspaces },
  }
  let deletionReached: (() => void) | undefined
  const directs = createDirect({ storage, employee: id => state.table("employees", v => v as { disabled: boolean }).get(id),
    workspaces: () => workspaces.map(item => ({ ...item, title: item.id })),
    create: (workspaceId, sessionId) => create({ workspaceId, sessionId }), resume: async () => {},
  })
  const directory = createDirectory({ storage: state, skills: { list: async () => [{ name: "review", description: "Review a change" }] }, mcp: { list: async () => ["tracker"] },
    async onEmployeeDelete(id) { deletionReached?.(); await directs.removeEmployee(id); await rooms.removeEmployee(id) } })
  const onChange = vi.fn<(roomId: string) => void>(id => events?.publish(id))
  const readReceipt = vi.fn((id: string, sessionId: string) => task.wasWakeHandedOff(id, sessionId))
  const makeRooms = () => createRooms({ storage: state, directory, messages, onChange,
    isCoordinator: async id => (await bindings.read()).some(row => row.sessionId === id),
    isDirect: async id => id === "direct", workspaces: listWorkspaces,
    wake: request => task.wake(request), onTaskRemoved: id => task.release(id), taskStatus: (id, diagnostics) => task.status(id, diagnostics),
    taskHasWork: binding => task.hasWork(binding),
    wasWakeHandedOff: readReceipt, stopTask: binding => task.stop(binding), stopCoordinator: id => task.stopCoordinator(id),
  })
  let rooms = makeRooms()
  let startupGate: Promise<void> | undefined
  const persona = createCoordinatorPersona({ labels, personaSettings: coordinatorPersona(storage) })
  let attachingMember: ((agent: Agent) => Promise<void>) | undefined
  const bureau = createBureau({ storage: { ready: async () => true } }, {
    storage, async attachMember(agent, employeeId, task) {
      if (attachingMember) await attachingMember(agent as Agent)
      return member.attach(agent, employeeId, task)
    }, directory: async () => directory, async rooms() {
      const gate = startupGate
      startupGate = undefined
      if (gate) await gate
      return rooms
    },
    coordinatorPersona: async () => persona,
  })
  const taskOptions = { language, memberStatusChanged: events?.publish }
  let task = installTaskHost(host, bureau, taskOptions)
  const { changedEmployees: [lin] } = await (await bureau.directory()).setEmployees([{ name: "Lin" }])
  const employeeId = lin!.id
  const facade = await bureau.rooms()
  const room = await facade.create("owner", { title: "Release", workspacePath: "/one", participantIds: [employeeId] })
  return { bureau, labels, rooms: facade, room, employeeId, owner, direct, agents, create, resolve, listeners, flush, directs, onChange, readNative, readReceipt, listWorkspaces, jobs, subagents, kill, interrupt,
    settleJob(owner: string, id: string, announce: () => void) {
      const waiter = jobWaiters.get(JSON.stringify([owner, id]))
      if (waiter) waiter(); else announce() // DSH tool-jobs skips delivery if settlement released a live waiter.
    },
    atDeletion(callback: () => void) { deletionReached = callback },
    onNextDepartmentRead(callback: () => void) { onDepartmentRead = callback },
    onAttachMember(callback: (agent: Agent) => Promise<void>) { attachingMember = callback },
    failNextBindingWrite() { failBindingWrite = true },
    failNextBindingDelete() { failBindingDelete = true },
    failNextRoomWrite() { failRoomWrite = true },
    restart(gate?: Promise<void>) {
      disposeTask()
      messages.close()
      messages = openRoomMessages(join(temp, "messages.db"))
      rooms = makeRooms()
      startupGate = gate
      task = installTaskHost(host, bureau, taskOptions)
      return rooms
    },
    idle(agent: ReturnType<typeof nativeAgent>["agent"]) {
      agent.status = "idle"
      listeners["agent/status"]?.({ agent, status: "idle" })
    },
    sendToIdle(agent: ReturnType<typeof nativeAgent>["agent"], message: NativeInput, turn: number, reentrantWake?: NativeInput) {
      // rc.4 emits insertion synchronously, then reserves a waking driver even
      // if an observer removed the message. Reservation emits running before turn/start.
      const inbox = agent.inbox.nextTurn as NativeInput[]
      inbox.push(message)
      listeners["agent/inbox/inserted"]?.({ agent, message })
      if (reentrantWake) {
        // A nested send inserts its own input and reserves the driver first.
        // The outer send then finds the existing driver and cannot reserve a second one.
        inbox.push(reentrantWake)
        listeners["agent/inbox/inserted"]?.({ agent, message: reentrantWake })
      }
      let aborted = false
      vi.mocked(agent.cancel).mockImplementationOnce((_cause, options) => {
        if (!options?.keepInbox) { inbox.length = 0; (agent.inbox.nextStep as NativeInput[]).length = 0 }
        aborted = true
      })
      agent.status = "running"
      listeners["agent/status"]?.({ agent, status: "running" })
      if (!aborted) {
        const append = (type: string, data: object) => listeners["session/event"]?.(agent.session, agents.get(agent.id)!.append({ type, data }))
        append("turn/start", { turn })
        const claimed = (agent.inbox.nextStep as NativeInput[]).splice(0)
        const queued = inbox.shift()
        if (queued) claimed.push(queued)
        if (claimed.length) {
          append("step/start", { turn, step: 1 })
          for (const input of claimed) append("user/message", input)
        }
        append("turn/end", { turn, reason: { kind: "completed" } })
      }
      agent.status = "idle"
      listeners["agent/status"]?.({ agent, status: "idle" })
    },
    startTurn(agent: Agent, turn: number, message?: Parameters<Agent["followup"]>[0]) {
      const append = (event: Parameters<ReturnType<typeof nativeAgent>["append"]>[0]) =>
        listeners["session/event"]?.(agent.session, agents.get(agent.id)!.append(event))
      append({ type: "turn/start", data: { turn } })
      if (message) listeners["agent/inbox/claimed"]?.({ agent, message, turn })
      append({ type: "step/start", data: { turn, step: 1 } })
    },
    turnEnd(agent: Agent, turn?: number, reason: object = { kind: "completed" }) {
      listeners["session/event"]?.(agent.session, { type: "turn/end", data: turn === undefined ? {} : { turn, reason } })
    },
  }
}

it("cancels only the live member and active work, then resumes in the same session and from the same cursor", async () => {
  const { bureau, rooms, room, employeeId, create, resolve, agents, owner, idle, startTurn, listeners, jobs, subagents, kill, interrupt } = await fixture()
  await rooms.postUserMessage(room.id, { content: "First assignment", mentions: [employeeId] })
  const { sessionId } = (await rooms.taskSessionFor(room.id, employeeId))!
  const member = agents.get(sessionId)!
  expect((await rooms.readRoom(sessionId, room.id, {})).messages).toMatchObject([{ content: "First assignment" }])
  member.agent.status = "running"
  const originalWake = vi.mocked(member.agent.followup).mock.calls[0]![0]
  startTurn(member.agent, 1, originalWake)
  vi.mocked(member.agent.cancel).mockImplementation((_cause, options) => {
    if (!options?.keepInbox) (member.agent.inbox.nextTurn as unknown[]).length = 0
    listeners["session/event"]?.(member.agent.session, member.append({ type: "turn/end", time: 100,
      data: { turn: 1, reason: { kind: "aborted", cause: { kind: "user" } } } }))
    idle(member.agent)
  })
  const queuedInput = member.agent.inbox.nextTurn as unknown[]
  queuedInput.push({ id: "native queued" })
  jobs.mockReturnValueOnce([
    { id: "running-one", owner: sessionId, status: "running" }, { id: "running-two", owner: sessionId, status: "running" },
    { id: "finished", owner: sessionId, status: "completed" }, { id: "foreign", owner: "owner", status: "running" },
  ])
  subagents.mockResolvedValueOnce([
    { id: "child", kind: "child", activity: "running", parentId: sessionId },
    { id: "descendant", kind: "child", activity: "running", parentId: "child" },
    { id: "inactive", kind: "child", activity: "idle", parentId: sessionId },
  ])
  listeners["subagent/start"]?.({ runId: "run-external", provider: "external", parentSessionId: "child", id: "external", local: false })
  await rooms.postUserMessage(room.id, { content: "Queued assignment", mentions: [employeeId] })
  resolve.mockClear()
  expect(await bureau.stopMember("owner", room.id, employeeId, "Change direction")).toEqual({ roomId: room.id, employeeId, result: "stopped" })
  expect(resolve).not.toHaveBeenCalled()
  expect(member.agent.cancel).toHaveBeenCalledExactlyOnceWith({ kind: "user" }, { keepInbox: false })
  expect(member.agent.inbox.nextTurn).toEqual([])
  expect(kill.mock.calls.map(([id, from]) => [id, from])).toEqual([["running-one", sessionId], ["running-two", sessionId]])
  expect(interrupt.mock.calls).toEqual([["child", { kind: "user" }], ["descendant", { kind: "user" }], ["external", { kind: "user" }]])
  expect(owner.agent.cancel).not.toHaveBeenCalled()
  expect(owner.agent.followup).not.toHaveBeenCalled()
  expect(member.agent.followup).toHaveBeenCalledTimes(1)
  expect((await rooms.memberStatus("owner", room.id)).members).toMatchObject([{ state: "idle", queuedWakes: 0, lastTurn: { outcome: "stopped" } }])
  expect((await rooms.detailsWithMemberStatus(room.id)).status.members).toMatchObject([{ state: "idle", stopped: true }])

  await rooms.postUserMessage(room.id, { content: "Fresh assignment", mentions: [employeeId] })
  expect(member.agent.followup).toHaveBeenCalledTimes(2)
  expect(create).toHaveBeenCalledTimes(1)
  expect((await rooms.readRoom(sessionId, room.id, {})).messages.map(item => [item.kind, item.content])).toEqual([
    ["text", "Queued assignment"], ["system", "秘书长停止了 Lin：Change direction"], ["text", "Fresh assignment"],
  ])
  expect(owner.agent.followup).not.toHaveBeenCalled()
})

it("stops the room once, keeping the owner's inbox but clearing the member's", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "First assignment", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const member = f.agents.get(sessionId)!.agent
  member.status = f.owner.agent.status = "running"
  ;(member.inbox.nextTurn as unknown[]).push({ id: "member input" })
  ;(f.owner.agent.inbox.nextTurn as unknown[]).push({ id: "owner input" })
  for (const agent of [member, f.owner.agent]) vi.mocked(agent.cancel).mockImplementation((_cause, options) => {
    if (!options?.keepInbox) (agent.inbox.nextTurn as unknown[]).length = 0
    // Native status remains running until the aborted round has unwound.
  })
  await f.rooms.postUserMessage(f.room.id, { content: "Revoke both", mentions: [f.employeeId, "coordinator"] })

  const [first, second] = await Promise.all([f.rooms.stopRoom(f.room.id), f.rooms.stopRoom(f.room.id)])
  expect(first).toEqual({ stopped: true, members: [{ employeeId: f.employeeId, result: "stopped" }],
    coordinator: "stopped", coordinatorWoken: false })
  expect(second.stopped).toBe(false)
  expect(member.cancel).toHaveBeenCalledExactlyOnceWith({ kind: "user" }, { keepInbox: false })
  expect(member.inbox.nextTurn).toEqual([])
  expect(f.owner.agent.cancel).toHaveBeenCalledExactlyOnceWith({ kind: "user" }, { keepInbox: true })
  expect(f.owner.agent.inbox.nextTurn).toEqual([{ id: "owner input" }])
  expect((await f.rooms.readMessages(f.room.id, { afterSeq: 2 })).messages).toMatchObject([
    { kind: "system", senderKind: "system", content: "用户停止了全部工作" },
  ])
  f.idle(member)
  f.idle(f.owner.agent)
  await f.rooms.recoverWake(f.room.id, f.employeeId)
  await f.rooms.recoverWake(f.room.id, "coordinator")
  expect(member.followup).toHaveBeenCalledTimes(1)
  expect(f.owner.agent.followup).not.toHaveBeenCalled()
  f.owner.agent.status = "running"
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: false, coordinator: "idle" })
  expect(f.owner.agent.cancel).toHaveBeenCalledTimes(1)
  expect((await f.rooms.readMessages(f.room.id, { afterSeq: 2 })).messages).toHaveLength(1)
  await f.rooms.postUserMessage(f.room.id, { content: "New work", mentions: [f.employeeId] })
  expect(member.followup).toHaveBeenCalledTimes(2)
  expect(f.create).toHaveBeenCalledTimes(1)
})

it("wakes the same coordinator once to check other rooms after a stop", async () => {
  const f = await fixture(undefined, () => "en")
  const other = await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  f.owner.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Pending work in Release" })
  await f.rooms.postUserMessage(other.id, { content: "Pending work in Support" })

  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: true, coordinator: "stopped", coordinatorWoken: true })
  expect(f.owner.agent.followup).not.toHaveBeenCalled()
  f.idle(f.owner.agent)
  await vi.waitFor(() => expect(f.owner.agent.followup).toHaveBeenCalledTimes(2))
  const wakes = vi.mocked(f.owner.agent.followup).mock.calls.map(([message]) => message.content[0]!.text)
  expect(wakes.find(wake => wake.includes(f.room.id))).toMatch(/User stopped .*项目区.*Release[\s\S]*Do not assign[\s\S]*check the other/i)
  expect(wakes.find(wake => wake.includes(f.room.id))).not.toMatch(/用户停止|bureau_read_room/)
  expect(wakes.find(wake => wake.includes(other.id))).toContain("Support")
})

it("does not revoke or requeue a stop notice, even when stopping new work merged into it", async () => {
  const f = await fixture(undefined, () => "zh")
  await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  f.owner.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Original work" })
  const [first, repeat] = await Promise.all([f.rooms.stopRoom(f.room.id), f.rooms.stopRoom(f.room.id)])
  expect(first).toMatchObject({ stopped: true, coordinatorWoken: true })
  expect(repeat).toMatchObject({ stopped: false, coordinatorWoken: false })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable).toBe(false)

  await f.rooms.postUserMessage(f.room.id, { content: "New owner work" })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable).toBe(true)
  const [newStop, newRepeat] = await Promise.all([f.rooms.stopRoom(f.room.id), f.rooms.stopRoom(f.room.id)])
  expect(newStop).toMatchObject({ stopped: true, coordinatorWoken: false })
  expect(newRepeat).toMatchObject({ stopped: false, coordinatorWoken: false })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable).toBe(false)
  expect(f.owner.agent.cancel).toHaveBeenCalledTimes(1)
  expect((await f.rooms.readMessages(f.room.id, {})).messages.map(message => message.kind)).toEqual(["text", "system", "text", "system"])

  f.idle(f.owner.agent)
  await f.rooms.recoverWake(f.room.id, "coordinator")
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(1)
  const [wake] = vi.mocked(f.owner.agent.followup).mock.calls[0]!
  expect(wake.content[0]!.text).toContain("用户停止了项目区「Release」")
  expect(wake.content[0]!.text).not.toMatch(/The user stopped|bureau_read_room/)
})

it("still delivers new owner work merged with a stop notice unless the user stops it", async () => {
  const f = await fixture(undefined, () => "en")
  await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  f.owner.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Original work" })
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ coordinatorWoken: true })
  await f.rooms.postUserMessage(f.room.id, { content: "New owner work" })
  f.owner.agent.status = "idle"
  const reopened = f.restart()
  await vi.waitFor(() => expect(f.owner.agent.followup).toHaveBeenCalledTimes(1))
  const [wake] = vi.mocked(f.owner.agent.followup).mock.calls[0]!
  expect(wake.content[0]!.text).toMatch(/The user stopped .*Release[^\n]*\n\n[^\n]*bureau_read_room/)
  expect((await reopened.readRoom("owner", f.room.id, {})).messages.at(-1)?.content).toBe("New owner work")

  f.owner.agent.status = "running"
  await reopened.postUserMessage(f.room.id, { content: "Another assignment" })
  expect(await reopened.stopRoom(f.room.id)).toMatchObject({ stopped: true, coordinatorWoken: true })
  f.idle(f.owner.agent)
  await reopened.recoverWake(f.room.id, "coordinator")
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(2)
})

it("does not wake for an archived sibling or a different coordinator's active room", async () => {
  const f = await fixture()
  const archived = await f.rooms.create("owner", { title: "Archived", workspacePath: "/one" })
  await f.rooms.archive(archived.id)
  await coordinatorBindings(f.bureau.storage).update(bindings => [
    ...bindings, { kind: "coordinator", sessionId: "other-owner", workspace: { path: "/one", name: "One" }, preset: "default", createdAt: 2 },
  ])
  await f.rooms.create("other-owner", { title: "Different owner", workspacePath: "/one" })
  f.owner.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Pending" })
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: true, coordinatorWoken: false })
  f.idle(f.owner.agent)
  await f.rooms.recoverWake(f.room.id, "coordinator")
  expect(f.owner.agent.followup).not.toHaveBeenCalled()
})

it("preserves an archived room's protective wake and warning after native delivery fails", async () => {
  const f = await fixture()
  await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  await f.rooms.postUserMessage(f.room.id, { content: "Start member", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  f.jobs.mockReturnValueOnce([{ id: "leftover", owner: sessionId, status: "running" }])
  await f.rooms.archive(f.room.id)
  f.flush.mockRejectedValueOnce(new Error("checkpoint unavailable"))

  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: true, coordinatorWoken: false })
  const warning = [{ target: "coordinator", code: "wake_failed" }]
  expect((await f.rooms.details(f.room.id)).wakeWarnings).toEqual(warning)
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: false, coordinatorWoken: false })
  expect((await f.rooms.details(f.room.id)).wakeWarnings).toEqual(warning)
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(1)

  const reopened = f.restart()
  await vi.waitFor(async () => expect((await reopened.details(f.room.id)).wakeWarnings).toBeUndefined())
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(1)
  const [wake] = vi.mocked(f.owner.agent.followup).mock.calls[0]!
  expect(wake.content[0]!.text).toMatch(/用户停止了项目区「Release」[^\n]*\n\nThe user stopped .*Release/)
  expect(wake.content[0]!.text).toContain(`\n\nroomId: ${f.room.id}`)
  expect((await reopened.details(f.room.id)).room.archived).toBe(true)
  expect((await reopened.readMessages(f.room.id, { afterSeq: 1 })).messages).toMatchObject([{ kind: "system" }])
})

it("only delivers the stop notice when the room is archived with new owner work merged into it", async () => {
  const f = await fixture()
  await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  f.owner.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Original work" })
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ coordinatorWoken: true })
  await f.rooms.postUserMessage(f.room.id, { content: "Not for delivery after archive" })
  await f.rooms.archive(f.room.id)

  f.idle(f.owner.agent)
  await f.rooms.recoverWake(f.room.id, "coordinator")
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(1)
  const [wake] = vi.mocked(f.owner.agent.followup).mock.calls[0]!
  expect(wake.content[0]!.text).toContain("用户停止了项目区「Release」")
  expect(wake.content[0]!.text).not.toContain("bureau_read_room")
  await f.rooms.restore(f.room.id)
  await f.rooms.recoverWake(f.room.id, "coordinator")
  expect(f.owner.agent.followup).toHaveBeenCalledTimes(1)
})

it("recovers the stop notice on the owner's next idle event if an earlier delivery was already resolving", async () => {
  const f = await fixture()
  await f.rooms.create("owner", { title: "Support", workspacePath: "/one" })
  f.owner.agent.status = "running"
  let enter!: () => void
  let fail!: () => void
  const entered = new Promise<void>(resolve => { enter = resolve })
  f.resolve.mockImplementationOnce(async () => {
    enter()
    await new Promise<void>(resolve => { fail = resolve })
    return { error: { code: "gateway/unavailable" } }
  })
  const posting = f.rooms.postUserMessage(f.room.id, { content: "Revoke while opening owner" })
  await entered
  const stopping = f.rooms.stopRoom(f.room.id)
  await vi.waitFor(() => expect(f.owner.agent.cancel).toHaveBeenCalledTimes(1))
  fail()
  await posting
  expect(await stopping).toMatchObject({ stopped: true, coordinatorWoken: true })
  f.idle(f.owner.agent)
  await vi.waitFor(() => expect(f.owner.agent.followup).toHaveBeenCalledTimes(1))
  expect(vi.mocked(f.owner.agent.followup).mock.calls[0]![0].content[0]!.text).toContain("用户停止了项目区「Release」")
  await vi.waitFor(async () => expect((await f.rooms.details(f.room.id)).wakeWarnings).toBeUndefined())
})

it("stops background-only work in an archived task without changing its previous turn outcome", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const agent = f.agents.get(sessionId)!
  f.listeners["session/event"]?.(agent.agent.session, agent.append({ type: "turn/end", time: 100, data: { turn: 1, reason: { kind: "completed" } } }))
  f.jobs.mockReturnValue([{ id: "job", owner: sessionId, status: "running" }])
  f.kill.mockImplementation(() => { f.jobs.mockReturnValue([]); return "requested" })
  await f.rooms.archive(f.room.id)
  expect(f.kill).not.toHaveBeenCalled()
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Close the remaining job")).toMatchObject({ result: "stopped" })
  expect(f.kill).toHaveBeenCalledTimes(1)
  expect(agent.agent.cancel).not.toHaveBeenCalled()
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members).toMatchObject([{ state: "idle", stopped: true }])
  expect((await f.rooms.memberStatus("owner", f.room.id)).members).toMatchObject([{ lastTurn: { outcome: "completed" } }])
  await f.rooms.restore(f.room.id)
  await f.rooms.postUserMessage(f.room.id, { content: "Resume", mentions: [f.employeeId] })
  f.startTurn(agent.agent, 2)
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members[0]?.stopped).toBeUndefined()
})

it("reports stoppable work without opening cold sessions or counting the owner's turn alone", async () => {
  const f = await fixture()
  const stoppable = async () => (await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable
  f.owner.agent.status = "running"
  expect(await stoppable()).toBe(false)
  await f.rooms.postUserMessage(f.room.id, { content: "Pending owner wake" })
  expect(await stoppable()).toBe(true)
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: true, coordinator: "stopped" })
  expect(await stoppable()).toBe(false)

  await f.rooms.postUserMessage(f.room.id, { content: "Delegate", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const task = f.agents.get(sessionId)!.agent
  expect(await stoppable()).toBe(false)
  task.status = "running"
  expect(await stoppable()).toBe(true)
  await f.rooms.postUserMessage(f.room.id, { content: "Pending member wake", mentions: [f.employeeId] })
  task.status = "idle"
  expect(await stoppable()).toBe(true)
  await f.rooms.recoverWake(f.room.id, f.employeeId)
  const inbox = task.inbox.nextTurn as unknown[]
  inbox.push({ id: "native input" })
  expect(await stoppable()).toBe(true)
  inbox.length = 0
  f.jobs.mockReturnValue([{ id: "job", owner: sessionId, status: "running" }])
  expect(await stoppable()).toBe(true)
  f.jobs.mockReturnValue([])
  f.subagents.mockResolvedValue([{ id: "child", kind: "child", activity: "running", parentId: sessionId }])
  expect(await stoppable()).toBe(true)
  await f.rooms.archive(f.room.id)
  expect(await stoppable()).toBe(true)
  f.subagents.mockResolvedValue([])
  expect(await stoppable()).toBe(false)
  expect(f.readNative).not.toHaveBeenCalled()
})

it("can stop an archived room with partial failures without retrying a child that is still settling", async () => {
  const f = await fixture()
  const { changedEmployees: [peer] } = await (await f.bureau.directory()).setEmployees([{ name: "Jules" }])
  await f.rooms.addParticipants("owner", f.room.id, [peer!.id])
  await f.rooms.postUserMessage(f.room.id, { content: "Work", mentions: [f.employeeId, peer!.id] })
  const { sessionId: failed } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const { sessionId: working } = (await f.rooms.taskSessionFor(f.room.id, peer!.id))!
  f.agents.get(failed)!.agent.status = f.owner.agent.status = "running"
  vi.mocked(f.agents.get(failed)!.agent.cancel).mockImplementation(() => { throw new Error("member unavailable") })
  vi.mocked(f.owner.agent.cancel).mockImplementation(() => { throw new Error("owner unavailable") })
  f.subagents.mockImplementation(async id => id === working ? [{ id: "child", kind: "child", activity: "running", parentId: working }] : [])
  await f.rooms.archive(f.room.id)
  expect(f.interrupt).not.toHaveBeenCalled()
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable).toBe(true)
  expect(await f.rooms.stopRoom(f.room.id)).toEqual({ stopped: true, coordinator: "unavailable", coordinatorWoken: false,
    members: [{ employeeId: f.employeeId, result: "unavailable" }, { employeeId: peer!.id, result: "stopped" }] })
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: false })
  expect(f.interrupt).toHaveBeenCalledExactlyOnceWith("child", { kind: "user" })
  expect((await f.rooms.details(f.room.id)).room.archived).toBe(true)
  expect((await f.rooms.readMessages(f.room.id, { afterSeq: 1 })).messages).toMatchObject([{ kind: "system" }])
})

it("leaves parked input untouched when an interrupted child settles after idle, then runs it with a new assignment", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "Assign", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const member = f.agents.get(sessionId)!
  const child = { id: "child", provider: "native", runId: "run", local: true, parentSessionId: sessionId }
  f.subagents.mockResolvedValue([{ id: child.id, kind: "child", activity: "running", parentId: sessionId }])
  f.startTurn(member.agent, 1)
  f.turnEnd(member.agent, 1)
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Stop child")).toMatchObject({ result: "stopped" })
  // The child may leave the visible catalog before delivering its notice; a
  // concurrent status read must not release the stop's settlement guard.
  f.subagents.mockResolvedValue([])
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).stoppable).toBe(false)
  const parked = member.agent.inbox.nextStep as NativeInput[]
  parked.push({ id: "parked-input" })
  f.sendToIdle(member.agent, { id: "late-notice", source: { kind: "subagent-settled", form: "notice", senderSessionId: child.id } }, 2)
  f.listeners["subagent/end"]?.({ ...child, stopReason: "aborted" })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members).toMatchObject([{ state: "idle", stopped: true }])
  expect((await member.agent.session.readEvents()).filter(event => event.type === "turn/start")).toHaveLength(1)
  expect(member.agent.inbox.nextStep).toMatchObject([{ id: "parked-input" }])

  await f.rooms.postUserMessage(f.room.id, { content: "Assign again", mentions: [f.employeeId] })
  const wake = vi.mocked(member.agent.followup).mock.calls.at(-1)![0]
  f.sendToIdle(member.agent, wake, 2)
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members[0]?.stopped).toBeUndefined()
  expect((await member.agent.session.readEvents()).filter(event => event.type === "step/start")).toHaveLength(2)
  expect((await member.agent.session.readEvents()).filter(event => event.type === "user/message").map(event => event.data))
    .toMatchObject([{ id: "parked-input" }, { id: wake.id }])
})

it("does not cancel a genuine native wake sent reentrantly during a stopped child's notice", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "Assign", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const member = f.agents.get(sessionId)!
  const child = { id: "child", provider: "native", runId: "run", local: true, parentSessionId: sessionId }
  f.subagents.mockResolvedValue([{ id: child.id, kind: "child", activity: "running", parentId: sessionId }])
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Stop child")).toMatchObject({ result: "stopped" })
  f.sendToIdle(member.agent, { id: "late-notice", source: { kind: "subagent-settled", form: "notice", senderSessionId: child.id } }, 1,
    { id: "genuine-new-wake", source: { kind: "user" } })
  f.listeners["subagent/end"]?.({ ...child, stopReason: "aborted" })
  expect((await member.agent.session.readEvents()).filter(event => event.type === "user/message").map(event => event.data))
    .toMatchObject([{ id: "genuine-new-wake" }])
})

it("does not wake for an owned job killed by Stop even when it settles before the interrupted child", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "Assign", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const member = f.agents.get(sessionId)!
  const child = { id: "child", provider: "native", runId: "run", local: true, parentSessionId: sessionId }
  f.jobs.mockReturnValue([{ id: "stopped-job", owner: sessionId, status: "running" }])
  f.subagents.mockResolvedValue([{ id: child.id, kind: "child", activity: "running", parentId: sessionId }])
  expect(await f.rooms.stopRoom(f.room.id)).toMatchObject({ stopped: true })
  const announce = vi.fn(() => (member.agent.inbox.nextStep as NativeInput[]).push({ id: "stale-job-notice", source: { kind: "tool-jobs", form: "notice" } }))
  f.settleJob(sessionId, "stopped-job", announce)
  expect(announce).not.toHaveBeenCalled()
  f.sendToIdle(member.agent, { id: "late-child-notice", source: { kind: "subagent-settled", form: "notice", senderSessionId: child.id } }, 1)
  f.listeners["subagent/end"]?.({ ...child, stopReason: "aborted" })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members).toMatchObject([{ state: "idle", stopped: true }])

  f.settleJob(sessionId, "unrelated-job", () => f.sendToIdle(member.agent, { id: "valid-job-notice", source: { kind: "tool-jobs", form: "notice" } }, 1))
  expect((await member.agent.session.readEvents()).filter(event => event.type === "step/start")).toHaveLength(1)
})

it("does not load a cold task to stop it, but still revokes its pending wake", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "First wake", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  const member = f.agents.get(sessionId)!
  member.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Queued", mentions: [f.employeeId] })
  f.listeners["agent/disposed"]?.({ agent: member.agent })
  f.agents.delete(sessionId)
  f.resolve.mockClear()
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Discard queued work")).toMatchObject({ result: "stopped" })
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "No more work")).toMatchObject({ result: "nothing_to_stop" })
  expect((await f.rooms.detailsWithMemberStatus(f.room.id)).status.members).toMatchObject([{ state: "idle", stopped: true, queuedWakes: 0 }])
  expect(f.resolve).not.toHaveBeenCalled()
  expect(f.readNative).not.toHaveBeenCalled()
  expect(member.agent.cancel).not.toHaveBeenCalled()
  expect(f.jobs).not.toHaveBeenCalled()
  expect(f.subagents).not.toHaveBeenCalled()
})

it("does not send a late failure notice for a wake revoked during native resolution", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "First wake", mentions: [f.employeeId] })
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>(resolve => { enter = resolve })
  const released = new Promise<void>(resolve => { release = resolve })
  f.resolve.mockImplementationOnce(async () => {
    enter()
    await released
    return { error: { code: "gateway/unavailable" } }
  })
  const posting = f.rooms.postUserMessage(f.room.id, { content: "Do not deliver", mentions: [f.employeeId] })
  await entered
  try { expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Revoke assignment")).toMatchObject({ result: "stopped" }) }
  finally { release(); await posting }
  expect((await f.rooms.readMessages(f.room.id, { afterSeq: 2 })).messages).toMatchObject([
    { kind: "system", content: "秘书长停止了 Lin：Revoke assignment" },
  ])
  expect(f.owner.agent.followup).not.toHaveBeenCalled()
})

it("returns unavailable without a notice when a job fails to stop, while trying the others", async () => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "First wake", mentions: [f.employeeId] })
  const { sessionId } = (await f.rooms.taskSessionFor(f.room.id, f.employeeId))!
  f.jobs.mockReturnValue(["a", "b"].map(id => ({ id, owner: sessionId, status: "running" })))
  f.kill.mockImplementationOnce(() => { throw new Error("kill failed") })
  f.subagents.mockResolvedValue([{ id: "child", kind: "child", activity: "running" }])
  expect(await f.bureau.stopMember("owner", f.room.id, f.employeeId, "Stop member")).toMatchObject({ result: "unavailable" })
  expect(f.kill.mock.calls.map(([id]) => id)).toEqual(["a", "b"])
  expect(f.interrupt).toHaveBeenCalledWith("child", { kind: "user" })
  expect((await f.rooms.readMessages(f.room.id, { afterSeq: 1 })).messages).toEqual([])
  expect(f.owner.agent.followup).not.toHaveBeenCalled()
})

it("exposes the stop tool only to coordinators and validates the owning room and reason", async () => {
  const f = await fixture()
  cleanup.push(installRoomTools(f.owner.agent, f.bureau))
  expect(f.direct.tools.has("bureau_stop_member")).toBe(false)
  const input = { roomId: f.room.id, employeeId: f.employeeId, reason: "Correction" }
  const execute = async (args: object, agent = f.owner.agent) =>
    JSON.parse(await f.owner.tools.get("bureau_stop_member")!.execute(args, { agent }))
  expect(await execute(input, f.direct.agent)).toMatchObject({ code: "unknown_caller" })
  expect(await execute({ ...input, roomId: "missing" })).toMatchObject({ code: "unknown_room" })
  expect(await execute({ ...input, employeeId: "missing" })).toMatchObject({ code: "invalid_input" })
  for (const reason of [undefined, " \n\t", "a".repeat(501)]) expect(await execute({ ...input, reason })).toMatchObject({ code: "invalid_input" })
  await coordinatorBindings(f.bureau.storage).update(old => [...old, { kind: "coordinator", sessionId: "other-owner",
    workspace: { path: "/one", name: "One" }, preset: "default", createdAt: 1 }])
  const other = await f.rooms.create("other-owner", { title: "Other", workspacePath: "/one", participantIds: [f.employeeId] })
  expect(await execute({ ...input, roomId: other.id })).toMatchObject({ code: "forbidden" })
  expect(await execute({ ...input, reason: "🌙".repeat(500) })).toEqual({ roomId: f.room.id, employeeId: f.employeeId, result: "nothing_to_stop" })
  expect((await f.rooms.readMessages(f.room.id, {})).messages).toEqual([])
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const task = f.agents.get(f.create.mock.calls[0]![0].sessionId)!
  expect(task.tools.has("bureau_stop_member")).toBe(false)
})

it("completes member deletion while native direct creation awaits the task lifecycle listener", async () => {
  const { bureau, directs, employeeId, create, listeners, atDeletion } = await fixture()
  let start!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { start = resolve })
  const deleting = new Promise<void>(resolve => { release = resolve })
  atDeletion(release)
  create.mockImplementationOnce(async ({ sessionId }) => {
    start()
    await deleting
    await listeners["agent/created"]?.({ agent: nativeAgent(sessionId, "/one").agent })
    return { sessionId, agentPreset: "default" }
  })
  const opening = directs.open(employeeId, "one")
  await entered
  const directory = await bureau.directory()
  const deletion = directory.execute({ action: "employee.delete", id: employeeId, confirmed: true })
  const [{ sessionId }] = await Promise.all([opening, deletion])
  expect(sessionId).toBeTruthy()
  expect(await directs.binding(sessionId!)).toBeUndefined()
  expect(await directs.wasMember(sessionId!)).toBe(true)
  await expect(directs.open(employeeId)).rejects.toMatchObject({ code: "unknown_employee" })
}, 1000)

it("creates one native task session per room and employee, including simultaneous first mentions", async () => {
  const { rooms, room, employeeId, agents, create, owner, direct } = await fixture()
  const other = await rooms.create("owner", { title: "Other", workspacePath: "/two", participantIds: [employeeId] })
  expect(create).not.toHaveBeenCalled()
  const ping = (id: string) => rooms.postUserMessage(id, { content: "PRIVATE MESSAGE", mentions: [employeeId] })
  expect(await Promise.all([ping(room.id), ping(room.id)])).toMatchObject([{ notified: [employeeId] }, { notified: [employeeId] }])
  expect((await ping(other.id)).notified).toEqual([employeeId])
  expect(create.mock.calls.map(([input]) => input.workspaceId)).toEqual(["one", "two"])
  const [task, another] = create.mock.calls.map(([{ sessionId }]) => agents.get(sessionId)!)
  expect(task!.agent.id).not.toBe(another!.agent.id)
  expect(task!.agent.followup).toHaveBeenCalledTimes(1)
  expect(task!.agent.followup).toHaveBeenCalledWith(expect.objectContaining({ content: [
    { type: "text", text: expect.stringContaining("项目区「Release」点名了你") },
  ] }))
  expect(JSON.stringify(vi.mocked(task!.agent.followup).mock.calls)).not.toContain("PRIVATE MESSAGE")
  expect(owner.agent.followup).not.toHaveBeenCalled()
  expect(direct.agent.followup).not.toHaveBeenCalled()
  await expect(rooms.readRoom(direct.agent.id, room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(rooms.readRoom(task!.agent.id, other.id, {})).rejects.toMatchObject({ code: "not_participant" })
})

it("writes a system message and wakes only the owning coordinator after an exact Bureau wake ends silently", async () => {
  const { rooms, room, employeeId, owner, direct, agents, create, startTurn, turnEnd } = await fixture(undefined, () => "zh")
  await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  startTurn(task, 1, vi.mocked(task.followup).mock.calls[0]![0])
  expect(owner.agent.followup).not.toHaveBeenCalled()
  turnEnd(task, 1)

  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  expect((await rooms.readMessages(room.id, {})).messages).toMatchObject([
    { senderKind: "user" }, { senderKind: "system", kind: "system", content: expect.stringContaining("Lin"), mentions: [] },
  ])
  expect(owner.agent.followup).toHaveBeenCalledWith(expect.objectContaining({ content: [
    { type: "text", text: expect.stringContaining(`项目区「Release」本轮结束但没有回执。请用 bureau_read_room 读取项目区（roomId: ${room.id}）。`) },
  ] }))
  expect(vi.mocked(owner.agent.followup).mock.lastCall![0].content[0]!.text).not.toContain("finished the turn")
  expect(direct.agent.followup).not.toHaveBeenCalled()
  expect(task.followup).toHaveBeenCalledOnce()
})

it("uses both languages for background silent notices when the browser locale is automatic", async () => {
  const { rooms, room, employeeId, owner, agents, create, labels, startTurn, turnEnd } = await fixture()
  await labels.update(() => ({ room: "Workgroup", report: "Check-in" }))
  await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  startTurn(task, 1, vi.mocked(task.followup).mock.lastCall![0])
  turnEnd(task, 1)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  const notice = (await rooms.readMessages(room.id, {})).messages.at(-1)
  expect(notice).toMatchObject({ notice: "silent", senderName: "Lin" })
  expect(notice?.content).toContain("Lin本轮结束但没有Check-in")
  expect(notice?.content).toContain("Lin finished the turn without a Check-in")
  const wake = vi.mocked(owner.agent.followup).mock.lastCall![0].content[0]!.text
  expect(wake).toContain("Lin在Workgroup「Release」本轮结束但没有Check-in")
  expect(wake).toContain("Lin finished the turn in Workgroup “Release” without a Check-in")
  expect(wake).toContain(room.id)
  expect(wake.match(/bureau_read_room/g)).toHaveLength(1)
})

it("localizes a silent notification and snapshots the member name and custom room and report labels", async () => {
  const { bureau, rooms, room, employeeId, owner, agents, create, labels, startTurn, turnEnd } = await fixture(undefined, () => "en")
  await labels.update(() => ({ room: "Workgroup", report: "Check-in" }))
  await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  startTurn(task, 1, vi.mocked(task.followup).mock.calls[0]![0])
  const directory = await bureau.directory()
  await directory.setEmployees([{ id: employeeId, name: "Lin at turn end" }])
  turnEnd(task, 1)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  await directory.setEmployees([{ id: employeeId, name: "New name" }])
  expect((await rooms.readMessages(room.id, {})).messages.at(-1)).toMatchObject({
    senderKind: "system", kind: "system", notice: "silent", senderName: "Lin at turn end", content: "Lin at turn end finished the turn without a Check-in.",
  })
  expect(owner.agent.followup).toHaveBeenCalledWith(expect.objectContaining({ content: [{
    type: "text", text: `Lin at turn end finished the turn in Workgroup “Release” without a Check-in. Use bureau_read_room to read the Workgroup (roomId: ${room.id}).`,
  }] }))
})

it.each(["silent then ordinary", "ordinary then silent", "two silent members"])(
  "preserves silent provenance in one restarted owner wake: %s", async scenario => {
    const f = await fixture(undefined, () => "en")
    const { bureau, room, owner, agents, employeeId, startTurn, turnEnd } = f
    let rooms = f.rooms
    owner.agent.status = "running"
    const silence = async (memberId: string, count: number) => {
      await rooms.postUserMessage(room.id, { content: "Check in", mentions: [memberId] })
      const { sessionId } = (await rooms.taskSessionFor(room.id, memberId))!
      const task = agents.get(sessionId)!.agent
      startTurn(task, 1, vi.mocked(task.followup).mock.lastCall![0])
      turnEnd(task, 1)
      await vi.waitFor(async () => expect((await rooms.readMessages(room.id, {})).messages.filter(row => row.notice === "silent")).toHaveLength(count))
    }
    const ordinary = () => rooms.postUserMessage(room.id, { content: "Other room news" })
    if (scenario === "ordinary then silent") await ordinary()
    await silence(employeeId, 1)
    if (scenario === "silent then ordinary") await ordinary()
    if (scenario === "two silent members") {
      const { changedEmployees: [sam] } = await (await bureau.directory()).setEmployees([{ name: "Sam" }])
      await rooms.addParticipants("owner", room.id, [sam!.id])
      await silence(sam!.id, 2)
    }
    expect(owner.agent.followup).not.toHaveBeenCalled()
    rooms = f.restart()
    f.idle(owner.agent)
    await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
    const text = vi.mocked(owner.agent.followup).mock.lastCall![0].content[0]!.text
    expect(text).toContain("bureau_read_room")
    if (scenario === "two silent members") {
      expect(text).toMatch(/Multiple .*without/)
      expect(text).not.toMatch(/\b(?:Lin|Sam)\b/)
    } else expect(text).toContain("Lin finished the turn")
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(owner.agent.followup).toHaveBeenCalledOnce()
  })

it("deduplicates across Host and message store restart, and plain speech resets only that room/member pair", async () => {
  const f = await fixture()
  const { room, employeeId, owner, agents, create, startTurn, turnEnd } = f
  let rooms = f.rooms
  const ping = async (roomId = room.id) => {
    await rooms.postUserMessage(roomId, { content: "Check in", mentions: [employeeId] })
    const bound = await rooms.taskSessionFor(roomId, employeeId)
    return agents.get(bound!.sessionId)!.agent
  }
  const silent = async (task: Agent, turn: number) => {
    startTurn(task, turn, vi.mocked(task.followup).mock.lastCall![0])
    turnEnd(task, turn)
    await new Promise<void>(resolve => setImmediate(resolve))
    return (await rooms.readMessages(room.id, {})).messages.filter(message => message.kind === "system")
  }
  expect(await silent(await ping(), 1)).toHaveLength(1)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  rooms = f.restart()
  expect(await silent(await ping(), 2)).toHaveLength(1)
  const other = await rooms.create("owner", { title: "Elsewhere", workspacePath: "/two", participantIds: [employeeId] })
  const otherTask = await ping(other.id)
  await rooms.sendMessage(otherTask.id, other.id, { content: "Progress elsewhere" })
  expect(await silent(await ping(), 3)).toHaveLength(1)
  await silent(otherTask, 1)
  expect((await rooms.readMessages(other.id, {})).messages.filter(message => message.kind === "system")).toHaveLength(1)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(2))
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  const sameTask = await ping()
  startTurn(sameTask, 4, vi.mocked(sameTask.followup).mock.lastCall![0])
  await rooms.sendMessage(task.id, room.id, { content: "Local plain comment" })
  turnEnd(sameTask, 4)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(3))
  expect((await rooms.readMessages(room.id, {})).messages.filter(message => message.kind === "system")).toHaveLength(2)
})

it("recognizes a Bureau-owned native inbox item first claimed after Host restart", async () => {
  const f = await fixture()
  const { room, employeeId, owner, agents, create, listeners, startTurn, turnEnd } = f
  await f.rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  const sent = vi.mocked(task.followup).mock.lastCall![0]
  const rooms = f.restart()
  await listeners["agent/created"]?.({ agent: task })
  startTurn(task, 1, sent)
  turnEnd(task, 1)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  expect((await rooms.readMessages(room.id, {})).messages.at(-1)?.notice).toBe("silent")
})

it.each(["silent", "report", "mention"])("keeps exact turn attribution across live Host reattachment: %s", async activity => {
  const f = await fixture()
  const { room, employeeId, owner, agents, create, listeners, startTurn, turnEnd } = f
  await f.rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  task.status = "running"
  startTurn(task, 1, vi.mocked(task.followup).mock.lastCall![0])
  if (activity !== "silent") {
    await f.rooms.sendMessage(task.id, room.id, activity === "report" ? { kind: "report", content: "Result" } :
      { content: "Review please", mentions: ["coordinator"] })
    await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
    vi.mocked(owner.agent.followup).mockClear()
  }
  const rooms = f.restart()
  await listeners["agent/created"]?.({ agent: task })
  turnEnd(task, 1)
  if (activity === "silent") await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
  else await new Promise<void>(resolve => setImmediate(resolve))
  const reminders = (await rooms.readMessages(room.id, {})).messages.filter(message => message.notice === "silent")
  expect(reminders).toHaveLength(activity === "silent" ? 1 : 0)
  expect(owner.agent.followup).toHaveBeenCalledTimes(reminders.length)
})

it.each(["silent", "completed before attach", "report", "mention", "native", "late claim"])(
  "attributes only an exact first-step wake while reattachment is gated: %s", async activity => {
    const f = await fixture()
    const { room, employeeId, owner, agents, create, listeners, startTurn, turnEnd } = f
    await f.rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
    const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
    const sent = vi.mocked(task.followup).mock.lastCall![0]
    const native = { ...sent, id: "native-message", source: { kind: "user" as const, rpcId: "native-request" } }
    let start!: () => void, release!: () => void
    const entered = new Promise<void>(resolve => { start = resolve })
    const gate = new Promise<void>(resolve => { release = resolve })
    f.onAttachMember(async agent => { if (agent === task) { start(); await gate } })
    const rooms = f.restart()
    const attached = listeners["agent/created"]?.({ agent: task })
    try {
      await entered
      task.status = "running"
      startTurn(task, 1, ["native", "late claim"].includes(activity) ? native : sent)
      if (activity === "late claim") listeners["agent/inbox/claimed"]?.({ agent: task, message: sent, turn: 1 })
      if (activity === "report" || activity === "mention") await rooms.sendMessage(task.id, room.id, activity === "report" ?
        { kind: "report", content: "Result during attach" } : { content: "Review while attaching", mentions: ["coordinator"] })
      if (activity === "completed before attach") turnEnd(task, 1)
    } finally { release(); await attached }
    if (activity !== "completed before attach") turnEnd(task, 1)
    const expected = activity === "silent" || activity === "completed before attach" ? 1 : 0
    if (expected || ["report", "mention"].includes(activity)) await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
    else await new Promise<void>(resolve => setImmediate(resolve))
    expect((await rooms.readMessages(room.id, {})).messages.filter(message => message.notice === "silent")).toHaveLength(expected)
  })

it.each(["error", "aborted", "native", "same text", "late claim", "report", "mention", "archived", "disabled", "removed"])(
  "does not send a silent reminder for %s", async scenario => {
    const { bureau, rooms, room, employeeId, owner, agents, create, listeners, startTurn, turnEnd } = await fixture()
    await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
    const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
    task.status = "running"
    const sent = vi.mocked(task.followup).mock.lastCall![0]
    const native = { ...sent, id: "native-message" }
    if (scenario === "native") Object.assign(native.source = { kind: "user" }, { rpcId: "native-request" })
    startTurn(task, 1, ["native", "same text", "late claim"].includes(scenario) ? native : sent)
    if (scenario === "late claim") listeners["agent/inbox/claimed"]?.({ agent: task, message: sent, turn: 1 })
    if (scenario === "report") await rooms.sendMessage(task.id, room.id, { kind: "report", content: "Result" })
    if (scenario === "mention") await rooms.sendMessage(task.id, room.id, { content: "Please review", mentions: ["coordinator"] })
    if (scenario === "archived") await rooms.archive(room.id)
    if (scenario === "disabled") await (await bureau.directory()).setEmployees([{ id: employeeId, disabled: true }])
    if (scenario === "removed") await rooms.removeEmployee(employeeId)
    turnEnd(task, 1, scenario === "error" ? { kind: "error", error: { code: "RATE_LIMIT" } } :
      scenario === "aborted" ? { kind: "aborted" } : { kind: "completed" })
    const count = ["report", "mention", "error"].includes(scenario) ? 1 : 0
    if (count) await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledOnce())
    else await new Promise<void>(resolve => setImmediate(resolve))
    const { messages } = await rooms.readMessages(room.id, {})
    expect(messages.some(message => message.kind === "system")).toBe(false)
    expect(messages.some(message => message.kind === "error")).toBe(scenario === "error")
    expect(owner.agent.followup).toHaveBeenCalledTimes(count)
  })

it("does not carry a report or a wake identity between consecutive turns of one running agent", async () => {
  const { rooms, room, employeeId, owner, direct, agents, create, startTurn, turnEnd, idle } = await fixture()
  await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!.agent
  const sent = vi.mocked(task.followup).mock.lastCall![0]
  task.status = "running"
  startTurn(task, 1, { ...sent, id: "native-before" })
  await rooms.sendMessage(task.id, room.id, { kind: "report", content: "Earlier result" })
  turnEnd(task, 1)
  startTurn(task, 2, sent)
  turnEnd(task, 2)
  startTurn(task, 3, { ...sent, id: "native-after" })
  turnEnd(task, 3)
  for (const other of [direct.agent, owner.agent]) {
    startTurn(other, 1, sent)
    turnEnd(other, 1)
  }
  await vi.waitFor(async () => expect((await rooms.readMessages(room.id, {})).messages.map(message => message.kind)).toEqual(["text", "report", "system"]))
  idle(task)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalled())
  expect(direct.agent.followup).not.toHaveBeenCalled()
})

it("prefers current participation after re-adding a member and never wakes the former task session", async () => {
  const { bureau, rooms, room, employeeId, agents, create } = await fixture()
  const ping = () => rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  expect((await ping()).notified).toEqual([employeeId])
  const oldId = create.mock.calls[0]![0].sessionId
  const old = agents.get(oldId)!
  expect(old.agent.followup).toHaveBeenCalledOnce()

  await rooms.removeEmployee(employeeId)
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toMatchObject([{ former: true, sessionId: oldId }])
  await expect(ping()).rejects.toMatchObject({ code: "invalid_input" })
  await rooms.addParticipants("owner", room.id, [employeeId])
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toEqual([
    { roomId: room.id, title: "Release", archived: false, sessionId: null, current: null },
  ])
  expect(create).toHaveBeenCalledOnce()

  expect((await ping()).notified).toEqual([employeeId])
  const newId = create.mock.calls[1]![0].sessionId
  expect(newId).not.toBe(oldId)
  expect(old.agent.followup).toHaveBeenCalledOnce()
  expect(agents.get(newId)!.agent.followup).toHaveBeenCalledOnce()
  await expect(rooms.readRoom(oldId, room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(rooms.readRoom(newId, room.id, {})).resolves.toMatchObject({ room: { id: room.id } })
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toEqual([
    { roomId: room.id, title: "Release", archived: false, sessionId: newId, current: null },
  ])
  await rooms.removeEmployee(employeeId)
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toMatchObject([{ former: true, sessionId: newId }])
})

it("does not revive a former task session when binding cleanup was interrupted before re-add", async () => {
  const { bureau, rooms, room, employeeId, agents, create, failNextBindingDelete } = await fixture()
  const ping = () => rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  await ping()
  const oldId = create.mock.calls[0]![0].sessionId
  failNextBindingDelete()
  await expect(rooms.removeEmployee(employeeId)).rejects.toThrow("room session store delete failed")
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toMatchObject([{ former: true, sessionId: oldId }])
  await rooms.addParticipants("owner", room.id, [employeeId])
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toEqual([
    { roomId: room.id, title: "Release", archived: false, sessionId: null, current: null },
  ])
  expect((await ping()).notified).toEqual([employeeId])
  expect(create).toHaveBeenCalledTimes(2)
  expect(agents.get(oldId)!.agent.followup).toHaveBeenCalledOnce()
})

it("keeps current participation after a failed removal write and records its session when retried", async () => {
  const { bureau, rooms, room, employeeId, create, failNextRoomWrite } = await fixture()
  await rooms.postUserMessage(room.id, { content: "Check in", mentions: [employeeId] })
  const oldId = create.mock.calls[0]![0].sessionId
  failNextRoomWrite()
  await expect(rooms.removeEmployee(employeeId)).rejects.toThrow("room store write failed")
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toEqual([
    { roomId: room.id, title: "Release", archived: false, sessionId: oldId, current: null },
  ])
  await expect(rooms.readRoom(oldId, room.id, {})).resolves.toMatchObject({ room: { id: room.id } })
  await rooms.removeEmployee(employeeId)
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toMatchObject([{ former: true, sessionId: oldId }])
})

it("restores task tools with the same member restrictions and routes a report back to its owner", async () => {
  const { bureau, rooms, room, employeeId, owner, direct, agents, create, listeners } = await fixture()
  const mention = { content: "First dispatch", mentions: [employeeId] }
  await rooms.postUserMessage(room.id, mention)
  const id = create.mock.calls[0]![0].sessionId
  const original = agents.get(id)!
  await listeners["agent/disposed"]?.({ agent: original.agent })
  const task = nativeAgent(id, "/one")
  agents.set(id, task)
  await listeners["agent/created"]?.({ agent: task.agent })
  expect(original.tools.size).toBe(0)
  expect([...task.tools.keys()].sort()).toEqual(["bureau_read_room", "bureau_send_message"])
  expect(task.check("ask_user_question")).toBe("UNKNOWN_TOOL")
  expect(task.check("mcp__unassigned__tool")).toBe("unknown_mcp")
  expect(direct.tools.size).toBe(0)
  const read = task.tools.get("bureau_read_room")!
  const send = task.tools.get("bureau_send_message")!
  const args = { roomId: room.id, afterSeq: 0 }
  const value = await read.execute(args, { agent: task.agent })
  expect(read.output.render(args, value)).toEqual([{ type: "text", text: expect.stringContaining("First dispatch") }])
  expect(JSON.parse(await read.execute({ roomId: room.id }, { agent: task.agent }))).toMatchObject({
    messages: [{ content: mention.content }],
  })
  expect(JSON.parse(await send.execute({ roomId: room.id, kind: "report", content: "REPORT BODY" }, { agent: task.agent })))
    .toMatchObject({ seq: 2 })
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledWith(expect.objectContaining({ content: [
    { type: "text", text: expect.stringContaining("Lin在项目区「Release」发来回执") },
  ] })))
  expect(JSON.stringify(vi.mocked(owner.agent.followup).mock.calls)).not.toContain("REPORT BODY")
  await (await bureau.directory()).setEmployees([{ id: employeeId, disabled: true }])
  expect(task.check("bureau_send_message")).toBe("disabled_employee")
  expect((await rooms.postUserMessage(room.id, mention)).notified).toEqual([])
  expect(task.agent.followup).not.toHaveBeenCalled()
  await (await bureau.directory()).execute({ action: "employee.delete", id: employeeId, confirmed: true })
  expect(task.tools.size).toBe(0)
  expect(agents.get(id)).toBe(task)
  expect(task.check("ask_user_question")).toBe("UNKNOWN_TOOL")
  expect(task.check("mcp__unassigned__tool")).toBe("unknown_caller")
  await listeners["agent/disposed"]?.({ agent: task.agent })
  const reopened = nativeAgent(id, "/one")
  await listeners["agent/created"]?.({ agent: reopened.agent })
  expect(reopened.tools.size).toBe(0)
  expect(reopened.check("ask_user_question")).toBe("UNKNOWN_TOOL")
  expect(reopened.check("mcp__unassigned__tool")).toBe("unknown_caller")
  expect(create).toHaveBeenCalledTimes(1)
})

function coordinatorHost({ bureau, labels }: Pick<Awaited<ReturnType<typeof fixture>>, "bureau" | "labels">) {
  type CoordinatorHost = Parameters<Parameters<typeof installCoordinator>[0]["inject"]>[1] extends (host: infer H) => void ? H : never
  let attach!: (event: { agent: Agent }) => void | Promise<undefined>
  let route!: Parameters<CoordinatorHost["webServer"]["register"]>[0]
  const host: CoordinatorHost = {
    inject(_deps, apply) { apply(host) },
    effect(acquire) { cleanup.push(acquire()) },
    agents: { get: () => undefined, list: () => [] },
    sessionController: { create: async () => { throw new Error("Unexpected session creation") }, resolveAgent: async () => { throw new Error("Unexpected session resume") } },
    sessionQuery: { listSessions: async () => [], readTitle: async () => undefined },
    workspaceRegistry: { list: () => [] },
    webServer: { register(value) { route = value; return () => {} } },
    on(event, callback) { if (event === "agent/created") attach = callback },
  }
  installCoordinator(host, bureau, () => {}, labels)
  return { attach, route }
}

it("lets a coordinator inspect an unstarted participant without opening a native session", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const tool = f.owner.tools.get("bureau_member_status")!
  expect(JSON.parse(await tool.execute({ roomId: f.room.id }, { agent: f.owner.agent }))).toEqual({
    roomId: f.room.id,
    members: [{ employeeId: f.employeeId, name: "Lin", disabled: false, state: "not_started", queuedWakes: 0, background: { jobs: [], subagents: [] } }],
  })
  expect(f.create).not.toHaveBeenCalled()
  expect(f.resolve).not.toHaveBeenCalled()
  expect(f.readNative).not.toHaveBeenCalled()
})

it("restricts member status to the owning coordinator while allowing archived rooms and disabled participants", async () => {
  const f = await fixture()
  const another = nativeAgent("another-coordinator", "/one")
  await coordinatorBindings(f.bureau.storage).update(rows => [...rows, {
    kind: "coordinator", sessionId: another.agent.id, workspace: { path: "/one", name: "One" }, preset: "default", createdAt: 2,
  }])
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await attach({ agent: another.agent })
  const query = async (caller: typeof f.owner, args: Record<string, unknown>) =>
    JSON.parse(await caller.tools.get("bureau_member_status")!.execute(args, { agent: caller.agent }))
  await f.rooms.archive(f.room.id)
  await (await f.bureau.directory()).setEmployees([{ id: f.employeeId, disabled: true }])
  expect(await query(f.owner, { roomId: f.room.id, employeeId: f.employeeId })).toMatchObject({
    members: [{ employeeId: f.employeeId, disabled: true, state: "not_started" }],
  })
  expect(await query(f.owner, { roomId: f.room.id, employeeId: "not-a-participant" })).toMatchObject({ code: "invalid_input" })
  expect(await query(f.owner, { roomId: "unknown" })).toMatchObject({ code: "unknown_room" })
  expect(await query(another, { roomId: f.room.id })).toMatchObject({ code: "forbidden" })
  expect(f.direct.tools.has("bureau_member_status")).toBe(false)
})

it("counts only undelivered wake batches for this room and participant and treats a bound unloaded session as idle", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const query = async (roomId: string) => JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId }, { agent: f.owner.agent }))
  const { changedEmployees: [other] } = await (await f.bureau.directory()).setEmployees([{ name: "Kai" }])
  await f.rooms.addParticipants("owner", f.room.id, [other!.id])
  const elsewhere = await f.rooms.create("owner", { title: "Elsewhere", workspacePath: "/one", participantIds: [f.employeeId] })
  await f.rooms.bindRoomSession(f.room.id, f.employeeId, "unloaded-lin")
  expect(await query(f.room.id)).toMatchObject({ members: [
    { employeeId: f.employeeId, sessionId: "unloaded-lin", state: "idle", queuedWakes: 0 },
    { employeeId: other!.id, state: "not_started", queuedWakes: 0 },
  ] })
  // Hold the delivery scheduler until after this read-only observation.
  vi.useFakeTimers({ toFake: ["setImmediate"] })
  try {
    await f.rooms.queueUserMessage(f.room.id, { content: "Check in", mentions: [f.employeeId, other!.id] })
    await f.rooms.queueUserMessage(elsewhere.id, { content: "Separate room", mentions: [f.employeeId] })
    await f.rooms.queueUserMessage(f.room.id, { content: "Check again", mentions: [f.employeeId] })
    expect(await query(f.room.id)).toMatchObject({ members: [
      { employeeId: f.employeeId, sessionId: "unloaded-lin", state: "queued", queuedWakes: 1 },
      { employeeId: other!.id, state: "not_started", queuedWakes: 1 },
    ] })
    expect(f.resolve).not.toHaveBeenCalled()
    expect(f.create).not.toHaveBeenCalled()
    expect(f.readNative).toHaveBeenCalledExactlyOnceWith("unloaded-lin")
  } finally { vi.useRealTimers() }
})

it("reports a running turn and matches concurrent approval decisions by request id without advancing the room read cursor", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const query = async () => JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id, employeeId: f.employeeId }, { agent: f.owner.agent }))
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const id = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(id)!
  expect(task.tools.has("bureau_member_status")).toBe(false)
  const run = (type: string, time: number, data: unknown) => f.listeners["session/event"]?.(task.agent.session, task.append({ type, time, data }))
  const startedAt = Date.now() - 2000
  task.agent.status = "running"
  f.listeners["agent/status"]?.({ agent: task.agent, status: "running" })
  run("turn/start", startedAt, { turn: 1 })
  await f.rooms.postUserMessage(f.room.id, { content: "Keep this queued", mentions: [f.employeeId] })
  f.resolve.mockClear()
  f.onChange.mockClear()
  expect(await query()).toMatchObject({ members: [{ state: "working", sessionId: id, queuedWakes: 1,
    turn: { startedAt, runningMs: expect.any(Number) },
  }] })
  run("approval/asked", startedAt + 500, { id: "a", toolName: "bash" })
  run("approval/asked", startedAt + 1000, { id: "b", toolName: "edit" })
  run("approval/decided", startedAt + 1100, { id: "a", outcome: "rejected" })
  expect(await query()).toMatchObject({ members: [{ state: "awaiting_approval", queuedWakes: 1,
    pendingApproval: { toolName: "edit", askedAt: startedAt + 1000 },
  }] })
  run("approval/decided", startedAt + 1400, { id: "b", outcome: "allowed-once" })
  const afterDecision = (await query()).members[0]
  expect(afterDecision).toMatchObject({ state: "working", queuedWakes: 1 })
  expect(afterDecision).not.toHaveProperty("pendingApproval")
  expect(f.resolve).not.toHaveBeenCalled()
  expect(f.onChange).not.toHaveBeenCalled()
  await expect(f.rooms.readRoom("owner", f.room.id, {})).resolves.toMatchObject({ messages: [
    { content: "Begin" }, { content: "Keep this queued" },
  ] })
})

it("sends room SSE invalidations when a live task asks for approval and receives the decision", async () => {
  const events = createRoomEvents()
  const f = await fixture(events)
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const task = f.agents.get(f.create.mock.calls[0]![0].sessionId)!
  task.agent.status = "running"
  f.listeners["session/event"]?.(task.agent.session, task.append({ type: "turn/start", time: 1000, data: { turn: 1 } }))

  const detailHandler = roomsHandler(f.bureau)
  const server = createServer((req, res) => {
    const handler = req.url === "/api/bureau/rooms/events" ? events.handler : detailHandler
    void handler(req, res, { principal: { kind: "owner" } })
  })
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { events.close(); server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  const url = `http://127.0.0.1:${address.port}/api/bureau/rooms`
  const signal = AbortSignal.timeout(2000)
  const response = await fetch(`${url}/events`, { signal })
  expect(response.status).toBe(200)
  const frames = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  async function nextEvent() {
    while (!buffer.includes("\n\n")) {
      const { value, done } = await frames.read()
      if (done) throw new Error("SSE disconnected")
      buffer += value
    }
    const end = buffer.indexOf("\n\n")
    const frame = buffer.slice(0, end)
    buffer = buffer.slice(end + 2)
    return frame
  }
  expect(await nextEvent()).toBe("event: ready\ndata: {}")
  const commit = (type: string, data: unknown) => f.listeners["session/event"]?.(task.agent.session, task.append({ type, time: 1200, data }))
  const read = async (query = "") => {
    const result = await fetch(`${url}${query}`, { signal })
    expect(result.status).toBe(200)
    return result.json()
  }
  commit("approval/asked", { id: "a", toolName: "bash", arguments: "private" })
  const invalidation = `event: room\ndata: ${JSON.stringify(f.room.id)}`
  expect(await nextEvent()).toBe(invalidation)
  expect((await read(`?id=${f.room.id}`)).memberStatus[0]).toMatchObject({ state: "awaiting_approval", pendingApprovalToolName: "bash" })
  expect((await read())[0]).toMatchObject({ id: f.room.id, hasPendingApproval: true })
  commit("approval/decided", { id: "a", outcome: "allowed-once" })
  expect(await nextEvent()).toBe(invalidation)
  expect((await read(`?id=${f.room.id}`)).memberStatus[0]).toMatchObject({ state: "working", startedAt: 1000 })
  expect((await read())[0]).toMatchObject({ id: f.room.id, hasPendingApproval: false })
  await frames.cancel()
})

it.each(["detail", "list"] as const)("serves the owner room %s without reading diagnostic history or background activity", async view => {
  const f = await fixture()
  const { changedEmployees: [other] } = await (await f.bureau.directory()).setEmployees([{ name: "Sam" }])
  const room = await f.rooms.create("owner", { title: "Checks", workspacePath: "/one", participantIds: [f.employeeId, other!.id] })
  await f.rooms.postUserMessage(room.id, { content: "Begin", mentions: [f.employeeId] })
  const sessionId = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(sessionId)!
  const unloaded = "unloaded-sam"
  await f.rooms.bindRoomSession(room.id, other!.id, unloaded)
  f.readNative.mockResolvedValue({ events: [
    { type: "turn/start", time: 1100, data: { turn: 1 } },
    { type: "assistant/message", time: 1200, data: { turn: 1, message: { content: [{ type: "text", text: "Private historical output" }] } } },
    { type: "turn/end", time: 1300, data: { turn: 1, reason: { kind: "completed" } } },
  ] })
  f.jobs.mockReturnValue([{ owner: sessionId, id: "job", status: "running", label: "Private job" }])
  f.subagents.mockResolvedValue([{ id: "child", kind: "child", activity: "running", label: "Private subagent" }])
  task.agent.status = "running"
  const commit = (type: string, time: number, data: object) => f.listeners["session/event"]?.(task.agent.session, task.append({ type, time, data }))
  commit("turn/start", 1500, { turn: 1 })
  commit("assistant/message", 1550, { turn: 1, message: { content: [{ type: "text", text: "Private live output" }] } })
  commit("tool/call", 1600, { turn: 1, name: "bash", callId: "tool", arguments: "Private tool argument" })
  commit("approval/asked", 1700, { id: "approval", toolName: "bash" })

  const handler = roomsHandler(f.bureau)
  const server = createServer((req, res) => void handler(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  const query = view === "detail" ? `?id=${room.id}` : ""
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bureau/rooms${query}`, { signal: AbortSignal.timeout(2000) })
  expect(response.status).toBe(200)
  const body = await response.json()
  if (view === "detail") expect(body.memberStatus).toEqual([
    { employeeId: f.employeeId, sessionId, disabled: false, state: "awaiting_approval", queuedWakes: 0, startedAt: 1500, pendingApprovalToolName: "bash", pendingApprovalAskedAt: 1700 },
    { employeeId: other!.id, sessionId: unloaded, disabled: false, state: "idle", queuedWakes: 0 },
  ])
  else {
    const row = body.find((row: { id: string }) => row.id === room.id)
    expect(row.hasPendingApproval).toBe(true)
    expect(row).not.toHaveProperty("memberStatus")
  }
  expect(JSON.stringify(body)).not.toContain("Private")
  expect(f.readNative).not.toHaveBeenCalled()
  expect(f.jobs).not.toHaveBeenCalled()
  expect(f.subagents).not.toHaveBeenCalled()
})

it("marks live approvals in the owner list without resolving a claimed wake on an unloaded task", async () => {
  const f = await fixture()
  const cold = await f.rooms.create("owner", { title: "Cold", workspacePath: "/one", participantIds: [f.employeeId] })
  await f.rooms.postUserMessage(cold.id, { content: "First wake", mentions: [f.employeeId] })
  const coldId = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(coldId)!
  vi.mocked(task.agent.followup).mockImplementationOnce(() => { throw new Error("No durable receipt") })
  await f.rooms.postUserMessage(cold.id, { content: "Ambiguous wake", mentions: [f.employeeId] })
  f.agents.delete(coldId)
  await f.listeners["agent/disposed"]?.({ agent: task.agent })

  await f.rooms.postUserMessage(f.room.id, { content: "Live wake", mentions: [f.employeeId] })
  const liveId = f.create.mock.calls[1]![0].sessionId
  const live = f.agents.get(liveId)!
  live.agent.status = "running"
  const commit = (type: string, time: number, data: object) => f.listeners["session/event"]?.(live.agent.session, live.append({ type, time, data }))
  commit("turn/start", 1100, { turn: 1 })
  commit("approval/asked", 1200, { id: "approval", toolName: "bash" })
  await f.rooms.archive(f.room.id)
  const directory = await f.bureau.directory()
  await directory.setEmployees([{ id: f.employeeId, disabled: true }])

  const handler = roomsHandler(f.bureau)
  const server = createServer((req, res) => void handler(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  const url = `http://127.0.0.1:${address.port}/api/bureau/rooms`
  async function read(query = "") {
    const response = await fetch(`${url}${query}`, { signal: AbortSignal.timeout(2000) })
    expect(response.status).toBe(200)
    return (await response.json()).map(({ id, hasPendingApproval }: { id: string; hasPendingApproval: boolean }) => [id, hasPendingApproval])
  }
  expect(await read()).toEqual([[cold.id, false]])
  expect(await read("?includeArchived=true")).toEqual(expect.arrayContaining([[cold.id, false], [f.room.id, true]]))
  commit("approval/decided", 1300, { id: "approval", outcome: "allowed-once" })
  expect(await read("?includeArchived=true")).toEqual(expect.arrayContaining([[cold.id, false], [f.room.id, false]]))
  expect(f.readNative).not.toHaveBeenCalled()
  expect(f.jobs).not.toHaveBeenCalled()
  expect(f.subagents).not.toHaveBeenCalled()
})

it("notifies room subscribers when pre-dispatch recovery cancels a queued wake", async () => {
  const events = createRoomEvents()
  const f = await fixture(events)
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const task = f.agents.get(f.create.mock.calls[0]![0].sessionId)!
  task.agent.status = "running"
  await f.rooms.postUserMessage(f.room.id, { content: "Still pending", mentions: [f.employeeId] })
  await f.rooms.archive(f.room.id)
  task.agent.status = "idle"
  const status = () => f.rooms.readMemberStatus(f.room.id, undefined, false)
  expect((await status()).members[0]).toMatchObject({ state: "queued", queuedWakes: 1 })
  const server = createServer((req, res) => void events.handler(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { events.close(); server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bureau/rooms/events`, { signal: AbortSignal.timeout(2000) })
  expect(response.status).toBe(200)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  async function receive(fragment: string) {
    while (!buffer.includes(fragment)) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error("SSE disconnected")
      buffer += chunk.value
    }
  }
  await receive("event: ready\n")
  f.onChange.mockClear()
  await f.rooms.recoverWake(f.room.id, f.employeeId)
  await receive(`event: room\ndata: ${JSON.stringify(f.room.id)}\n\n`)
  expect((await status()).members[0]).toMatchObject({ state: "idle", queuedWakes: 0 })
  expect(f.onChange).toHaveBeenCalledExactlyOnceWith(f.room.id)
  await f.rooms.recoverWake(f.room.id, f.employeeId)
  expect(f.onChange).toHaveBeenCalledTimes(1)
  await reader.cancel()
})

it("keeps participants and their labels together when a member is deleted during an owner detail read", async () => {
  const f = await fixture()
  const directory = await f.bureau.directory()
  const handler = roomsHandler(f.bureau)
  const server = createServer((req, res) => void handler(req, res, { principal: { kind: "owner" } }))
  server.listen(0, "127.0.0.1")
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected TCP address")
  let deletion: Promise<unknown> | undefined
  f.onNextDepartmentRead(() => { deletion = directory.execute({ action: "employee.delete", id: f.employeeId, confirmed: true }) })

  const url = `http://127.0.0.1:${address.port}/api/bureau/rooms?id=${f.room.id}`
  async function read() {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
    expect(response.status).toBe(200)
    return response.json()
  }
  const duringDeletion = await read()
  expect(deletion).toBeDefined()
  await deletion
  expect(duringDeletion.participants).toEqual([expect.objectContaining({ id: f.employeeId })])
  expect(duringDeletion.memberStatus).toEqual([expect.objectContaining({ employeeId: f.employeeId, state: "not_started" })])
  expect(await read()).toMatchObject({ participants: [], memberStatus: [] })
})

it("reports timestamped model output, active tool calls and their matching results", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const task = f.agents.get(f.create.mock.calls[0]![0].sessionId)!
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const at = Date.now() - 5000
  const emit = (type: string, offset: number, data: object) => f.listeners["session/event"]?.(
    task.agent.session, task.append({ type, time: at + offset, data: { turn: 1, step: 0, ...data } }))
  task.agent.status = "running"
  emit("turn/start", 0, {})
  emit("step/start", 10, {})
  expect(await query()).toMatchObject({ lastActivity: { at: at + 10, kind: "model" } })
  emit("assistant/message", 100, { message: { content: [{ type: "reasoning", text: "hidden" }, { type: "text", text: "Checking tests" }] } })
  expect(await query()).toMatchObject({ lastActivity: { at: at + 100, kind: "model" },
    lastOutput: { text: "Checking tests", truncated: false, at: at + 100 } })
  emit("tool/call", 200, { name: "read", arguments: "{}", callId: "first" })
  emit("tool/call", 300, { name: "bash", arguments: "x".repeat(501), callId: "second" })
  const started = await query()
  expect(started).toMatchObject({ lastActivity: { at: at + 300, kind: "tool_call" },
    activeTool: { name: "bash", arguments: "x".repeat(500), argumentsTruncated: true } })
  expect(started.activeTool.runningMs).toBeGreaterThanOrEqual(4700)
  expect(started.activeTool.runningMs).toBeLessThanOrEqual(Date.now() - at - 300)
  emit("approval/asked", 400, { id: "approval", toolName: "bash" })
  expect(await query()).toMatchObject({ lastActivity: { at: at + 400, kind: "approval" } })
  emit("approval/decided", 500, { id: "approval", outcome: "allowed-once" })
  expect(await query()).toMatchObject({ lastActivity: { at: at + 500, kind: "approval" } })
  emit("tool/result", 600, { message: { toolCallId: "second", content: [{ type: "text", text: "o".repeat(2001) }] } })
  expect(await query()).toMatchObject({ lastActivity: { at: at + 600, kind: "tool_result" },
    activeTool: { name: "read", arguments: "{}", argumentsTruncated: false },
    lastOutput: { text: "o".repeat(2000), truncated: true, at: at + 600 } })
  emit("tool/result", 700, { message: { toolCallId: "first", content: [{ type: "text", text: "o".repeat(2000) }] } })
  expect(await query()).toMatchObject({ lastOutput: { text: "o".repeat(2000), truncated: false, at: at + 700 } })
  expect(await query()).not.toHaveProperty("activeTool")
})

it("reports all turn outcomes and recovers the newest durable result once per cold session", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const id = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(id)!
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const at = Date.now() - 5000
  let turn = 0
  for (const [kind, outcome] of [["completed", "completed"], ["error", "error"], ["max-tokens", "other"], ["aborted", "stopped"]]) {
    const startedAt = at + ++turn * 100
    const endedAt = startedAt + 50
    task.agent.status = "running"
    f.listeners["session/event"]?.(task.agent.session, task.append({ type: "turn/start", time: startedAt, data: { turn } }))
    const reason = { kind, ...(kind === "aborted" && { reason: { kind: "user" } }) }
    f.listeners["session/event"]?.(task.agent.session, task.append({ type: "turn/end", time: endedAt, data: { turn, reason } }))
    f.idle(task.agent)
    const status = await query()
    expect(status).toMatchObject({ state: "idle", lastTurn: { endedAt, outcome } })
    expect(status).not.toHaveProperty("turn")
    expect(status).not.toHaveProperty("activeTool")
  }
  // Isolate passive inspection from the independently scheduled error wake.
  await vi.waitFor(() => expect(f.owner.agent.followup).toHaveBeenCalledOnce())
  const events = await task.agent.session.readEvents()
  f.readNative.mockResolvedValue({ events })
  f.agents.delete(id)
  f.restart()
  f.resolve.mockClear(); f.create.mockClear(); f.flush.mockClear(); f.onChange.mockClear()
  const expected = { state: "idle", queuedWakes: 0, lastTurn: { endedAt: at + 450, outcome: "stopped" } }
  const first = await Promise.all([query(), query()])
  for (const status of first) expect(status).toMatchObject(expected)
  expect(await query()).toMatchObject(expected)
  expect(f.readNative).toHaveBeenCalledExactlyOnceWith(id)
  expect(f.resolve).not.toHaveBeenCalled()
  expect(f.create).not.toHaveBeenCalled()
  expect(f.flush).not.toHaveBeenCalled()
  expect(f.onChange).not.toHaveBeenCalled()

  await f.listeners["agent/created"]?.({ agent: task.agent })
  const endedAt = at + 600
  f.listeners["session/event"]?.(task.agent.session, task.append({ type: "turn/end", time: endedAt, data: { turn: 5, reason: { kind: "completed" } } }))
  await f.listeners["agent/disposed"]?.({ agent: task.agent })
  expect(await query()).toMatchObject({ lastTurn: { endedAt, outcome: "completed" } })
  expect(f.readNative).toHaveBeenCalledExactlyOnceWith(id)
})

it.each([
  { kind: "aborted", reason: { kind: "user" }, outcome: "stopped" },
  { kind: "completed", outcome: "completed" },
])("uses the same diagnostics after an output-free $outcome turn while loaded, cold, and reattached", async ({ outcome, ...reason }) => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const id = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(id)!
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const at = Date.now() - 5000
  const emit = (type: string, offset: number, data: object) => f.listeners["session/event"]?.(
    task.agent.session, task.append({ type, time: at + offset, data }))
  task.agent.status = "running"
  emit("turn/start", 0, { turn: 1 })
  emit("assistant/message", 100, { turn: 1, step: 0, message: { content: [{ type: "text", text: "Previous output" }] } })
  emit("turn/end", 200, { turn: 1, reason: { kind: "completed" } })
  f.idle(task.agent)
  expect(await query()).toMatchObject({ state: "idle", lastActivity: { at: at + 100, kind: "model" },
    lastOutput: { text: "Previous output", truncated: false, at: at + 100 }, lastTurn: { endedAt: at + 200, outcome: "completed" } })

  task.agent.status = "running"
  emit("turn/start", 300, { turn: 2 })
  const running = await query()
  expect(running).toMatchObject({ state: "working", turn: { startedAt: at + 300 },
    lastTurn: { endedAt: at + 200, outcome: "completed" } })
  emit("turn/end", 400, { turn: 2, reason })
  f.idle(task.agent)
  const warm = await query()
  expect(warm).toMatchObject({ state: "idle", lastTurn: { endedAt: at + 400, outcome } })

  f.readNative.mockResolvedValue({ events: await task.agent.session.readEvents() })
  f.agents.delete(id)
  f.restart()
  f.resolve.mockClear()
  expect(await query()).toEqual(warm)
  expect(f.readNative).toHaveBeenCalledExactlyOnceWith(id)
  expect(f.resolve).not.toHaveBeenCalled()
  for (const status of [warm, running]) {
    expect(status).not.toHaveProperty("lastActivity")
    expect(status).not.toHaveProperty("lastOutput")
  }

  f.agents.set(id, task)
  await f.listeners["agent/created"]?.({ agent: task.agent })
  expect(await query()).toEqual(warm)
  expect(f.readNative).toHaveBeenCalledExactlyOnceWith(id)
})

it("reports only this session's running background jobs and subagents even when the turn has ended", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const id = f.create.mock.calls[0]![0].sessionId
  f.jobs.mockReturnValueOnce([
    { id: "build", owner: id, status: "running", label: "Build" },
    { id: "test", owner: id, status: "running" },
    { id: "finished", owner: id, status: "completed" },
    { id: "stopping", owner: id, status: "stopping" },
    { id: "foreign", owner: "other", status: "running" },
    { id: "unowned", status: "running" },
  ])
  f.subagents.mockResolvedValueOnce([
    { id: "review", kind: "child", activity: "running", label: "Review" },
    { id: "probe", kind: "child", activity: "running" },
    { id: "done", kind: "child", activity: "inactive" },
    { id: "unavailable", kind: "diagnostic" },
  ])
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const reading = await query()
  expect(reading.state).toBe("idle")
  expect(reading.background).toEqual({ jobs: [{ id: "build", label: "Build" }, { id: "test" }],
    subagents: [{ id: "review", label: "Review" }, { id: "probe" }] })
  expect(f.jobs).toHaveBeenCalledExactlyOnceWith(id)
  expect(f.subagents).toHaveBeenCalledExactlyOnceWith(id)
  expect((await query()).background).toEqual({ jobs: [], subagents: [] })
})

it("stops reporting a finished subagent on the next query of its unloaded parent", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const sessionId = "unloaded-lin"
  await f.rooms.bindRoomSession(f.room.id, f.employeeId, sessionId)
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const child = { id: "review", kind: "child", label: "Review" }
  f.subagents.mockResolvedValue([{ ...child, activity: "running" }])
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    expect(await query()).toMatchObject({ state: "idle", background: { subagents: [{ id: "review", label: "Review" }] } })
    f.subagents.mockResolvedValue([{ ...child, activity: "inactive" }])
    expect(await query()).toMatchObject({ state: "idle", background: { subagents: [] } })
    expect(f.readNative).toHaveBeenCalledExactlyOnceWith(sessionId)
    expect(f.resolve).not.toHaveBeenCalled()
    expect(f.create).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

it("reports external subagents only while an observed owned activation is running", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const sessionId = "unloaded-lin"
  await f.rooms.bindRoomSession(f.room.id, f.employeeId, sessionId)
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0].background.subagents
  f.subagents.mockResolvedValue([
    { id: "local-parent", kind: "child", activity: "running", parentId: sessionId, label: "Local review" },
    { id: "external-nested", kind: "child", mode: "external", activity: "inactive", parentId: "local-parent", label: "External review" },
    { id: "unknown-epoch", kind: "child", mode: "external", activity: "inactive", parentId: sessionId },
  ])
  expect(await query()).toEqual([{ id: "local-parent", label: "Local review" }])
  const direct = { runId: "run-1", provider: "extension", parentSessionId: sessionId, id: "external-direct", local: false }
  const nested = { ...direct, runId: "run-2", parentSessionId: "local-parent", id: "external-nested" }
  f.listeners["subagent/start"]?.(direct)
  f.listeners["subagent/start"]?.(nested)
  f.listeners["subagent/start"]?.({ ...direct, runId: "run-3", parentSessionId: "owner", id: "unrelated" })
  const replacement = { ...direct, runId: "run-4" }
  f.listeners["subagent/start"]?.(replacement)
  f.listeners["subagent/end"]?.({ ...direct, stopReason: "completed" })
  const running = await query()
  expect(running).toHaveLength(3)
  expect(running).toEqual(expect.arrayContaining([
    { id: "local-parent", label: "Local review" }, { id: "external-nested", label: "External review" }, { id: "external-direct" },
  ]))
  f.listeners["subagent/end"]?.({ ...nested, stopReason: "error" })
  f.listeners["subagent/end"]?.({ ...replacement, stopReason: "aborted" })
  expect(await query()).toEqual([{ id: "local-parent", label: "Local review" }])
  expect(f.resolve).not.toHaveBeenCalled()
  expect(f.create).not.toHaveBeenCalled()
})

it("does not repeatedly open an unavailable cold log, but recovers after a bounded retry delay", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const sessionId = "unloaded-lin"
  await f.rooms.bindRoomSession(f.room.id, f.employeeId, sessionId)
  const query = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const now = Date.now()
  f.readNative.mockRejectedValueOnce(new Error("Temporarily unavailable"))
  f.readNative.mockResolvedValue({ events: [
    { type: "turn/start", seq: 0, time: now - 100, data: { turn: 1 } },
    { type: "turn/end", seq: 1, time: now, data: { turn: 1, reason: { kind: "completed" } } },
  ] })
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    expect(await query()).toMatchObject({ state: "idle" })
    expect(await query()).not.toHaveProperty("lastTurn")
    expect(f.readNative).toHaveBeenCalledExactlyOnceWith(sessionId)
    vi.setSystemTime(now + 15_100)
    expect(await query()).toMatchObject({ state: "idle", lastTurn: { endedAt: now, outcome: "completed" } })
    expect(f.readNative).toHaveBeenCalledTimes(2)
    expect(f.resolve).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

it.each(["receipt", "diagnostics"])("shares the failed cold log cooldown across consumers, %s first", async first => {
  const f = await fixture()
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const sessionId = f.create.mock.calls[0]![0].sessionId
  const task = f.agents.get(sessionId)!
  let wakeId!: string
  vi.mocked(task.agent.followup).mockImplementationOnce(message => { wakeId = message.id; throw new Error("No durable receipt yet") })
  await f.rooms.postUserMessage(f.room.id, { content: "Ambiguous wake", mentions: [f.employeeId] })
  f.agents.delete(sessionId)
  f.resolve.mockClear()
  let resumeStartup!: () => void
  const rooms = f.restart(new Promise<void>(resolve => { resumeStartup = resolve }))
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const diagnostics = async () => (JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))).members[0]
  const receipt = async () => (await rooms.detailsWithMemberStatus(f.room.id)).status.members[0]
  const now = Date.now()
  f.readNative.mockRejectedValue(new Error("Temporarily unavailable"))
  // Hold the receipt consumer out of the first diagnostic query so the
  // diagnostic reader alone encounters the initial Host failure.
  if (first === "diagnostics") f.readReceipt.mockResolvedValueOnce(false)
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(now)
  try {
    const readFirst = first === "receipt" ? receipt : diagnostics
    const readSecond = first === "receipt" ? diagnostics : receipt
    expect(await readFirst()).toMatchObject({ state: "queued", queuedWakes: 1 })
    vi.setSystemTime(now + 14_999)
    const blocked = await readSecond()
    expect(blocked).toMatchObject({ state: "queued", queuedWakes: 1 })
    expect(blocked).not.toHaveProperty("lastTurn")
    expect(f.readNative).toHaveBeenCalledExactlyOnceWith(sessionId)

    vi.setSystemTime(now + 15_000)
    f.readNative.mockResolvedValue({ events: [
      { type: "agent/inbox/spliced", seq: 0, data: { inserted: [{ id: wakeId }] } },
      { type: "turn/start", seq: 1, time: now - 10, data: { turn: 1 } },
      { type: "turn/end", seq: 2, time: now, data: { turn: 1, reason: { kind: "completed" } } },
    ] })
    expect(await diagnostics()).toMatchObject({ state: "idle", queuedWakes: 0, lastTurn: { endedAt: now, outcome: "completed" } })
    expect(f.readNative).toHaveBeenCalledTimes(2)
    expect(f.resolve).not.toHaveBeenCalled()
    expect(f.create).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
    await rooms.archive(f.room.id)
    resumeStartup()
  }
})

it("does not count a wake already handed to DSH while the delivery checkpoint is pending", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  let finish!: () => void
  let entered!: () => void
  const checkpoint = new Promise<boolean>(resolve => { finish = () => resolve(true) })
  const held = new Promise<void>(resolve => { entered = resolve })
  f.flush.mockImplementationOnce(() => { entered(); return checkpoint })
  const dispatch = f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  await held
  let status: unknown
  try {
    status = JSON.parse(await f.owner.tools.get("bureau_member_status")!
      .execute({ roomId: f.room.id }, { agent: f.owner.agent }))
  } finally { finish(); await dispatch }
  expect(status).toMatchObject({ members: [{ queuedWakes: 0 }] })
})

it("recovers a pending approval from a live turn already running when Bureau attaches", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  await f.rooms.postUserMessage(f.room.id, { content: "Begin", mentions: [f.employeeId] })
  const id = f.create.mock.calls[0]![0].sessionId
  const original = f.agents.get(id)!
  await f.listeners["agent/disposed"]?.({ agent: original.agent })
  const native = nativeAgent(id, "/one")
  f.agents.set(id, native)
  native.agent.status = "running"
  const startedAt = Date.now() - 3000
  native.append({ type: "turn/start", time: startedAt, data: { turn: 3 } })
  native.append({ type: "approval/asked", time: startedAt + 10, data: { id: "old", toolName: "bash" } })
  native.append({ type: "approval/decided", time: startedAt + 20, data: { id: "old", outcome: "cancelled" } })
  native.append({ type: "approval/asked", time: startedAt + 30, data: { id: "pending", toolName: "edit" } })
  for (let i = 0; i < 150; i++) native.append({ type: "assistant/attempt", time: startedAt + 40 + i, data: {} })
  await f.listeners["agent/created"]?.({ agent: native.agent })
  const query = async () => JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId: f.room.id }, { agent: f.owner.agent }))
  expect(await query()).toMatchObject({ members: [{ state: "awaiting_approval", turn: { startedAt },
    pendingApproval: { toolName: "edit", askedAt: startedAt + 30 },
  }] })
  f.agents.delete(id)
  await f.listeners["agent/disposed"]?.({ agent: native.agent })
  const unloaded = (await query()).members[0]
  expect(unloaded).toMatchObject({ state: "idle", sessionId: id })
  expect(unloaded).not.toHaveProperty("pendingApproval")
  expect(unloaded).not.toHaveProperty("turn")
})

it("uses durable native receipts to count only undelivered work before restart recovery, without mutating either session", async () => {
  const f = await fixture()
  const { attach } = coordinatorHost(f)
  await attach({ agent: f.owner.agent })
  const second = await f.rooms.create("owner", { title: "Next release", workspacePath: "/one", participantIds: [f.employeeId] })
  f.flush.mockResolvedValueOnce(false) // Native append succeeds before Bureau can acknowledge it.
  await f.rooms.postUserMessage(f.room.id, { content: "Already delivered", mentions: [f.employeeId] })
  f.flush.mockResolvedValueOnce(false)
  await f.rooms.postUserMessage(second.id, { content: "Not delivered yet", mentions: [f.employeeId] })
  const [sentId, unsentId] = f.create.mock.calls.map(([{ sessionId }]) => sessionId)
  const sent = f.agents.get(sentId!)!
  const unsent = f.agents.get(unsentId!)!
  const durablySent = await sent.agent.session.readEvents()
  // The second native append did not survive the simulated crash.
  f.readNative.mockImplementation(async id => ({ events: id === sentId ? durablySent : [] }))
  f.agents.delete(sentId!)
  f.agents.delete(unsentId!)
  let resumeDrain!: () => void
  const holdDrain = new Promise<void>(resolve => { resumeDrain = resolve })
  const reopened = f.restart(holdDrain)
  f.create.mockClear(); f.resolve.mockClear(); f.flush.mockClear(); f.onChange.mockClear()
  const query = async (roomId: string) => JSON.parse(await f.owner.tools.get("bureau_member_status")!
    .execute({ roomId }, { agent: f.owner.agent }))
  try {
    expect(await query(f.room.id)).toMatchObject({ members: [{ state: "idle", queuedWakes: 0 }] })
    expect(await query(second.id)).toMatchObject({ members: [{ state: "queued", queuedWakes: 1 }] })
    expect(await query(f.room.id)).toMatchObject({ members: [{ state: "idle", queuedWakes: 0 }] })
    expect(await query(second.id)).toMatchObject({ members: [{ state: "queued", queuedWakes: 1 }] })
    expect(f.readNative.mock.calls.map(([id]) => id)).toEqual([sentId, unsentId])
    expect(f.create).not.toHaveBeenCalled()
    expect(f.resolve).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
    expect(f.onChange).not.toHaveBeenCalled()
    expect(await reopened.readRoom("owner", f.room.id, {})).toMatchObject({ messages: [{ content: "Already delivered" }] })
    expect(await reopened.readRoom("owner", second.id, {})).toMatchObject({ messages: [{ content: "Not delivered yet" }] })
  } finally {
    f.agents.set(sentId!, sent)
    const restoredUnsent = nativeAgent(unsentId!, "/one")
    f.agents.set(unsentId!, restoredUnsent)
    resumeDrain()
    await vi.waitFor(() => expect(restoredUnsent.agent.followup).toHaveBeenCalledOnce())
    expect(sent.agent.followup).toHaveBeenCalledOnce()
  }
})

it("guides the coordinator through delegation, progress, and direct replies on every turn", async () => {
  const { bureau, labels, owner } = await fixture()
  const { attach } = coordinatorHost({ bureau, labels })
  await attach({ agent: owner.agent })

  const first = await owner.prompt()
  const tools = ["ask_user_question", "bureau_add_participant", "bureau_create_room", "bureau_list_employees", "bureau_member_status", "bureau_progress", "bureau_read_room", "bureau_send_message", "bureau_set_employees", "bureau_stop_member", "bureau_toolset"]
  expect([...new Set(first.match(/\b(?:bureau_\w+|ask_user_question)\b/g))].sort()).toEqual(tools)
  expect(first).toMatch(/reply directly to the user/i)
  expect(first).toMatch(/only when .*user.*decis/i)
  expect(first).toMatch(/do not .*quality/i)
  expect(first).toMatch(/without reporting, use bureau_member_status before deciding whether to follow up, wait, or tell the user/i)
  expect(first).toMatch(/Check bureau_member_status before using bureau_stop_member/)
  expect(first).toMatch(/Long runtime alone is not a reason to stop. Explain why you stopped them to the user. If work should continue, send a new self-contained assignment/)
  expect(first).toMatch(/awaiting approval, remind the user.*instead of assigning the work again/i)
  expect(first).toMatch(/do not poll member status/i)
  expect(first).toMatch(/no .*search.*memory.*schedul.*imag.*attach/i)
  expect(first).toContain("秘书长")
  expect(first).toContain("项目区")
  expect(first).toContain("回执")

  await labels.update(() => ({ coordinator: "Convener", progress: "Status Board" }))
  const next = await owner.prompt()
  expect(next).toContain("Convener")
  expect(next).toContain("Status Board")
  expect(next).not.toContain("秘书长")
  expect(next).not.toContain("项目区")
  expect([...new Set(next.match(/\b(?:bureau_\w+|ask_user_question)\b/g))].sort()).toEqual(tools)
})

it("saves one raw persona through the owner route and refreshes already open coordinator turns", async () => {
  const { bureau, labels, owner } = await fixture()
  const other = nativeAgent("other", "/two")
  await coordinatorBindings(bureau.storage).update(current => [...current, {
    kind: "coordinator", sessionId: other.agent.id, workspace: { path: "/two", name: "Two" }, preset: "default", createdAt: 2,
  }])
  const { attach, route } = coordinatorHost({ bureau, labels })
  await attach({ agent: owner.agent })
  await attach({ agent: other.agent })
  expect(route).toMatchObject({ path: `/${coordinatorPath}`, auth: "required" })
  const server = createServer((req, res) => {
    const kind = req.headers["x-test-peer"]
    void route.handler(req, res, typeof kind === "string" ? { principal: { kind } } : undefined)
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address() as { port: number }
  const url = `http://127.0.0.1:${address.port}${route.path}`
  const ownerHeaders = { "x-test-peer": "owner" }
  const read = () => fetch(url, { headers: ownerHeaders })
  const post = (body: string, overrides: Record<string, string> = {}) => fetch(url, { method: "POST", body, headers: {
    ...ownerHeaders, "x-bureau-request": "1", "content-type": "application/json", ...overrides,
  } })
  const saveBody = (text: unknown) => JSON.stringify({ action: "persona.save", text })
  try {
    const first = await owner.prompt()
    const initial = await (await read()).json()
    expect(initial.persona).toMatchObject({ isDefault: true, text: expect.stringContaining("{employee}") })

    const text = "  Begin with a brief for {employee} in {room}; preserve {unknown}.\n\tDo not send an early update.  "
    expect((await fetch(url)).status).toBe(403)
    expect((await fetch(url, { headers: { "x-test-peer": "guest" } })).status).toBe(403)
    const deniedHeaders: Record<string, string>[] = [{ "x-test-peer": "guest" }, { "x-bureau-request": "0" },
      { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }]
    for (const headers of deniedHeaders) {
      const denied = await post(saveBody(text), headers)
      expect(denied.status).toBe(403)
      expect(await denied.json()).toEqual({ code: "forbidden" })
    }
    expect(await (await read()).json()).toEqual(initial)
    const saved = await post(saveBody(text))
    expect(saved.status).toBe(200)
    const persona = { text, isDefault: false, defaultText: initial.persona.defaultText }
    expect(await saved.json()).toEqual({ persona })
    expect(await (await read()).json()).toMatchObject({ persona })
    await expect((await bureau.coordinatorPersona()).read()).resolves.toEqual(persona)
    const [nextOwner, nextOther] = await Promise.all([owner.prompt(), other.prompt()])
    expect(nextOwner).toBe(nextOther)
    expect(nextOwner).toContain('  Begin with a brief for "员工" in "项目区"; preserve {unknown}.\n\tDo not send an early update.  ')
    expect(nextOwner.split("\n\nFixed collaboration protocol:\n")[1]).toBe(first.split("\n\nFixed collaboration protocol:\n")[1])
    expect(first).toContain("Work serially by default")
    expect(first).not.toContain("Begin with a brief")
    expect((await post(JSON.stringify({ action: "labels", labels: { employee: "同事", room: "工作区" } }))).status).toBe(200)
    expect(await owner.prompt()).toContain('Begin with a brief for "同事" in "工作区"; preserve {unknown}.')
    expect(await (await read()).json()).toMatchObject({ persona })

    const chinese = "协".repeat(4000)
    const large = await post(saveBody(chinese))
    expect(large.status).toBe(200)
    expect(await large.json()).toMatchObject({ persona: { text: chinese } })
    // Each escaped supplementary code point takes 12 bytes in JSON.
    const escaped = await post(`{"action":"persona.save","text":"${"\\ud83c\\udf19".repeat(4000)}"}`)
    expect(escaped.status).toBe(200)
    const escapedText = "🌙".repeat(4000)
    expect(await escaped.json()).toMatchObject({ persona: { text: escapedText } })

    for (const invalid of [null, "字".repeat(4001), "bad\u0001"]) {
      const result = await post(saveBody(invalid))
      expect(result.status).toBe(422)
      expect(await result.json()).toEqual({ code: "invalid_persona" })
    }
    const oversized = await post(saveBody("a".repeat(100_000)))
    expect(oversized.status).toBe(400)
    expect(await oversized.json()).toEqual({ code: "invalid_request" })
    expect(await (await read()).json()).toMatchObject({ persona: { text: escapedText } })

    const cleared = await post(saveBody(" \n\t"))
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toEqual({ persona: initial.persona })
    expect(await owner.prompt()).toContain("Work serially by default")

    expect((await post(saveBody(text))).status).toBe(200)
    const resetBody = JSON.stringify({ action: "persona.reset" })
    for (const headers of deniedHeaders) {
      const denied = await post(resetBody, headers)
      expect(denied.status).toBe(403)
      expect(await denied.json()).toEqual({ code: "forbidden" })
    }
    expect(await (await read()).json()).toMatchObject({ persona })
    const reset = await post(resetBody)
    expect(reset.status).toBe(200)
    expect(await reset.json()).toEqual({ persona: initial.persona })
    expect(await (await read()).json()).toMatchObject({ persona: initial.persona })
    for (const prompt of await Promise.all([owner.prompt(), other.prompt()])) {
      expect(prompt).toContain('Delegate work that a "同事" can do')
      expect(prompt).not.toContain("Begin with a brief")
    }
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
})

it("refreshes task identity, role labels, departments and room title on the same session’s next prompt", async () => {
  const { bureau, rooms, room, employeeId, agents, create } = await fixture()
  await rooms.postUserMessage(room.id, { content: "Start", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!
  const first = await task.prompt()
  for (const term of ["Release", "项目区", "回执"]) expect(first).toContain(term)
  const directory = await bureau.directory()
  await directory.execute({ action: "department.update", id: "product", input: { name: "Planning" } })
  await directory.setEmployees([{ id: employeeId, name: "Lin II", title: "Lead", departmentIds: ["product"] }])
  await rooms.rename(room.id, "Next Release")
  await coordinatorLabels(bureau.storage).update(() => ({ employee: "Teammate", room: "Hub", report: "Brief" }))
  const prompt = await task.prompt()
  for (const term of ["Lin II", "Lead", "Teammate", "Planning", "Hub", "Next Release", "Brief", "/one"]) expect(prompt).toContain(term)
  expect(prompt).not.toContain("项目区")
  expect(prompt).not.toContain("回执")
  expect([...new Set(prompt.match(/\b(?:bureau_\w+|ask_user_question)\b/g))].sort()).toEqual(["bureau_read_room", "bureau_send_message"])
})

it("shows the task member persona and tells them how to report their assigned work", async () => {
  const { bureau, rooms, room, employeeId, agents, create } = await fixture()
  const directory = await bureau.directory()
  await directory.setEmployees([{ id: employeeId, persona: "Verify reproducible steps." }])
  await rooms.postUserMessage(room.id, { content: "Start", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!
  const prompt = await task.prompt()
  expect(prompt).toContain("Verify reproducible steps.")
  expect([...new Set(prompt.match(/\b(?:bureau_\w+|ask_user_question)\b/g))].sort()).toEqual(["bureau_read_room", "bureau_send_message"])
  expect(prompt).toMatch(/kind: report/)
  expect(prompt).toMatch(/final (?:output|text).*not.*post/i)
  expect(prompt).toMatch(/mention.*need/i)
  expect(prompt).toMatch(/unclear.*ask.*assign/i)
  expect(prompt).toMatch(/do not use (?:a |the )?question cards?/i)
  expect(prompt).toMatch(/do not.*unassigned work/i)
  expect(prompt).toMatch(/do not.*edit.*member records/i)
})

it("keeps a direct session text-only when modified labels and persona arrive next turn", async () => {
  const { bureau, agents, directs, employeeId } = await fixture()
  const directory = await bureau.directory()
  // Open the direct binding through the domain, then let the host attach on native resume.
  const { sessionId } = await directs.open(employeeId, "one")
  const agent = agents.get(sessionId!)!
  type DirectHost = Parameters<Parameters<typeof installDirect>[0]["inject"]>[1] extends (host: infer H) => void ? H : never
  let attach!: (event: { agent: typeof agent.agent }) => void | Promise<undefined>
  const host: DirectHost = {
    inject(_deps, apply) { apply(host) },
    effect(acquire) { cleanup.push(acquire()) },
    get: () => undefined,
    agents: { list: () => [] },
    sessionController: { create: async () => { throw new Error("Unexpected session creation") }, resolveAgent: async () => ({ agent: agent.agent }) },
    workspaceRegistry: { list: () => [] },
    webServer: { register: () => () => {} },
    on(event, callback) { if (event === "agent/created") attach = callback },
  }
  installDirect(host, bureau.storage, createMemberAttachment(host, bureau.storage), () => {})
  await attach({ agent: agent.agent })
  const first = await agent.prompt()
  expect(first).toContain("单聊")
  expect(first).toMatch(/final text.*directly.*user/i)
  expect(first).toMatch(/not.*show.*messages/i)
  expect(first).toMatch(/do not use (?:a |the )?question cards?/i)
  expect(first).not.toMatch(/\b(?:bureau_\w+|ask_user_question)\b/)

  await coordinatorLabels(bureau.storage).update(() => ({ direct: "Private Chat", employee: "Specialist", room: "Project Hub" }))
  await directory.setEmployees([{ id: employeeId, persona: "Explain decisions plainly." }])
  const next = await agent.prompt()
  for (const term of ["Private Chat", "Specialist", "Project Hub", "Explain decisions plainly."]) expect(next).toContain(term)
  expect(next).not.toContain("单聊")
  expect(next).toMatch(/final text.*directly.*user/i)
  expect(next).not.toMatch(/\b(?:bureau_\w+|ask_user_question)\b/)
})

it("returns a warning for a missing owner or failed followup without losing either message", async () => {
  const { rooms, room, owner, agents } = await fixture()
  agents.delete("owner")
  expect(await rooms.postUserMessage(room.id, { content: "One" })).toMatchObject({ seq: 1, notified: [],
    warnings: [{ target: "coordinator", code: "wake_failed" }] })
  expect((await rooms.details(room.id)).wakeWarnings).toEqual([{ target: "coordinator", code: "wake_failed" }])
  agents.set("owner", owner)
  vi.mocked(owner.agent.followup).mockImplementation(() => { throw new Error("delivery failed") })
  expect(await rooms.postUserMessage(room.id, { content: "Two" })).toMatchObject({ seq: 2, notified: [],
    warnings: [{ target: "coordinator", code: "wake_failed" }] })
  expect((await rooms.readMessages(room.id, {})).messages.map(item => item.content)).toEqual(["One", "Two"])
})

it.each(["idle", "turn/end"] as const)("recovers an original failed owner wake on %s and clears its warning only after confirmation", async event => {
  const { bureau, room, owner, direct, create, resolve, flush, idle, turnEnd, onChange } = await fixture()
  const rooms = await bureau.rooms()
  const send = (content: string) => rooms.queueUserMessage(room.id, { content })
  let fail!: (result: { error: Error }) => void
  resolve.mockReturnValueOnce(new Promise(resolve => { fail = resolve }))
  expect(await send("Still unread")).toEqual({ seq: 1, messageId: expect.any(String) })
  expect((await rooms.details(room.id)).wakeWarnings).toBeUndefined()
  onChange.mockClear()
  fail({ error: new Error("owner missing") })
  const warning = [{ target: "coordinator", code: "wake_failed" }]
  await vi.waitFor(async () => expect((await rooms.details(room.id)).wakeWarnings).toEqual(warning))
  expect(onChange).toHaveBeenCalledWith(room.id)
  expect((await rooms.readMessages(room.id, {})).messages).toMatchObject([{ seq: 1, content: "Still unread" }])
  expect(create).not.toHaveBeenCalled()

  let confirm!: (durable: boolean) => void
  flush.mockReturnValueOnce(new Promise(resolve => { confirm = resolve }))
  onChange.mockClear()
  resolve.mockClear()
  idle(direct.agent)
  await new Promise(resolve => setImmediate(resolve))
  expect(resolve).not.toHaveBeenCalled()
  if (event === "idle") idle(owner.agent)
  else turnEnd(owner.agent)
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(1))
  expect((await rooms.details(room.id)).wakeWarnings).toEqual(warning)
  expect(onChange).not.toHaveBeenCalled()
  confirm(true)
  await vi.waitFor(async () => expect((await rooms.details(room.id)).wakeWarnings).toBeUndefined())
  expect(onChange).toHaveBeenCalledWith(room.id)
  idle(owner.agent)
  turnEnd(owner.agent)
  expect((await rooms.readRoom(owner.agent.id, room.id, {})).messages).toMatchObject([{ seq: 1, content: "Still unread" }])
  await new Promise(resolve => setImmediate(resolve))
  expect(owner.agent.followup).toHaveBeenCalledTimes(1)
  expect(create).not.toHaveBeenCalled()
})

it("keeps a pending owner wake when the resolved agent is disposed before delivery", async () => {
  const { rooms, room, owner, resolve, listeners, restart } = await fixture()
  resolve.mockImplementationOnce(async () => {
    await listeners["agent/disposed"]?.({ agent: owner.agent })
    return { agent: owner.agent }
  })
  expect(await rooms.queueUserMessage(room.id, { content: "Still pending" }))
    .toEqual({ seq: 1, messageId: expect.any(String) })
  await vi.waitFor(async () => expect((await rooms.details(room.id)).wakeWarnings)
    .toEqual([{ target: "coordinator", code: "wake_failed" }]))
  expect(owner.agent.followup).not.toHaveBeenCalled()
  const reopened = restart()
  await vi.waitFor(async () => expect((await reopened.details(room.id)).wakeWarnings).toBeUndefined())
  expect(owner.agent.followup).toHaveBeenCalledTimes(1)
  expect((await reopened.readRoom(owner.agent.id, room.id, {})).messages)
    .toMatchObject([{ seq: 1, content: "Still pending" }])
})

it("merges three busy mentions and lets the next turn read every unread message", async () => {
  const { rooms, room, employeeId, agents, create, idle } = await fixture()
  const ping = (content: string) => rooms.postUserMessage(room.id, { content, mentions: [employeeId] })
  await ping("initial")
  const id = create.mock.calls[0]![0].sessionId
  const { agent } = agents.get(id)!
  expect((await rooms.readRoom(id, room.id, {})).messages.map(m => m.content)).toEqual(["initial"])
  agent.status = "running"
  for (const content of ["one", "two", "three"]) expect((await ping(content)).notified).toEqual([employeeId])
  expect(agent.followup).toHaveBeenCalledTimes(1)
  idle(agent)
  await vi.waitFor(() => expect(agent.followup).toHaveBeenCalledTimes(2))
  expect((await rooms.readRoom(id, room.id, {})).messages.map(m => m.content)).toEqual(["one", "two", "three"])
})

it("does not wake an archived task after restart, and a new mention wakes the restored task", async () => {
  const { rooms, room, employeeId, agents, create, owner, restart } = await fixture()
  const ping = (content: string) => rooms.postUserMessage(room.id, { content, mentions: [employeeId] })
  await ping("initial")
  const id = create.mock.calls[0]![0].sessionId
  const { agent } = agents.get(id)!
  agent.status = "running"
  await ping("pending before archive")
  await rooms.archive(room.id)
  expect(agent.status).toBe("running")
  const reopened = restart()
  await expect(reopened.sendMessage(owner.agent.id, room.id, { content: "no wake", mentions: [employeeId] }))
    .rejects.toMatchObject({ code: "room_archived" })
  await new Promise(resolve => setImmediate(resolve))
  expect(agent.followup).toHaveBeenCalledTimes(1)
  expect((await reopened.details(room.id)).room.archived).toBe(true)
  expect((await reopened.readRoom(id, room.id, {})).messages.map(item => item.content)).toEqual(["initial", "pending before archive"])
  agent.status = "idle"
  await reopened.restore(room.id)
  await reopened.recoverWake(room.id, employeeId)
  expect(agent.followup).toHaveBeenCalledTimes(1)
  await reopened.postUserMessage(room.id, { content: "new mention", mentions: [employeeId] })
  expect(agent.followup).toHaveBeenCalledTimes(2)
  expect(create).toHaveBeenCalledOnce()
  expect((await reopened.readRoom(id, room.id, {})).messages.map(item => item.content)).toEqual(["new mention"])
})

it("does not grant a removed task session access or replay its pending wake after restart", async () => {
  const { bureau, rooms, room, employeeId, agents, owner, restart } = await fixture()
  const mention = (content: string) => ({ content, mentions: [employeeId] })
  await rooms.postUserMessage(room.id, mention("Start work"))
  const [active] = await bureau.employeeTaskSessions(employeeId)
  const oldId = active!.sessionId!
  const { agent: old } = agents.get(oldId)!
  await expect(rooms.readRoom(oldId, room.id, {})).resolves.toMatchObject({ messages: [{ content: "Start work" }] })
  expect(old.followup).toHaveBeenCalledTimes(1)

  old.status = "running"
  await expect(rooms.postUserMessage(room.id, mention("Pending before removal")))
    .resolves.toMatchObject({ notified: [employeeId] })
  expect(old.followup).toHaveBeenCalledTimes(1)
  await rooms.removeEmployee(employeeId)

  // A pending coordinator wake is a positive control for restart recovery.
  owner.agent.status = "running"
  await rooms.postUserMessage(room.id, { content: "Pending for the coordinator" })
  expect(owner.agent.followup).not.toHaveBeenCalled()
  owner.agent.status = "idle"
  old.status = "idle"
  restart()
  const reopened = await bureau.rooms()
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(1))
  await expect(bureau.employeeTaskSessions(employeeId)).resolves.toMatchObject([{ roomId: room.id, sessionId: oldId, former: true }])
  await expect(reopened.readRoom(oldId, room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(reopened.sendMessage(oldId, room.id, { content: "Should not be sent" })).rejects.toMatchObject({ code: "unknown_caller" })
  expect(old.followup).toHaveBeenCalledTimes(1)

  await reopened.addParticipants(owner.agent.id, room.id, [employeeId])
  await expect(reopened.postUserMessage(room.id, mention("New assignment"))).resolves.toMatchObject({ notified: [employeeId] })
  const [replacement] = await bureau.employeeTaskSessions(employeeId)
  expect(replacement!.sessionId).toEqual(expect.any(String))
  expect(replacement!.sessionId).not.toBe(oldId)
  expect(agents.get(replacement!.sessionId!)!.agent.followup).toHaveBeenCalledTimes(1)
  expect(old.followup).toHaveBeenCalledTimes(1)
  await expect(reopened.readRoom(oldId, room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
})

it("recovers an unloaded task from its binding without replaying its confirmed wake", async () => {
  const { rooms, room, employeeId, agents, create, resolve, restart } = await fixture()
  const ping = (content: string) => rooms.postUserMessage(room.id, { content, mentions: [employeeId] })
  await ping("already confirmed")
  const id = create.mock.calls[0]![0].sessionId
  const { agent } = agents.get(id)!
  await rooms.readRoom(id, room.id, {})
  agent.status = "running"
  await ping("still pending")
  expect(agent.followup).toHaveBeenCalledTimes(1)
  agents.delete(id)
  const cold = nativeAgent(id, "/one")
  resolve.mockImplementationOnce(async requested => {
    expect(requested).toBe(id)
    agents.set(id, cold)
    return { agent: cold.agent }
  })
  const reopened = restart()
  await vi.waitFor(() => expect(cold.agent.followup).toHaveBeenCalledTimes(1))
  expect(create).toHaveBeenCalledTimes(1)
  expect(cold.tools.has("bureau_read_room")).toBe(true)
  expect((await reopened.readRoom(id, room.id, {})).messages.map(m => m.content)).toEqual(["still pending"])
  resolve.mockClear()
  restart()
  await new Promise(resolve => setTimeout(resolve, 30))
  expect(resolve).not.toHaveBeenCalled()
  expect(cold.agent.followup).toHaveBeenCalledTimes(1)
})

it("replaces a missing task in its original workspace and resumes from its unread messages", async () => {
  const { rooms, room, employeeId, agents, create, listeners } = await fixture()
  const ping = (content: string) => rooms.postUserMessage(room.id, { content, mentions: [employeeId] })
  await ping("already read")
  const oldId = create.mock.calls[0]![0].sessionId
  const old = agents.get(oldId)!
  await rooms.readRoom(oldId, room.id, {})
  old.agent.status = "running"
  await ping("pending before deletion")
  await listeners["agent/disposed"]?.({ agent: old.agent })
  agents.delete(oldId)

  expect(await ping("trigger recovery")).toMatchObject({ notified: [employeeId] })
  expect(create.mock.calls.map(([input]) => input.workspaceId)).toEqual(["one", "one"])
  const newId = create.mock.calls[1]![0].sessionId
  expect(newId).not.toBe(oldId)
  const task = agents.get(newId)!
  expect(task.agent.followup).toHaveBeenCalledTimes(1)
  expect(await task.prompt()).toContain(room.id)
  expect(task.check("ask_user_question")).toBe("UNKNOWN_TOOL")
  expect(task.check("mcp__unassigned__tool")).toBe("unknown_mcp")
  const unread = JSON.parse(await task.tools.get("bureau_read_room")!.execute({ roomId: room.id }, { agent: task.agent }))
  expect(unread.messages.map((message: { content: string }) => message.content)).toEqual(["pending before deletion", "trigger recovery"])
  await expect(rooms.readRoom(oldId, room.id, {})).rejects.toMatchObject({ code: "unknown_caller" })
})

it.each(["create", "publish binding"] as const)("keeps the receipt and claimed wake through failed recreation (%s), then clears the warning on confirmed retry", async failure => {
  const { rooms, room, employeeId, owner, agents, create, flush, restart, listeners, failNextBindingWrite } = await fixture()
  const send = (content: string) => rooms.queueUserMessage(room.id, { content, mentions: [employeeId] })
  await send("already read")
  await vi.waitFor(() => expect(flush).toHaveBeenCalledTimes(1))
  const oldId = create.mock.calls[0]![0].sessionId
  const old = agents.get(oldId)!
  await rooms.readRoom(oldId, room.id, {})
  // The claim exists, but the inbox receipt could not be confirmed before deletion.
  flush.mockRejectedValueOnce(new Error("checkpoint unavailable"))
  const receipt = await send("not yet read")
  expect(receipt).toEqual({ seq: 2, messageId: expect.any(String) })
  await vi.waitFor(async () => expect((await rooms.details(room.id)).wakeWarnings).toEqual([{ target: employeeId, code: "wake_failed" }]))
  const pendingId = vi.mocked(old.agent.followup).mock.calls[1]![0].id
  await listeners["agent/disposed"]?.({ agent: old.agent })
  agents.delete(oldId)

  if (failure === "create") create.mockRejectedValueOnce(new Error("cannot create now"))
  else failNextBindingWrite()
  const unavailable = restart()
  await vi.waitFor(async () => expect((await unavailable.details(room.id)).wakeWarnings).toEqual([{ target: employeeId, code: "session_unavailable" }]))
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(1))
  expect((await unavailable.readMessages(room.id, {})).messages).toMatchObject([
    { kind: "text", content: "already read" }, { kind: "text", content: "not yet read", id: receipt.messageId, seq: receipt.seq },
    { kind: "error", senderKind: "system", content: "Lin：无法打开成员的任务会话。" },
  ])
  expect(receipt).toEqual({ seq: 2, messageId: expect.any(String) })

  const reopened = restart()
  await vi.waitFor(async () => expect((await reopened.details(room.id)).wakeWarnings).toBeUndefined())
  const newId = create.mock.calls[2]![0].sessionId
  expect(agents.get(newId)!.agent.followup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: pendingId }))
  expect((await reopened.readRoom(newId, room.id, {})).messages.map(message => message.content))
    .toEqual(["not yet read", "Lin：无法打开成员的任务会话。"])
})

it.each(["corrupt log", "invalid surface replay", "reversed surface range", "unrelated replay failure", "transient read", "host error", "setup error"] as const)("replaces a task only when native loss is confirmed: %s", async failure => {
  const { rooms, room, employeeId, owner, agents, create, resolve, readNative, listeners } = await fixture()
  const ping = (content: string) => rooms.postUserMessage(room.id, { content, mentions: [employeeId] })
  await ping("already read")
  const oldId = create.mock.calls[0]![0].sessionId
  await rooms.readRoom(oldId, room.id, {})
  const resumed = nativeAgent(oldId, "/one")
  agents.set(oldId, resumed)
  const section = resumed.agent.ctx.systemPrompt.section
  if (failure === "setup error") {
    resumed.agent.ctx.systemPrompt.section = options => {
      if (options.name === "bureau_task") throw new Error("temporary prompt setup failure")
      return section(options)
    }
    await expect(listeners["agent/created"]?.({ agent: resumed.agent })).resolves.toBeUndefined()
  } else {
    resolve.mockResolvedValueOnce({ error: { code: "gateway/internal" } })
  }
  if (failure === "unrelated replay failure")
    readNative.mockRejectedValueOnce(new Error('invalid seed event at index 2: session event "plugin:example" requires a message projection; load its owning plugin or supply its projection definition'))
  if (failure === "transient read") readNative.mockRejectedValueOnce(new Error("temporary read failure"))
  if (failure === "corrupt log" || failure === "invalid surface replay" || failure === "reversed surface range") {
    readNative.mockRejectedValueOnce(failure === "corrupt log" ? { code: "SESSION_QUERY_CORRUPT_SESSION" }
      : failure === "invalid surface replay" ? new Error("invalid seed event at index 2: surface replace: start seq 1 not found in surface")
      : new Error("invalid seed event at index 3: surface replace: start seq 2 (index 1) is after end seq 1 (index 0)"))
    expect(await ping("still unread")).toMatchObject({ notified: [employeeId] })
    expect(create).toHaveBeenCalledTimes(2)
    expect((await rooms.readRoom(create.mock.calls[1]![0].sessionId, room.id, {})).messages.map(message => message.content)).toEqual(["still unread"])
    return
  }
  expect(await ping("still unread")).toMatchObject({ warnings: [{ target: employeeId, code: "session_unavailable" }] })
  expect(create).toHaveBeenCalledTimes(1)
  expect(resumed.agent.followup).not.toHaveBeenCalled()
  expect((await rooms.details(room.id)).wakeWarnings).toEqual([{ target: employeeId, code: "session_unavailable" }])
  await vi.waitFor(() => expect(owner.agent.followup).toHaveBeenCalledTimes(1))
  resumed.agent.ctx.systemPrompt.section = section
  expect(await ping("retry")).toMatchObject({ notified: [employeeId] })
  expect(create).toHaveBeenCalledTimes(1)
  expect(resumed.agent.followup).toHaveBeenCalledTimes(1)
  expect((await rooms.details(room.id)).wakeWarnings).toBeUndefined()
  expect((await rooms.readRoom(oldId, room.id, {})).messages.filter(message => message.kind === "text").map(message => message.content))
    .toEqual(["still unread", "retry"])
})

it.each(["archive", "remove member"] as const)("does not bind or wake a replacement if the room changes during creation: %s", async change => {
  const { bureau, rooms, room, employeeId, agents, create, owner } = await fixture()
  const ping = () => rooms.postUserMessage(room.id, { content: "Dispatch", mentions: [employeeId] })
  await ping()
  agents.delete(create.mock.calls[0]![0].sessionId)
  const originalCreate = create.getMockImplementation()!
  create.mockImplementationOnce(async input => {
    const result = await originalCreate(input)
    if (change === "archive") await rooms.archive(room.id)
    else await (await bureau.directory()).execute({ action: "employee.delete", id: employeeId, confirmed: true })
    return result
  })

  const outcome = await ping()
  expect(outcome.notified).toEqual([])
  expect(outcome.warnings).toBeUndefined()
  const replacement = agents.get(create.mock.calls[1]![0].sessionId)!
  expect(replacement.agent.followup).not.toHaveBeenCalled()
  expect(replacement.tools.size).toBe(0)
  expect(owner.agent.followup).not.toHaveBeenCalled()
  expect((await rooms.readMessages(room.id, {})).messages.map(message => message.content)).toEqual(["Dispatch", "Dispatch"])
})

it("uses the native inbox receipt after a flush failure instead of sending the same batch again", async () => {
  const { rooms, room, owner, flush, restart } = await fixture()
  flush.mockRejectedValueOnce(new Error("checkpoint unavailable"))
  expect(await rooms.postUserMessage(room.id, { content: "Persist me" })).toMatchObject({ seq: 1,
    warnings: [{ target: "coordinator", code: "wake_failed" }] })
  expect(owner.agent.followup).toHaveBeenCalledTimes(1)
  const reopened = restart()
  await vi.waitFor(() => expect(flush).toHaveBeenCalledTimes(2))
  expect(owner.agent.followup).toHaveBeenCalledTimes(1)
  expect((await reopened.readRoom(owner.agent.id, room.id, {})).messages.map(m => m.content)).toEqual(["Persist me"])
})


it("lists skill names with their descriptions in the coordinator toolset", async () => {
  const { bureau, owner } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  const result = await owner.tools.get("bureau_toolset")!.execute({}, { agent: owner.agent })
  expect(JSON.parse(result).skills).toEqual([{ name: "review", description: "Review a change" }])
})

it("keeps other toolset catalogs available when the workspace source fails", async () => {
  const { bureau, owner, listWorkspaces } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  listWorkspaces.mockRejectedValueOnce(new Error("internal workspace source failure"))
  const result = await owner.tools.get("bureau_toolset")!.execute({}, { agent: owner.agent })
  expect(JSON.parse(result)).toMatchObject({
    workspaces: [], warnings: ["workspaces"],
    departments: expect.arrayContaining([expect.objectContaining({ id: "product" })]),
    skills: [{ name: "review", description: "Review a change" }], mcpServers: [{ name: "tracker" }],
  })
  expect(result).not.toContain("internal workspace source failure")
})

it("tells the coordinator which employee directory input to correct without exposing a stack", async () => {
  const { bureau, owner } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  const run = async (name: string, args: unknown) => {
    const result = await owner.tools.get(name)!.execute(args, { agent: owner.agent })
    const error = JSON.parse(result)
    expect(error).not.toHaveProperty("stack")
    expect(error.field).toEqual(expect.any(String))
    expect(error.message).toEqual(expect.stringContaining(error.field))
    return error
  }
  for (const [input, code, field, value] of [
    [{ name: "  " }, "invalid_name", "name", undefined],
    [{ name: "LIN" }, "duplicate_employee_name", "name", "LIN"],
    [{ id: "missing-employee" }, "unknown_employee", "id", "missing-employee"],
    [{ name: "New", skills: ["wrong-skill"] }, "unknown_skill", "skills", "wrong-skill"],
    [{ name: "New", mcp: ["wrong-server"] }, "unknown_mcp", "mcp", "wrong-server"],
    [{ name: "New", departmentIds: ["wrong-department"] }, "unknown_department", "departmentIds", "wrong-department"],
    [{ name: "New", disabled: "no" }, "invalid_input", "disabled", undefined],
  ] as const) {
    expect(await run("bureau_set_employees", { employees: [input] })).toMatchObject({ code, field, ...(value && { value }) })
  }
  expect(await run("bureau_list_employees", { departmentId: "wrong-department" })).toMatchObject({
    code: "unknown_department", field: "departmentId", value: "wrong-department",
  })
})

it("filters coordinator employee listings by department and hides disabled employees by default", async () => {
  const { bureau, owner } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  const run = async (name: string, args: unknown) => JSON.parse(await owner.tools.get(name)!.execute(args, { agent: owner.agent }))
  await run("bureau_set_employees", { employees: [
    { name: "Product member", departmentIds: ["product"] },
    { name: "Disabled product member", departmentIds: ["product"], disabled: true },
    { name: "Unassigned member" },
  ] })

  const list = () => run("bureau_list_employees", { departmentId: "product" })
  expect((await list()).employees.map(({ name }: { name: string }) => name)).toEqual(["Product member"])
  const { employees } = await run("bureau_list_employees", { departmentId: "product", includeDisabled: true })
  expect(employees.map(({ name }: { name: string }) => name).sort()).toEqual(["Disabled product member", "Product member"])
})

it("keeps the AI tool invalid_input code and explains how to shorten an oversized room message", async () => {
  const { bureau, owner, room } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  const result = await owner.tools.get("bureau_send_message")!.execute({
    roomId: room.id, content: "x".repeat(32_001),
  }, { agent: owner.agent })
  expect(JSON.parse(result)).toEqual({
    code: "invalid_input", message: "Room messages cannot exceed 32000 characters.",
  })
})

it("rejects cross-room reads and writes from task sessions and non-owning coordinators", async () => {
  const { bureau, rooms, room, employeeId, owner, agents, create } = await fixture()
  const otherOwner = nativeAgent("other-owner", "/two")
  await coordinatorBindings(bureau.storage).update(current => [...current, {
    kind: "coordinator", sessionId: otherOwner.agent.id, workspace: { path: "/two", name: "Two" }, preset: "default", createdAt: 2,
  }])
  cleanup.push(installRoomTools(owner.agent, bureau))
  cleanup.push(installRoomTools(otherOwner.agent, bureau))
  const result = await otherOwner.tools.get("bureau_create_room")!.execute({
    title: "Private", workspacePath: "/two", participantIds: [employeeId],
  }, { agent: otherOwner.agent })
  const { roomId } = JSON.parse(result)
  expect(roomId).toEqual(expect.any(String))
  await rooms.postUserMessage(room.id, { content: "Dispatch", mentions: [employeeId] })
  const task = agents.get(create.mock.calls[0]![0].sessionId)!

  for (const [caller, code] of [[task, "not_participant"], [owner, "forbidden"]] as const) {
    const read = await caller.tools.get("bureau_read_room")!.execute({ roomId }, { agent: caller.agent })
    const send = await caller.tools.get("bureau_send_message")!.execute({ roomId, content: "Blocked" }, { agent: caller.agent })
    expect(JSON.parse(read)).toMatchObject({ code })
    expect(JSON.parse(send)).toMatchObject({ code })
  }
  const read = await otherOwner.tools.get("bureau_read_room")!.execute({ roomId }, { agent: otherOwner.agent })
  expect(JSON.parse(read)).toMatchObject({ messages: [] })
})

it("tells the coordinator which create_room field to correct and which workspaces it may choose", async () => {
  const { bureau, owner } = await fixture()
  cleanup.push(installRoomTools(owner.agent, bureau))
  const run = async (name: string, args: unknown) => JSON.parse(await owner.tools.get(name)!.execute(args, { agent: owner.agent }))
  const create = (args: unknown) => run("bureau_create_room", args)

  // Argument shapes an AI caller actually tried when it could not see the schema.
  for (const args of [
    { name: "Room", workspace: "/one" }, { name: "Room", workspace: { path: "/one" } }, { name: "Room", path: "/one" },
    { name: "Room", cwd: "/one" }, { name: "Room", workspaceId: "/one" }, { name: "x" }, {},
  ]) {
    const error = await create(args)
    expect(error).toMatchObject({ code: "invalid_input", field: "title" })
    expect(error.message).toContain("title, workspacePath")
  }
  const misnamed = await create({ title: "Room", workspace: "/one" })
  expect(misnamed).toMatchObject({ code: "invalid_input", field: "workspacePath" })
  expect(misnamed.message).toMatch(/Unknown fields: workspace\./)
  expect(await create({ title: "Room", workspacePath: "/one", name: "Room" })).toMatchObject({ code: "invalid_input", field: "name" })
  expect(await create({ title: "Room", workspacePath: 1 })).toMatchObject({ code: "invalid_input", field: "workspacePath" })

  expect(await create({ title: "Room", workspacePath: "/elsewhere" })).toMatchObject({
    code: "invalid_workspace", field: "workspacePath", value: "/elsewhere", options: ["/one", "/two"],
  })
  expect(await create({ title: "Room", workspacePath: "/one" })).toMatchObject({ roomId: expect.any(String), workspacePath: "/one" })

  const flat = await run("bureau_set_employees", { name: "Flat" })
  expect(flat).toMatchObject({ code: "invalid_input", field: "employees" })
  expect(flat.message).toMatch(/Unknown fields: name\./)
})
