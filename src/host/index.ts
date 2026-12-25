import type { IncomingMessage, ServerResponse } from "node:http"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { installCoordinator } from "./coordinator-host.js"
import { createMemberAttachment, installDirect } from "./direct-host.js"
import { directBindings, pruneDirectBindings } from "./direct.js"
import { installTaskHost } from "./task-host.js"
import { coordinatorBindings, coordinatorLabels, coordinatorPersona, createCoordinatorPersona } from "./coordinator.js"
import { createRooms } from "./rooms.js"
import { roomsHandler } from "./rooms-http.js"
import { roomEventsPath, roomsPath, sessionProgressPath } from "../shared/rooms.js"
import { createRoomEvents } from "./room-events.js"
import { openRoomMessages } from "./room-messages.js"
import { createBureau } from "./bureau.js"
import { openBureauStorage, type BureauStorageDomain } from "./bureau-storage.js"
import { createDirectory } from "./directory.js"
import { directoryHandler } from "./directory-http.js"
import { directoryPath } from "../shared/directory.js"
import { employeeTaskSessionsPath } from "../shared/employee-task-sessions.js"
import { employeeTaskSessionsHandler } from "./employee-task-sessions-http.js"
import { statusPath } from "../shared/status.js"
import { memberHistory } from "./member-history.js"
import { decodeEmployee } from "./directory-validation.js"
import { sessionRolesPath } from "../shared/session-roles.js"
import { defaultLabels } from "../shared/coordinator.js"

interface HostContext {
  effect(acquire: () => () => void | Promise<void>, label: string): unknown
  provide(name: "bureau", value: ReturnType<typeof createBureau>): unknown
  get(name: "storageDomain" | "skills" | "mcpManager" | "workspaceRegistry" | "config"): unknown
  profileContext: { home: string }
  inject(deps: ["webServer"], apply: (ctx: WebContext) => void): unknown
  inject(...args: Parameters<Parameters<typeof installCoordinator>[0]["inject"]>): unknown
  inject(...args: Parameters<Parameters<typeof installDirect>[0]["inject"]>): unknown
  inject(...args: Parameters<Parameters<typeof installTaskHost>[0]["inject"]>): unknown
}
type Route = { kind: "exact"; path: string; auth: "required" } & (
  | { resource(): Promise<Response> }
  | { handler(req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }): Promise<void> }
 )
interface WebContext extends HostContext { webServer: { register(route: Route): () => void } }

