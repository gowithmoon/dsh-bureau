import { createBureau } from "./bureau.js"
import { statusPath } from "../shared/status.js"

interface HostContext {
  effect(acquire: () => () => void, label: string): unknown
  provide(name: "bureau", value: ReturnType<typeof createBureau>): unknown
  get(name: "storageDomain"): unknown
  inject(deps: ["webServer"], apply: (ctx: WebContext) => void): unknown
}

interface WebContext extends HostContext {
  webServer: {
    register(route: { kind: "exact"; path: string; auth: "required"; resource(): Promise<Response> }): () => void
  }
}

export function apply(ctx: HostContext): void {
  // The scaffold owns no records yet; readiness means the domain facility exists.
  const bureau = createBureau({ storage: { async ready() { return ctx.get("storageDomain") !== undefined } } })
  ctx.provide("bureau", bureau)

  ctx.inject(["webServer"], (web) => {
    web.effect(() => web.webServer.register({
      kind: "exact",
      path: `/${statusPath}`,
      auth: "required",
      async resource() {
        const status = await bureau.status()
        return Response.json(status, {
          status: status.ready ? 200 : 503,
          headers: { "Cache-Control": "no-store" },
        })
      },
    }), "bureau: status route")
  })
}
