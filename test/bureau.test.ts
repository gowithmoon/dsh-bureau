import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { once } from "node:events"
import { expect, test, vi } from "vitest"
import { createBureau } from "../src/host/bureau.js"
import type { BureauStorageDomain } from "../src/host/bureau-storage.js"
import { apply } from "../src/host/index.js"
import { openRoomMessages } from "../src/host/room-messages.js"
import { roomsPath, sessionProgressPath } from "../src/shared/rooms.js"
import { memoryCapabilities } from "./memory-capabilities.js"

test("Bureau reports whether its domain storage is ready", async () => {
  const bureau = createBureau(memoryCapabilities())
  await expect(bureau.status()).resolves.toEqual({ ready: true })
  const unavailable = createBureau(memoryCapabilities({ storageReady: false }))
  await expect(unavailable.status()).resolves.toEqual({ ready: false })
})

type Host = Parameters<typeof apply>[0]
type Domain = Awaited<ReturnType<BureauStorageDomain["open"]>>

async function boot(run: (bureau: ReturnType<typeof createBureau>, tables: Map<string, Map<string, unknown>>, home: string,
  restart: () => Promise<ReturnType<typeof createBureau>>) => Promise<void>,
  seed: (tables: Map<string, Map<string, unknown>>, home: string) => void | Promise<void>, install?: Host["inject"]) {
  const home = await mkdtemp(join(tmpdir(), "bureau-startup-"))
  const tables = new Map<string, Map<string, unknown>>()
  const dispose: (() => void | Promise<void>)[] = []
  const storage: BureauStorageDomain = { async open() {
    return { async close() {}, table(name) {
      const rows = tables.get(name) ?? new Map<string, unknown>()
      tables.set(name, rows)
      return { entries: () => rows.entries(), get: key => rows.get(key),
        async put(key, value) { rows.set(key, value) }, async delete(key) { return rows.delete(key) } }
    } } satisfies Domain
  } }
  function start() {
    let bureau!: ReturnType<typeof createBureau>
    apply({ profileContext: { home }, provide: (_name, value) => { bureau = value },
      effect: acquire => { dispose.push(acquire()) }, inject: install ?? (() => {}), get(name) { return name === "storageDomain" ? storage : undefined },
    } satisfies Host)
    return bureau
  }
  async function stop() { for (const release of dispose.splice(0).reverse()) await release() }
  try {
    await seed(tables, home)
    await run(start(), tables, home, async () => { await stop(); return start() })
  } finally {
    await stop()
    await rm(home, { recursive: true, force: true })
  }
}

test("Bureau saves one coordinator persona for the next prompt and can restore it after reopening", async () => {
  await boot(async (bureau, _tables, _home, restart) => {
    const persona = await bureau.coordinatorPersona()
    const initial = await persona.read()
    expect(initial.isDefault).toBe(true)
    const defaultPrompt = await persona.renderPrompt()
    const text = "Lead with a plan for {employee}."
    await expect(persona.save(text)).resolves.toEqual({ text, isDefault: false, defaultText: initial.defaultText })
    await expect(persona.renderPrompt()).resolves.toContain('Lead with a plan for "Colleague".')

    const reopened = await (await restart()).coordinatorPersona()
    await expect(reopened.read()).resolves.toMatchObject({ text, isDefault: false })
    await expect(reopened.reset()).resolves.toEqual(initial)
    await expect(reopened.renderPrompt()).resolves.toBe(defaultPrompt)
  }, tables => { tables.set("state", new Map([["labels", { version: 1, value: { employee: "Colleague" } }]])) })
})

test("Bureau rejects an unsupported domain record at startup before directory seeding", async () => {
  await boot(async (bureau, tables) => {
    await expect(bureau.status()).resolves.toEqual({ ready: false, code: "storage_incompatible" })
    await expect(bureau.directory()).rejects.toMatchObject({ code: "storage_incompatible" })
    expect(tables.get("departments")?.size ?? 0).toBe(0)
  }, tables => { tables.set("progress", new Map([["room", { version: 999, value: {} }]])) })
})

