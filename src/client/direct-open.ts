import type { DirectResult, DirectWorkspace } from "../shared/direct.js"

export type DirectOpen = (id: string, signal: AbortSignal) => Promise<void>
export type DirectSelection = { employeeId: string } & ({ workspaceId?: string; sessionId?: never } | { sessionId: string; workspaceId?: never })
type Outcome = { kind: "opened" } | { kind: "choose"; workspaces: readonly DirectWorkspace[] }
  | { kind: "failed"; error: "directFailed" | "directRequestFailed" | "directInvalidWorkspace" | "directDisabled"; retry: DirectSelection }

export async function openEmployeeDirect(url: URL, selection: DirectSelection, signal: AbortSignal,
  open: DirectOpen, post = fetch): Promise<Outcome> {
  let { sessionId } = selection
  if (!sessionId) {
    try {
      const response = await post(url, { method: "POST", credentials: "same-origin", signal,
        headers: { "Content-Type": "application/json", "x-bureau-request": "1" }, body: JSON.stringify(selection) })
      const result: DirectResult & { code?: string } = await response.json()
      if (!response.ok) return { kind: "failed", retry: selection,
        error: result.code === "invalid_workspace" ? "directInvalidWorkspace" : result.code === "disabled_employee" ? "directDisabled" : "directRequestFailed" }
      sessionId = result.sessionId
      if (!sessionId && Array.isArray(result.workspaces)) return { kind: "choose", workspaces: result.workspaces }
    } catch { /* A failed request has not confirmed a session ID. */ }
    if (!sessionId) return { kind: "failed", retry: selection, error: "directRequestFailed" }
  }
  try {
    signal.throwIfAborted()
    await open(sessionId, signal)
    signal.throwIfAborted()
    return { kind: "opened" }
  } catch { return { kind: "failed", error: "directFailed", retry: { employeeId: selection.employeeId, sessionId } } }
}
