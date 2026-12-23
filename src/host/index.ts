import type { IncomingMessage, ServerResponse } from "node:http"
import { installCoordinator } from "./coordinator-host.js"
import { createMemberAttachment, installDirect } from "./direct-host.js"
import { coordinatorBindings } from "./coordinator.js"
import { createRooms } from "./rooms.js"
import { roomsHandler } from "./rooms-http.js"
import { roomsPath } from "../shared/rooms.js"
import { createBureau } from "./bureau.js"
import { openBureauStorage, type BureauStorageDomain } from "./bureau-storage.js"
import { createDirectory } from "./directory.js"
import { directoryHandler } from "./directory-http.js"
import { directoryPath } from "../shared/directory.js"
import { statusPath } from "../shared/status.js"

interface HostContext {
  effect(acquire: () => () => void | Promise<void>, label: string): unknown
  provide(name: "bureau", value: ReturnType<typeof createBureau>): unknown
  get(name: "storageDomain" | "skills" | "mcpManager" | "workspaceRegistry"): unknown
  inject(deps: ["webServer"], apply: (ctx: WebContext) => void): unknown
  inject(...args: Parameters<Parameters<typeof installCoordinator>[0]["inject"]>): unknown
  inject(...args: Parameters<Parameters<typeof installDirect>[0]["inject"]>): unknown
}
type Route = { kind: "exact"; path: string; auth: "required" } & (
  | { resource(): Promise<Response> }
  | { handler(req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }): Promise<void> }
 )
interface WebContext extends HostContext { webServer: { register(route: Route): () => void } }

export function apply(ctx: HostContext): void {
  let opened: ReturnType<typeof openBureauStorage> | undefined
  let directory: ReturnType<typeof createDirectory> | undefined
  let rooms: ReturnType<typeof createRooms> | undefined
  let disposed = false
  const storage = async () => {
    if (disposed) throw new Error("Bureau storage closed")
    const facility = ctx.get("storageDomain") as BureauStorageDomain | undefined
    if (!facility) throw new Error("Bureau storage unavailable")
    return opened ??= openBureauStorage(facility)
  }
  ctx.effect(() => async () => {
    disposed = true
    const handle = await opened?.catch(() => undefined)
    await handle?.close()
  }, "bureau: versioned storage")
  const member = createMemberAttachment(ctx, storage)
  const bureau: ReturnType<typeof createBureau> = createBureau({ storage: { async ready() {
    try { await storage(); return true } catch { return false }
  } } }, { storage, attachMember: member.attach, async directory() {
    const store = await storage()
    return directory ??= createDirectory({
      storage: store,
      onEmployeeChange: member.refresh,
      async onEmployeeDelete(id) { await (await bureau.rooms()).removeEmployee(id) },
      skills: { async list() {
        const registry = ctx.get("skills") as { list(): Promise<{ name: string }[]> }
        return (await registry.list()).map(s => s.name)
      } },
      mcp: { async list() {
        const manager = ctx.get("mcpManager") as { list(): { name: string; configured: boolean }[] }
        return manager.list().filter(s => s.configured).map(s => s.name)
      } },
    })
  }, async rooms() {
    const store = await storage()
    const people = await bureau.directory()
    const bindings = coordinatorBindings(storage)
    return rooms ??= createRooms({ storage: store, directory: people,
      isCoordinator: async id => (await bindings.read()).some(item => item.sessionId === id),
      async workspaces() {
        const registry = ctx.get("workspaceRegistry") as { list(): readonly { path: string; title: string }[] }
        return registry.list().map(({ path, title }) => ({ path, name: title }))
      },
    })
  } })
  ctx.provide("bureau", bureau)
  installCoordinator(ctx, bureau)
  installDirect(ctx, bureau.storage, member)

  ctx.inject(["webServer"], (web) => {
    web.effect(() => web.webServer.register({
      kind: "exact", path: roomsPath, auth: "required", handler: roomsHandler(bureau),
    }), "bureau: rooms route")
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
  })
}
