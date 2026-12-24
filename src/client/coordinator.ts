import * as React from "react"
import type en from "../../locale/en.json"
import type { CoordinatorSnapshot, Labels } from "../shared/coordinator.js"
import { coordinatorRequest } from "./coordinator-request.js"

export { coordinatorRequest } from "./coordinator-request.js"

const h = React.createElement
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
    session_not_found: "sessionNotFound", open_failed: "openFailed", invalid_labels: "nameInvalid" }
  return { run, busy, error: error && t(messages[error.message] ?? "failed"), clearError: () => setError(null) }
}

export function ConversationPanel({ snapshot, labels, t, language, open, refresh, path, setPath }: {
  snapshot: CoordinatorSnapshot; labels: Labels; t: Translate; language: string; open(id: string, signal: AbortSignal): Promise<void>; refresh(): void
  path: string; setPath(path: string): void
}) {
  const [selecting, setSelecting] = React.useState(false)
  const [retry, setRetry] = React.useState<string | null>(null)
  const request = useRequest(t)
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  function openSession(sessionId: string) {
    setRetry(sessionId)
    void request.run(async signal => {
      await coordinatorRequest(signal, { action: "open", sessionId })
      if (!signal.aborted) await open(sessionId, signal)
    })
  }
  const canCreate = snapshot.workspaces.some(workspace => workspace.path === path)
  return h(React.Fragment, null,
    h("h2", null, t("conversationWith", { name: labels.coordinator })),
    h("button", { type: "button", disabled: request.busy, onClick: () => { setSelecting(true); refresh() } }, t("newConversation")),
    !snapshot.workspaces.length && h("p", { role: "status" }, t("noWorkspaces")),
    selecting && snapshot.workspaces.length > 0 && h("form", { onSubmit: (event: React.FormEvent) => {
      event.preventDefault()
      setRetry(null)
      void request.run(async signal => {
        const { sessionId } = await coordinatorRequest<{ sessionId: string }>(signal, { action: "create", cwd: path })
        if (!signal.aborted) { setRetry(sessionId); refresh(); await open(sessionId, signal) }
      })
    } }, h("label", null, t("chooseWorkspace"), h("select", { value: canCreate ? path : "", disabled: request.busy,
      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setPath(event.target.value) },
      h("option", { value: "", disabled: true }, t("choosePlaceholder")),
      snapshot.workspaces.map(ws => h("option", { key: ws.path, value: ws.path }, `${ws.name || ws.path} — ${ws.path}`)))),
      h("button", { type: "submit", disabled: !canCreate || request.busy }, t("newConversation"))),
    request.error && h("div", { role: "alert" }, request.error, retry && h("button", { type: "button",
      onClick: () => openSession(retry) }, t("retry"))),
    snapshot.conversations.length === 0 ? h("p", null, t("noConversations")) : h("ul", { className: "bureau-conversations" },
      snapshot.conversations.map(item => {
        const created = date.format(item.createdAt)
        return h("li", { key: item.sessionId },
          h("button", { type: "button", disabled: request.busy, onClick: () => openSession(item.sessionId) },
            item.title || `${item.workspace.name} · ${created}`),
          h("div", { className: "bureau-detail" }, item.workspace.path, " · ",
            h("time", { dateTime: new Date(item.createdAt).toISOString() }, created), " · ",
            t("roomCount", { name: labels.room, count: item.roomCount })))
      })))
}