export function apply(ctx: HostContext): void {
  const events = createRoomEvents()
  let messageStore: Promise<ReturnType<typeof openRoomMessages>> | undefined
  const messages = () => messageStore ??= (async () => {
    const directory = join(ctx.profileContext.home, "data", "bureau")
    await mkdir(directory, { recursive: true, mode: 0o700 })
    return openRoomMessages(join(directory, "messages.db"))
  })()
  let opened: ReturnType<typeof openBureauStorage> | undefined
  let directory: ReturnType<typeof createDirectory> | undefined
  let rooms: ReturnType<typeof createRooms> | undefined
  let startup: Promise<Awaited<ReturnType<typeof openDomain>>> | undefined
  let disposed = false
  const openDomain = async () => {
    if (disposed) throw new Error("Bureau storage closed")
    const facility = ctx.get("storageDomain") as BureauStorageDomain | undefined
    if (!facility) throw new Error("Bureau storage unavailable")
    return opened ??= openBureauStorage(facility)
  }
  ctx.effect(() => async () => {
    disposed = true
    events.close()
    await startup?.catch(() => undefined)
    const db = await messageStore?.catch(() => undefined)
    db?.close()
    const handle = await opened?.catch(() => undefined)
    await handle?.close()
  }, "bureau: versioned storage")
  const member = createMemberAttachment(ctx, storage)
  const bindings = coordinatorBindings(storage)
  const labels = coordinatorLabels(storage)
  function language() {
    const config = ctx.get("config") as { resolveConfigByPackage(name: string): { preference?: { get(): string | undefined } } | undefined } | undefined
    const preference = config?.resolveConfigByPackage("@deepseek-ai/dsh-client-locale")?.preference?.get()
    // A browser-derived locale is not available to a background Host operation.
    if (preference) return /^zh(?:-|$)/i.test(preference) ? "zh" as const : "en" as const
  }
  const persona = createCoordinatorPersona({ labels, personaSettings: coordinatorPersona(storage) })
  const directs = directBindings(storage)
  let task: ReturnType<typeof installTaskHost> | undefined
  let direct: ReturnType<typeof installDirect>
  function getDirectory(store: Awaited<ReturnType<typeof openDomain>>) {
    return directory ??= createDirectory({
      storage: store,
      onEmployeeChange() { events.sessionRolesChanged(); member.refresh() },
      async onEmployeeDelete(id) { await direct.removeEmployee(id); await (await bureau.rooms()).removeEmployee(id) },
      skills: { async list() {
        const registry = ctx.get("skills") as { list(): Promise<readonly { name: string; description: string }[]> }
        return registry.list()
      } },
      mcp: { async list() {
        const manager = ctx.get("mcpManager") as { list(): { name: string; configured: boolean }[] }
        return manager.list().filter(s => s.configured).map(s => s.name)
      } },
    })
  }
  function getRooms(store: Awaited<ReturnType<typeof openDomain>>, db: Awaited<ReturnType<typeof messages>>) {
    return rooms ??= createRooms({ storage: store, directory: getDirectory(store), messages: db, onChange: events.publish,
      isCoordinator: async id => (await bindings.read()).some(item => item.sessionId === id),
      isDirect: async id => (await directs.read()).some(item => item.sessionId === id),
      wake: request => task?.wake(request) ?? Promise.resolve("session_unavailable"),
      taskStatus: (id, diagnostics) => task?.status(id, diagnostics),
      taskHasWork: binding => task?.hasWork(binding) ?? Promise.resolve(false),
      stopTask: binding => task?.stop(binding) ?? Promise.resolve({ stopped: false, unavailable: true }),
      stopCoordinator: id => task?.stopCoordinator(id) ?? "unavailable",
      roomStopText() {
        const zh = "用户停止了全部工作"
        const en = "The user stopped all work"
        const locale = language()
        return locale === "zh" ? zh : locale === "en" ? en : `${zh} / ${en}`
      },
      async memberStopText() {
        const { coordinator } = await labels.read()
        const locale = language()
        return (name, reason) => {
          const zh = `${coordinator ?? defaultLabels.zh.coordinator}停止了 ${name}：`
          const en = `${coordinator ?? defaultLabels.en.coordinator} stopped ${name}: `
          return `${locale === "zh" ? zh : locale === "en" ? en : `${zh} / ${en}`}${reason}`
        }
      },
      wasWakeHandedOff: (id, sessionId) => task?.wasWakeHandedOff(id, sessionId) ?? false,
      onTaskRemoved: id => task?.release(id),
      onSessionRolesChange: events.sessionRolesChanged,
      async workspaces() {
        const registry = ctx.get("workspaceRegistry") as { list(): readonly { path: string; title: string }[] }
        return registry.list().map(({ path, title }) => ({ path, name: title }))
      },
    })
  }
  async function storage() {
    if (disposed) throw new Error("Bureau storage closed")
    // The optional facility can mount after Bureau. Do not cache an absent dependency.
    if (!ctx.get("storageDomain")) throw new Error("Bureau storage unavailable")
    return startup ??= (async () => {
      const store = await openDomain()
      await getDirectory(store).validateStorage()
      await coordinatorBindings(openDomain).read()
      await coordinatorLabels(openDomain).read()
      await coordinatorPersona(openDomain).read()
      await directBindings(openDomain).read()
      memberHistory(store).entries()
      if (disposed) throw new Error("Bureau storage closed")
      const db = await messages()
      if (disposed) throw new Error("Bureau storage closed")
      const restored = getRooms(store, db)
      restored.validateStorage()
      const people = store.table("employees", decodeEmployee)
      await pruneDirectBindings(store, id => people.get(id) !== undefined)
      await restored.pruneTaskSessions()
      return store
    })()
  }
  const bureau: ReturnType<typeof createBureau> = createBureau({ storage: { async ready() { await storage(); return true } } }, {
    storage, attachMember: member.attach,
    async coordinatorPersona() { return persona },
    async directory() { return getDirectory(await storage()) },
    async rooms() { return getRooms(await storage(), await messages()) },
  })
  ctx.provide("bureau", bureau)
  installCoordinator(ctx, bureau, events.sessionRolesChanged, labels)
  direct = installDirect(ctx, bureau.storage, member, events.sessionRolesChanged)
  task = installTaskHost(ctx, bureau, {
    memberStatusChanged: events.publish,
    language,
  })

  ctx.inject(["webServer"], (web) => {
    web.effect(() => web.webServer.register({
      kind: "exact", path: roomsPath, auth: "required", handler: roomsHandler(bureau),
    }), "bureau: rooms route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: roomEventsPath, auth: "required", handler: events.handler,
    }), "bureau: room events route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: sessionRolesPath, auth: "required",
      async handler(req, res, peer) {
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
          res.end(JSON.stringify(value))
        }
        if (peer?.principal.kind !== "owner" || req.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "forbidden" })
        if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(405, { code: "invalid_input" }) }
        try { return send(200, await bureau.sessionRoles()) }
        catch (error) {
          console.error("Bureau session roles request failed", error)
          return send(503, { code: "operation_failed" })
        }
      },
    }), "bureau: session roles route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: sessionProgressPath, auth: "required",
      async handler(req, res, peer) {
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
          res.end(JSON.stringify(value))
        }
        if (peer?.principal.kind !== "owner" || req.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "forbidden" })
        if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(405, { code: "invalid_input" }) }
        const sessionId = new URL(req.url ?? "", "http://localhost").searchParams.get("sessionId")
        if (!sessionId?.trim()) return send(400, { code: "invalid_input" })
        try {
          const [progress, names] = await Promise.all([bureau.sessionProgress(sessionId), labels.read()])
          return send(200, { ...progress, labels: names })
        } catch (error) {
          console.error("Bureau session progress request failed", error)
          return send(503, { code: "operation_failed" })
        }
      },
    }), "bureau: session progress route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: `/${statusPath}`, auth: "required",
      async resource() {
        const status = await bureau.status()
        return Response.json(status, { status: status.ready ? 200 : 503, headers: { "Cache-Control": "no-store" } })
      },
    }), "bureau: status route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: `/api/${directoryPath}`, auth: "required", handler: directoryHandler(bureau.directory),
    }), "bureau: directory route")
    web.effect(() => web.webServer.register({
      kind: "exact", path: `/${employeeTaskSessionsPath}`, auth: "required", handler: employeeTaskSessionsHandler(bureau.employeeTaskSessions),
    }), "bureau: employee task sessions route")
  })
}