test("reload restores the coordinator role on an already open native conversation and releases it again", async () => {
  const release = vi.fn()
  const register = vi.fn(() => release)
  const section = vi.fn(() => release)
  const ctx = { tools: { register }, systemPrompt: { section }, on: () => release }
  const agent = { id: "owner", ctx, session: { header: { id: "owner", cwd: "/workspace" } } }
  const cleanup: (() => void)[] = []
  const inject = ((deps: string[], setup: (value: unknown) => void) => {
    if (!deps.includes("sessionQuery")) return
    setup({ agents: { list: () => [agent] }, effect: (acquire: () => () => void) => { cleanup.push(acquire()) }, on() {}, inject() {} })
  }) as Host["inject"]
  await boot(async bureau => {
    await expect(bureau.status()).resolves.toEqual({ ready: true })
    await vi.waitFor(() => expect(section).toHaveBeenCalledWith(expect.objectContaining({ name: "bureau_coordinator" })))
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ name: "bureau_read_room" }))
    for (const dispose of cleanup) dispose()
    expect(release).toHaveBeenCalled()
  }, tables => { tables.set("state", new Map([["coordinator-bindings", { version: 1,
    value: [{ kind: "coordinator", sessionId: "owner", preset: "default", createdAt: 1,
      workspace: { path: "/workspace", name: "Workspace" } }] }]])) }, inject)
})

test.each([999, 0])("Bureau rejects an existing foreign SQLite database at version %s without initializing it", async version => {
  await boot(async (bureau, tables, home) => {
    await expect(bureau.status()).resolves.toEqual({ ready: false, code: "storage_incompatible" })
    await expect(bureau.directory()).rejects.toMatchObject({ code: "storage_incompatible" })
    expect(tables.get("departments")?.size ?? 0).toBe(0)
    const db = new DatabaseSync(join(home, "data", "bureau", "messages.db"), { readOnly: true })
    try {
      expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(version)
      expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all())
        .toEqual([{ name: "foreign_data" }])
    } finally { db.close() }
  }, async (_tables, home) => {
    const path = join(home, "data", "bureau")
    await mkdir(path, { recursive: true })
    const db = new DatabaseSync(join(path, "messages.db"))
    try { db.exec(`CREATE TABLE foreign_data (value TEXT); PRAGMA user_version = ${version}`) }
    finally { db.close() }
  })
})

test("Bureau unbinds orphan task and direct sessions while retaining valid room work", async () => {
  await boot(async (bureau, tables) => {
    await expect(bureau.status()).resolves.toEqual({ ready: true })
    const rooms = await bureau.rooms()
    await expect(rooms.taskSession("active-task")).resolves.toMatchObject({ employeeId: "member", roomId: "room" })
    await expect(rooms.taskSession("deleted-member-task")).resolves.toBeUndefined()
    await expect(rooms.taskSession("deleted-room-task")).resolves.toBeUndefined()
    expect(rooms.wasMember("deleted-member-task")).toBe(true)
    expect(rooms.wasMember("deleted-room-task")).toBe(true)
    expect(rooms.wasMember("deleted-direct")).toBe(true)
    expect(await (await bureau.storage()).state("direct-bindings").get()).toMatchObject({ value: [{ sessionId: "active-direct" }] })
    expect(tables.get("room_sessions")?.size).toBe(1)
    await expect(rooms.details("room")).resolves.toMatchObject({ progress: { steps: [{ title: "Continue", status: "running" }] } })
    await expect(rooms.readRoom("active-task", "room", {})).resolves.toMatchObject({ messages: [{ seq: 2, content: "Unread" }] })
    await expect(rooms.readMessages("room", {})).resolves.toMatchObject({ messages: [{ seq: 1, content: "Read" }, { seq: 2, content: "Unread" }] })
  }, (tables, home) => seedWork(tables, home))
})

