import * as React from "react"
import { button } from "./workbench-controls.js"

const h = React.createElement

export function PageLoading({ message }: { message: string }) {
  return h("p", { className: "bureau-page-loading", role: "status" }, message)
}

export function PageLoadFailure({ message, retryLabel, retry, busy = false }: {
  message: string; retryLabel: string; retry(): void; busy?: boolean
}) {
  return h("div", { className: "bureau-page-alert" }, h("span", { role: "alert" }, message),
     button(retryLabel, { "aria-disabled": busy || undefined, onClick: () => { if (!busy) retry() } }))
}

export function InlineStatus({ message }: { message?: string }) {
  return h("p", { className: "bureau-inline-status", role: "status" }, message)
}
