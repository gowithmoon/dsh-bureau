import type { IncomingMessage, ServerResponse } from "node:http"
import { installCoordinator } from "./coordinator-host.js"
import { createMemberAttachment, installDirect } from "./direct-host.js"
import { createBureau } from "./bureau.js"
import { openBureauStorage, type BureauStorageDomain } from "./bureau-storage.js"
import { createDirectory } from "./directory.js"
import { directoryHandler } from "./directory-http.js"
import { directoryPath } from "../shared/directory.js"
import { statusPath } from "../shared/status.js"

interface HostContext {
  effect(acquire: () => () => void | Promise<void>, label: string): unknown
  provide(name: "bureau", value: ReturnType<typeof createBureau>): unknown
  get(name: "storageDomain" | "skills" | "mcpManager"): unknown
  inject(deps: ["webServer"], apply: (ctx: WebContext) => void): unknown
  inject(...args: Parameters<Parameters<typeof installCoordinator>[0]["inject"]>): unknown
  inject(...args: Parameters<Parameters<typeof installDirect>[0]["inject"]>): unknown
}
type Route = { kind: "exact"; path: string; auth: "required" } & (
  | { resource(): Promise<Response> }
  | { handler(req: IncomingMessage, res: ServerResponse): Promise<void> }
 )
interface WebContext extends HostContext { webServer: { register(route: Route): () => void } }

export function apply(ctx: HostContext): void {
  let opened: ReturnType<typeof openBureauStorage> | undefined
  let directory: ReturnType<typeof createDirectory> | undefined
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
  const bureau = createBureau({ storage: { async ready() {
    try { await storage(); return true } catch { return false }
  } } }, { storage, attachMember: member.attach, async directory() {
    const store = await storage()
    return directory ??= createDirectory({
      storage: store,
      onEmployeeChange: member.refresh,
      skills: { async list() {
        const registry = ctx.get("skills") as { list(): Promise<{ name: string }[]> }
        return (await registry.list()).map(s => s.name)
      } },
      mcp: { async list() {
        const manager = ctx.get("mcpManager") as { list(): { name: string; configured: boolean }[] }
        return manager.list().filter(s => s.configured).map(s => s.name)
      } },
    })
  } })
  ctx.provide("bureau", bureau)
  installCoordinator(ctx, bureau.storage)
  installDirect(ctx, bureau.storage, member)

  ctx.inject(["webServer"], (web) => {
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