test("reopens removed participation with its last bound session, without inferring rows from legacy markers", async () => {
  await boot(async (bureau, _tables, _home, restart) => {
    const rooms = await bureau.rooms()
    // The domain seam retains the member; the production directory action also deletes them.
    await rooms.removeEmployee("member")
    await rooms.removeEmployee("member")
    const reopened = await restart()
    await expect(reopened.employeeTaskSessions("member")).resolves.toEqual([
      { roomId: "room", title: "Work", archived: false, sessionId: "active-task", current: { title: "Continue", status: "running" }, former: true },
    ])
    await expect(reopened.sessionRoles()).resolves.toMatchObject({ roles: { "active-task": { kind: "employee" }, "legacy-task": { kind: "employee" } } })
    expect((await reopened.sessionRoles()).roles["active-task"]).toEqual({ kind: "employee" })
    await expect((await reopened.rooms()).readRoom("active-task", "room", {})).rejects.toMatchObject({ code: "unknown_caller" })
  }, async (tables, home) => {
    await seedWork(tables, home)
    tables.set("former_member_sessions", new Map([["legacy-task", { version: 1, value: true }]]))
    const rooms = tables.get("rooms")!
    const work = rooms.get("room") as { version: number; value: object }
    rooms.set("legacy-room", { version: 1, value: { ...work.value, id: "legacy-room", participantIds: [] } })
  })
})

test("only owners can read sidebar roles, including active and former member sessions", async () => {
  const server = createServer()
  const inject = ((deps: string[], setup: (value: unknown) => void) => {
    if (deps.length !== 1 || deps[0] !== "webServer") return
    setup({ effect: (acquire: () => unknown) => acquire(), webServer: {
      register(route: { path: string; auth: string; handler: Parameters<typeof createServer>[0] }) {
        if (route.path !== "/api/bureau/session-roles") return
        expect(route.auth).toBe("required")
        server.on("request", (req, res) => {
          const kind = req.headers["x-test-peer"]
          void (route.handler as Function)(req, res, kind ? { principal: { kind } } : undefined)
        })
      },
    } })
  }) as Host["inject"]
  await boot(async () => {
    expect(server.listenerCount("request")).toBe(1)
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address() as { port: number }
    const read = (kind?: string) => fetch(`http://127.0.0.1:${address.port}/api/bureau/session-roles`, {
      headers: kind ? { "x-test-peer": kind } : {},
    })
    try {
      expect((await read()).status).toBe(403)
      expect((await read("guest")).status).toBe(403)
      const response = await read("owner")
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ labels: { coordinator: "统筹" }, roles: {
        owner: { kind: "coordinator" },
        "active-task": { kind: "employee", name: "Member" },
        "active-direct": { kind: "employee", name: "Member" },
        "deleted-member-task": { kind: "employee" },
        "deleted-room-task": { kind: "employee" },
        "deleted-direct": { kind: "employee" },
        "replaced-task": { kind: "employee" },
      } })
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
  }, async (tables, home) => {
    await seedWork(tables, home)
    const state = tables.get("state")!
    state.set("coordinator-bindings", { version: 1, value: [{ kind: "coordinator", sessionId: "owner", preset: "default",
      createdAt: 1, workspace: { path: "/workspace", name: "Workspace" } }] })
    state.set("labels", { version: 1, value: { coordinator: "统筹" } })
    tables.set("former_member_sessions", new Map([["replaced-task", { version: 1, value: true }]]))
  }, inject)
})

