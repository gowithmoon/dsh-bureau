import * as React from "react"
import en from "../../locale/en.json" with { type: "json" }
import zh from "../../locale/zh.json" with { type: "json" }
import { statusPath } from "../shared/status.js"

const id = "bureau"
const h = React.createElement
const sections = ["conversation", "room", "employee", "department", "settings"] as const
type Translate = (key: keyof typeof en.panel) => string
type Dispose = () => void
interface ClientContext {
  effect(acquire: () => Dispose, label: string): unknown
  locale: {
    register(ns: string, messages: Record<"en" | "zh", typeof en.panel>): Dispose
    bind(ns: string): Translate
  }
  slots: {
    inject(name: string, register: () => Dispose): Dispose
    register<T>(options: { name: string; id?: string; key?: string; locale?: string; label?: () => string }, view: React.ComponentType<T>): Dispose
  }
}

function Icon({ size }: { size: number }) {
  return h("svg", { width: size, height: size, viewBox: "0 0 36 36", "aria-hidden": true },
    h("path", { d: "M8 28h20M10 28V15l8-7 8 7v13M14 17v6m4-6v6m4-6v6",
      fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" }))
}

function Page({ t }: { t: Translate }) {
  const [state, setState] = React.useState<"loading" | "ready" | "unavailable">("loading")
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5_000)
    let mounted = true
    setState("loading")
    void fetch(new URL(statusPath, document.baseURI), {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      const ready = response.ok && (await response.json())?.ready === true
      if (mounted) setState(ready ? "ready" : "unavailable")
    }).catch(() => {
      if (mounted) setState("unavailable")
    }).finally(() => clearTimeout(timeout))
    return () => {
      mounted = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  return h("section", { style: { height: "100%", overflow: "auto", padding: "24px",
    background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", font: "inherit" } },
    h("h1", null, t("title")),
    h("p", { role: "status", style: { color: "var(--dsw-alias-label-secondary)" } },
      t(state === "ready" ? "placeholder" : state)),
    (state === "unavailable" || (state === "loading" && attempt > 0)) && h("button", {
      type: "button", "aria-disabled": state === "loading",
      onClick: () => { if (state === "unavailable") retry() }, style: {
      font: "inherit", padding: "6px 12px", borderRadius: "6px",
      color: "var(--dsw-alias-label-primary)", background: "var(--dsw-alias-bg-layer-2)",
      border: "1px solid var(--dsw-alias-border-l2)",
    } }, t("retry")),
    state === "ready" && h("ul", { style: { listStyle: "none", padding: 0, maxWidth: "44rem" } },
      sections.map(key => h("li", { key, style: { padding: "12px 0",
        borderBottom: "1px solid var(--dsw-alias-border-l2)" } }, t(key)))))
}

export const inject = ["slots", "locale"]

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(id, { en: en.panel, zh: zh.panel }), "bureau: dictionaries")
  const t = ctx.locale.bind(id)
  ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({
    name: "main", key: id, locale: id,
  }, Page)), "bureau: main page")
  ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
    name: "sidebar.panellist", id, locale: id, label: () => t("title"),
  }, Icon)), "bureau: sidebar entry")
}
