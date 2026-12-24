import * as React from "react"
import type en from "../../locale/en.json"
import { coordinatorPath, labelKeys, labelLimit, type CoordinatorSnapshot, type Labels } from "../shared/coordinator.js"

const h = React.createElement
export type Translate = (key: keyof typeof en.panel, vars?: Record<string, string | number>) => string
export async function coordinatorRequest<T>(signal: AbortSignal, action?: object): Promise<T> {
  const response = await fetch(new URL(coordinatorPath, document.baseURI), {
    credentials: "same-origin", cache: "no-store", signal,
    ...(action && { method: "POST", headers: { "Content-Type": "application/json", "X-Bureau-Request": "1" }, body: JSON.stringify(action) }),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(typeof value?.code === "string" ? value.code : "operation_failed")
  return value
}

function useRequest(t: Translate) {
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
  return { run, busy, error: error && t(messages[error.message] ?? "failed") }
}

export function ConversationPanel({ snapshot, labels, t, language, open, refresh }: {
  snapshot: CoordinatorSnapshot; labels: Labels; t: Translate; language: string; open(id: string, signal: AbortSignal): Promise<void>; refresh(): void
}) {
  const [selecting, setSelecting] = React.useState(false)
  const [path, setPath] = React.useState("")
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

const fields = { coordinator: "labelCoordinator", employee: "labelEmployee", department: "labelDepartment",
  room: "labelRoom", direct: "labelDirect", progress: "labelProgress", report: "labelReport" } as const

export function SettingsPanel({ current, defaults, setLabels, t }: {
  current: Partial<Labels>; defaults: Labels; setLabels(value: Partial<Labels>): void; t: Translate
}) {
  const [edits, setEdits] = React.useState<Partial<Labels>>({})
  const [saved, setSaved] = React.useState(false)
  const request = useRequest(t)
  function save(action: { action: "labels"; labels: Partial<Labels> } | { action: "label.reset"; key: keyof Labels }) {
    setSaved(false)
    void request.run(async signal => {
      const value = await coordinatorRequest<{ labels: Partial<Labels> }>(signal, action)
      if (signal.aborted) return
      setLabels(value.labels)
      setEdits(previous => {
        if (action.action === "labels") return {}
        const next = { ...previous }
        delete next[action.key]
        return next
      })
      setSaved(true)
    })
  }
  return h("form", { onSubmit: (event: React.FormEvent) => {
    event.preventDefault()
    const next = { ...current, ...edits }
    for (const key of labelKeys) if (next[key] === defaults[key]) delete next[key]
    save({ action: "labels", labels: next })
  } },
  h("h2", null, t("labelTitle")), h("p", null, t("labelHelp")),
  h("div", { className: "bureau-labels" }, labelKeys.map(key => h("div", { key },
    h("label", null, t(fields[key]),
      h("input", { required: true, maxLength: labelLimit, disabled: request.busy, value: edits[key] ?? current[key] ?? defaults[key],
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
          const value = event.target.value; setSaved(false); setEdits(previous => ({ ...previous, [key]: value }))
        } })),
    h("button", { type: "button", disabled: request.busy, onClick: () => save({ action: "label.reset", key }) },
      t("resetLabel", { label: t(fields[key]) }))))),
  h("button", { type: "submit", disabled: request.busy }, t("save")),
  h("button", { type: "button", disabled: request.busy, onClick: () => save({ action: "labels", labels: {} }) }, t("reset")),
  request.error && h("p", { role: "alert" }, request.error),
  saved && h("p", { role: "status" }, t("saved")))
}