test("serves employee task sessions only via an authenticated same-origin owner GET", async () => {
  const server = createServer()
  const path = "/api/bureau/directory/task-sessions"
  const inject = ((deps: string[], setup: (value: unknown) => void) => {
    if (deps.length !== 1 || deps[0] !== "webServer") return
    setup({ effect: (acquire: () => unknown) => acquire(), webServer: {
      register(route: { path: string; auth: string; handler: Parameters<typeof createServer>[0] }) {
        if (route.path !== path) return
        expect(route.auth).toBe("required")
        server.on("request", (req, res) => {
          const kind = req.headers["x-test-peer"]
          void (route.handler as Function)(req, res, kind ? { principal: { kind } } : undefined)
        })
      },
    } })
  }) as Host["inject"]
  await boot(async () => {
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const { port } = server.address() as { port: number }
    const request = (employeeId?: string, init?: RequestInit) => fetch(`http://127.0.0.1:${port}${path}${employeeId ? `?employeeId=${employeeId}` : ""}`, init)
    const owner = { "x-test-peer": "owner" }
    try {
      expect((await request("member")).status).toBe(403)
      expect((await request("member", { headers: { "x-test-peer": "guest" } })).status).toBe(403)
      expect((await request("member", { headers: { ...owner, "sec-fetch-site": "cross-site" } })).status).toBe(403)
      expect((await request("member", { method: "POST", headers: owner })).status).toBe(405)
      expect((await request(undefined, { headers: owner })).status).toBe(400)
      const missing = await request("deleted", { headers: owner })
      expect(missing.status).toBe(404)
      expect(await missing.json()).toEqual({ code: "unknown_employee" })
      const response = await request("member", { headers: owner })
      expect(response.status).toBe(200)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(await response.json()).toEqual([{ roomId: "room", title: "Work", archived: false, sessionId: "active-task",
        current: { title: "Continue", status: "running" } }])
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
  }, seedWork, inject)
})

async function withRoute(path: string, run: (request: (query?: string, init?: RequestInit) => Promise<Response>) => Promise<void>,
  seed: Parameters<typeof boot>[1] = seedWork, throughGateway = false) {
  type Handler = (req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }) => Promise<void>
  const server = createServer()
  const inject = ((deps: string[], setup: (value: unknown) => void) => {
    if (deps.length !== 1 || deps[0] !== "webServer") return
    setup({ effect: (acquire: () => unknown) => acquire(), webServer: {
      register(route: { path: string; auth: string; handler?: Handler }) {
        if (route.path !== path || !route.handler) return () => {}
        expect(route.auth).toBe("required")
        const handler = route.handler
        server.on("request", (req, res) => {
          const kind = req.headers["x-test-peer"]
          // Match the DSH web gateway for tests opting into its required-auth boundary.
          if (throughGateway && typeof kind !== "string") {
            res.writeHead(401).end()
            return
          }
          void handler(req, res, typeof kind === "string" ? { principal: { kind } } : undefined)
        })
        return () => {}
      },
    } })
  }) as Host["inject"]
  await boot(async () => {
    expect(server.listenerCount("request")).toBe(1)
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const { port } = server.address() as { port: number }
    try { await run((query = "", init) => fetch(`http://127.0.0.1:${port}${path}${query}`, init)) }
    finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
  }, seed, inject)
}

const ownerHeaders = { "x-test-peer": "owner", "sec-fetch-site": "same-origin" }

test("the owner can read task session progress with saved labels in the response", async () => {
  await withRoute(sessionProgressPath, async request => {
    const response = await request("?sessionId=active-task", { headers: ownerHeaders })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ kind: "task", rooms: [{ id: "room", title: "Work", progress: {
      roomId: "room", updatedAt: 1, steps: [{ title: "Continue", status: "running" }],
    } }], labels: { room: "Workstream", progress: "Milestones" } })
  }, async (tables, home) => {
    await seedWork(tables, home)
    tables.get("state")!.set("labels", { version: 1, value: { room: "Workstream", progress: "Milestones" } })
  })
})

test.each([
  // At this seam the missing DSH principal reaches Bureau's handler directly.
  ["unauthenticated", {}],
  ["guest", { ...ownerHeaders, "x-test-peer": "guest" }],
  ["cross-site owner", { ...ownerHeaders, "sec-fetch-site": "cross-site" }],
] as const)("the progress route denies a %s request", async (_name, headers) => {
  await withRoute(sessionProgressPath, async request => {
    const response = await request("?sessionId=active-task", { headers })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ code: "forbidden" })
  })
})

test("the progress route requires a session ID", async () => {
  await withRoute(sessionProgressPath, async request => {
    const response = await request(undefined, { headers: ownerHeaders })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: "invalid_input" })
  })
})

