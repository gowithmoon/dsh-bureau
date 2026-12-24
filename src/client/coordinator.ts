import * as React from "react"
import type en from "../../locale/en.json"
import { labelLimit } from "../shared/coordinator.js"

export { coordinatorRequest } from "./coordinator-request.js"

export type Translate = (key: keyof typeof en.panel, vars?: Record<string, string | number>) => string

export function useRequest(t: Translate) {
  const active = React.useRef<AbortController | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<Error | null>(null)
  React.useEffect(() => () => active.current?.abort(), [])
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError(null)
    try { await task(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])) }
    catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error : new Error()) }
    finally { active.current = null; if (!controller.signal.aborted) setBusy(false) }
  }
  const messages: Record<string, keyof typeof en.panel> = { no_workspaces: "noWorkspaces", invalid_workspace: "invalidWorkspace",
    session_not_found: "sessionNotFound", open_failed: "openFailed" }
  const message = error && (error.message === "invalid_labels" ? t("nameInvalid", { limit: labelLimit }) : t(messages[error.message] ?? "failed"))
  return { run, busy, error: message, errorCode: error?.message, clearError: () => setError(null) }
}
