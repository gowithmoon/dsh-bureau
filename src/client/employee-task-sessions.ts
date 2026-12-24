import * as React from "react"
import type { EmployeeTaskSession } from "../shared/employee-task-sessions.js"
import type en from "./directory.en.json"
import { readEmployeeTaskSessions } from "./employee-task-sessions-request.js"
import { PageLoadFailure } from "./page-status.js"
import { StepIcon } from "./room-inspector.js"

const h = React.createElement
type Translate = (key: keyof typeof en, values?: Record<string, string | number>) => string
type NativeOpen = (id: string, signal: AbortSignal) => Promise<void>
type Result = Awaited<ReturnType<typeof readEmployeeTaskSessions>> | { kind: "failed" }

export function EmployeeTaskSessions({ employeeId, t, initialFocus, open, busy, onOpened }: {
  employeeId: string; t: Translate; initialFocus: boolean; open?: NativeOpen; busy: boolean; onOpened(): void
}) {
  const titleId = React.useId()
  const [result, setResult] = React.useState<Result>()
  const [revision, retry] = React.useReducer((n: number) => n + 1, 0)
  const [opening, setOpening] = React.useState<string>()
  const [openFailure, setOpenFailure] = React.useState<string>()
  const navigation = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => navigation.current?.abort(), [])
  React.useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function read() {
      try {
        const next = await readEmployeeTaskSessions(employeeId, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
        if (controller.signal.aborted) return
        setResult(next)
        if (next.kind === "loaded") timer = setTimeout(() => { void read() }, 2000)
      } catch {
        if (!controller.signal.aborted) setResult({ kind: "failed" })
      }
    }
    void read()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [employeeId, revision])

  async function openSession(sessionId: string) {
    if (!open || busy || navigation.current) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    navigation.current = controller
    setOpening(sessionId)
    setOpenFailure(undefined)
    try {
      await open(sessionId, signal)
      signal.throwIfAborted()
      onOpened()
    } catch {
      if (!controller.signal.aborted) setOpenFailure(sessionId)
    } finally {
      navigation.current = null
      if (!controller.signal.aborted) setOpening(undefined)
    }
  }

  function row({ roomId, title, archived, sessionId, current, former }: EmployeeTaskSession) {
    const failed = sessionId && openFailure === sessionId
    return h("li", { className: "bureau-task-session", key: roomId },
      h("div", { className: "bureau-task-session-info" }, h("strong", null, title),
        archived && h("span", { className: "bureau-task-session-label" }, t("taskSessionArchived")),
        former && h("span", { className: "bureau-task-session-label" }, t("taskSessionFormer")),
        current ? h("span", { className: "bureau-task-session-step bureau-control-note" },
          h(StepIcon, { status: current.status }), t(`taskStep_${current.status}`, { title: current.title }))
          : h("span", { className: "bureau-task-session-step bureau-control-note" }, t("taskSessionNoStep"))),
      !sessionId ? h("span", { className: "bureau-task-session-action bureau-control-note" }, t(former ? "taskSessionNeverAwakened" : "taskSessionNotAwakened"))
        : open && h("button", { type: "button", className: "bureau-button bureau-task-session-action",
          "aria-disabled": (busy || !!opening) || undefined, "aria-label": t(failed ? "taskSessionRetryFor" : "taskSessionOpenFor", { title }),
          onClick: () => { void openSession(sessionId) } },
        opening === sessionId ? t("openingDirect") : t(failed ? "retry" : "taskSessionOpen")),
      failed && h("p", { className: "bureau-employee-error bureau-task-session-feedback", role: "alert" }, t("directFailed")))
  }
  return h("section", { className: "bureau-task-sessions", "aria-labelledby": titleId },
    h("h3", { id: titleId, tabIndex: initialFocus ? -1 : undefined, "data-bureau-initial-focus": initialFocus || undefined }, t("roomSessions")),
    !result && h("p", { className: "bureau-control-note", role: "status" }, t("taskSessionsLoading")),
    result?.kind === "denied" && h("p", { className: "bureau-employee-error", role: "alert" }, t("taskSessionsDenied")),
    result?.kind === "missing" && h("p", { className: "bureau-employee-error", role: "alert" }, t("taskSessionsMissing")),
    result?.kind === "failed" && h(PageLoadFailure, { message: t("taskSessionsFailed"), retryLabel: t("retry"), retry: () => {
      setResult(undefined); retry()
    } }),
    result?.kind === "loaded" && (result.sessions.length
      ? h("ul", null, result.sessions.map(row))
      : h("p", { className: "bureau-control-note" }, t("taskSessionsEmpty"))))
}