test.each([
  ["unauthenticated", {}],
  ["guest", { ...ownerHeaders, "x-test-peer": "guest" }],
] as const)("the room route denies %s reads and writes", async (_name, headers) => {
  await withRoute(roomsPath, async request => {
    const read = await request("?id=room", { headers })
    expect(read.status).toBe(403)
    expect(await read.json()).toEqual({ code: "forbidden" })

    const rename = (who: HeadersInit) => request(undefined, { method: "POST",
      headers: { ...who, "Content-Type": "application/json", "x-bureau-request": "1" },
      body: JSON.stringify({ action: "rename", roomId: "room", title: "Renamed" }),
    })
    const write = await rename(headers)
    expect(write.status).toBe(403)
    expect(await write.json()).toEqual({ code: "forbidden" })

    const ownerRead = await request("?id=room", { headers: ownerHeaders })
    expect(ownerRead.status).toBe(200)
    expect(await ownerRead.json()).toMatchObject({ room: { id: "room", title: "Work" } })
    const ownerWrite = await rename(ownerHeaders)
    expect(ownerWrite.status).toBe(200)
    expect(await ownerWrite.json()).toMatchObject({ id: "room", title: "Renamed" })
  })
})

test("only a same-origin owner can stop work through the room route, including when archived", async () => {
  await withRoute(roomsPath, async request => {
    const post = (headers: Record<string, string>, action = "stop", roomId = "room") => request(undefined, {
      method: "POST", headers: { "Content-Type": "application/json", "x-bureau-request": "1", ...headers },
      body: JSON.stringify({ action, roomId }),
    })
    expect((await post({})).status).toBe(401)
    expect((await post({ ...ownerHeaders, "x-test-peer": "guest" })).status).toBe(403)
    expect((await post({ ...ownerHeaders, "sec-fetch-site": "cross-site" })).status).toBe(403)
    expect((await post({ ...ownerHeaders, "x-bureau-request": "0" })).status).toBe(403)
    expect((await post(ownerHeaders, "stop", "missing")).status).toBe(404)
    expect((await post(ownerHeaders, "archive")).status).toBe(200)
    const response = await post(ownerHeaders)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ stopped: false, members: [{ employeeId: "member", result: "unavailable" },
      { employeeId: "deleted", result: "nothing_to_stop" }],
      coordinator: "idle", coordinatorWoken: false })
    const detail = await request("?id=room", { headers: ownerHeaders })
    expect(await detail.json()).toMatchObject({ room: { archived: true }, stoppable: false })
  }, seedWork, true)
})

async function seedWork(tables: Map<string, Map<string, unknown>>, home: string) {
  const set = (table: string, rows: Record<string, unknown>) =>
    tables.set(table, new Map(Object.entries(rows).map(([key, value]) => [key, { version: 1, value }])))
  set("employees", { member: { id: "member", name: "Member", title: "", persona: "", departmentIds: [], skills: [], mcp: [],
    disabled: false, createdAt: 1, updatedAt: 1 } })
  set("rooms", { room: { id: "room", title: "Work", ownerSessionId: "owner", workspacePath: "/workspace",
    participantIds: ["member", "deleted"], createdAt: 1, updatedAt: 1, archived: false } })
  set("room_sessions", {
    "active-task": { sessionId: "active-task", employeeId: "member", roomId: "room" },
    "deleted-member-task": { sessionId: "deleted-member-task", employeeId: "deleted", roomId: "room" },
    "deleted-room-task": { sessionId: "deleted-room-task", employeeId: "member", roomId: "deleted-room" },
  })
  set("progress", { room: { roomId: "room", updatedAt: 1, steps: [{ title: "Continue", status: "running" }] } })
  set("read_cursors", { "WyJyb29tIiwiYWN0aXZlLXRhc2siXQ": { roomId: "room", sessionId: "active-task", lastReadSeq: 1 } })
  set("state", { "direct-bindings": [
    { sessionId: "active-direct", employeeId: "member", cwd: "/workspace", preset: "default" },
    { sessionId: "deleted-direct", employeeId: "deleted", cwd: "/workspace", preset: "default" },
  ] })
  const directory = join(home, "data", "bureau")
  await mkdir(directory, { recursive: true })
  const db = openRoomMessages(join(directory, "messages.db"))
  try {
    for (const content of ["Read", "Unread"]) db.append("room", { kind: "text", senderKind: "user", content, mentions: [] })
  } finally { db.close() }
}
