import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import { summarizeProgress } from "../shared/room-rules.js"
import { roomEventsPath, type ProgressCard, type SessionProgress } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { PageLoadFailure, PageLoading } from "./page-status.js"
import { readSessionProgress } from "./progress-request.js"
import { progressTabStyles } from "./progress-tab-styles.js"
import { EmptyState } from "./workbench-controls.js"

const h = React.createElement
const glyphs = {
  pending: "M8 7v4m0-9a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z",
  running: "M6 5l5 3-5 3V5Zm2-3a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z",
  done: "m5 8 2 2 4-4m-3-4a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z",
  blocked: "M6 6v4m4-4v4m-2-8a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z",
  failed: "m6 6 4 4m0-4-4 4m2-8a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z",
  right: "m6 4 4 4-4 4",
  down: "m4 6 4 4 4-4",
  room: "M2 4h12v8H2zm4 0v8m0-4h8",
}

function ProgressIcon({ name, size = 14 }: { name: keyof typeof glyphs; size?: number }) {
  return h("svg", { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": true, focusable: false },
    h("path", { d: glyphs[name], fill: "none", stroke: "currentColor", strokeWidth: 1.25,
      strokeLinecap: "round", strokeLinejoin: "round" }))
}

export interface ProgressSlotProps {
  sessionId: string
  useTabInfo(): { tab: { visible: boolean; signal: AbortSignal } }
}

export function ProgressTab({ sessionId, signal, t, labels, reportLabels, openRoom }: {
  sessionId: string; signal: AbortSignal; t: Translate; labels: Labels
  reportLabels(value: Partial<Labels>): void; openRoom(id: string): void
}) {
  const [progress, setProgress] = React.useState<SessionProgress>()
  const [error, setError] = React.useState<"progressLoadFailed" | "progressAccessFailed">()
  const [openFailed, setOpenFailed] = React.useState<string>()
  const [retrying, setRetrying] = React.useState(false)
  const [attempt, retry] = React.useReducer((value: number) => value + 1, 0)
  React.useEffect(() => {
    const lifetime = new AbortController()
    let running = false
    let pending = false
    let polling: ReturnType<typeof setInterval> | undefined
    async function load() {
      if (lifetime.signal.aborted) return
      if (running) { pending = true; return }
      running = true
      try {
        const result = await readSessionProgress(sessionId, AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]))
        if (lifetime.signal.aborted) return
        if (result.kind === "access-denied") {
          setProgress(undefined)
          setOpenFailed(undefined)
          setError("progressAccessFailed")
        } else {
          reportLabels(result.labels)
          setProgress(result.snapshot)
          setError(undefined)
        }
      } catch {
        if (!lifetime.signal.aborted) setError("progressLoadFailed")
      } finally {
        if (!lifetime.signal.aborted) setRetrying(false)
        running = false
        if (pending) { pending = false; refresh() }
      }
    }
    const refresh = () => { void load() }
    if (signal.aborted) return
    const stream = new EventSource(new URL(roomEventsPath, document.baseURI))
    function stopPolling() { clearInterval(polling); polling = undefined }
    stream.addEventListener("ready", () => { stopPolling(); refresh() })
    // An event can add a newly associated room, so don't filter using the current result.
    stream.addEventListener("room", refresh)
    stream.onerror = () => { if (!lifetime.signal.aborted) polling ??= setInterval(refresh, 2000) }
    function dispose() { lifetime.abort(); stream.close(); stopPolling() }
    signal.addEventListener("abort", dispose, { once: true })
    refresh()
    return () => { signal.removeEventListener("abort", dispose); dispose() }
  }, [sessionId, signal, attempt, reportLabels])

  function open(id: string) {
    try { openRoom(id); setOpenFailed(undefined) } catch { setOpenFailed(id) }
  }

  const rooms = progress?.kind === "coordinator" || progress?.kind === "task" ? progress.rooms : []
  const empty = progress?.kind === "direct" ? "progressDirect"
    : progress?.kind === "unrelated" ? "progressUnrelated" : "progressNoRooms"
  return h("section", { className: "bureau-progress-tab", "aria-label": t("progressTab", labels) },
    h("style", null, progressTabStyles),
    error && h(PageLoadFailure, { message: t(error, labels), retryLabel: t("retry"), busy: retrying,
      retry: () => { setRetrying(true); retry() } }),
    openFailed && rooms.some(room => room.id === openFailed) && h(PageLoadFailure, {
      message: t("progressOpenFailed", labels), retryLabel: t("retry"), retry: () => open(openFailed),
    }),
    (retrying || (!error && !progress)) && h(PageLoading, { message: t("progressLoading", labels) }),
    rooms.length ? rooms.map(room => h(ProgressRoom, { key: room.id, room, labels, t, open: () => open(room.id) }))
      : progress && !error && h(EmptyState, { className: "bureau-progress-empty",
        icon: h(ProgressIcon, { name: "room", size: 24 }), message: t(empty, labels) }))
}

function ProgressRoom({ room, labels, t, open }: {
  room: SessionProgress["rooms"][number]; labels: Labels; t: Translate; open(): void
}) {
  const [expanded, setExpanded] = React.useState(true)
  const contentId = React.useId()
  const steps = room.progress?.steps ?? []
  const { current, counts, total } = summarizeProgress(steps)
  return h("article", { className: "bureau-progress-card" },
    h("div", { className: "bureau-progress-heading" },
      h("h3", null, h("button", { type: "button", className: "bureau-progress-title", onClick: open,
        "aria-label": t("progressOpenRoom", { room: labels.room, title: room.title }) }, room.title)),
      total > 0 && h("span", { className: "bureau-progress-count" },
        h("span", { "aria-hidden": true }, `${counts.done}/${total}`),
        h("span", { className: "bureau-progress-sr-only" }, t("progressCompleted", { done: counts.done, total }))),
      h("button", { type: "button", className: "bureau-progress-fold", "aria-expanded": expanded, "aria-controls": contentId,
        "aria-label": t("progressToggleRoom", { progress: labels.progress, title: room.title }),
        onClick: () => setExpanded(value => !value) }, h(ProgressIcon, { name: expanded ? "down" : "right" }))),
    total > 0 && h("div", { className: "bureau-progress-meter", "aria-hidden": true },
      steps.map((step, index) => h("span", { key: index, "data-status": step.status }))),
    h("div", { id: contentId, hidden: !expanded }, total > 0
      ? h(ProgressSteps, { steps, current, t })
      : h(EmptyState, { className: "bureau-progress-no-steps", message: t("progressEmpty", { progress: labels.progress }) })))
}

function ProgressSteps({ steps, current, t }: {
  steps: ProgressCard["steps"]; current: ProgressCard["steps"][number] | null; t: Translate
}) {
  return h("ol", { className: "bureau-progress-steps", role: "list" }, steps.map((step, index) =>
    h("li", { key: index, className: "bureau-progress-step", "aria-current": step === current ? "step" : undefined },
      h("span", { className: "bureau-progress-step-icon", "data-status": step.status }, h(ProgressIcon, { name: step.status })),
      h("div", null,
        h("span", { className: "bureau-progress-step-title" }, step.title), " ",
        h("span", { className: "bureau-progress-step-status" }, t(`progress_${step.status}`)),
        step === current && step.detail && h("p", { className: "bureau-progress-step-detail" }, step.detail)))))
}
