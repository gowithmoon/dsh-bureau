import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import { roomEventsPath, sessionProgressPath, type SessionProgress } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { progressStyles, RoomProgress } from "./room-activity.js"

const h = React.createElement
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
  const [openFailed, setOpenFailed] = React.useState(false)
  const [attempt, retry] = React.useReducer((value: number) => value + 1, 0)
  React.useEffect(() => {
    const lifetime = new AbortController()
    const url = new URL(sessionProgressPath, document.baseURI)
    url.searchParams.set("sessionId", sessionId)
    let running = false
    let pending = false
    let polling: ReturnType<typeof setInterval> | undefined
    async function load() {
      if (lifetime.signal.aborted) return
      if (running) { pending = true; return }
      running = true
      try {
        const response = await fetch(url, { credentials: "same-origin", cache: "no-store",
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]) })
        if (response.status === 401 || response.status === 403) {
          if (!lifetime.signal.aborted) setError("progressAccessFailed")
          return
        }
        if (!response.ok) throw new Error("Progress unavailable")
        const { labels: names, ...snapshot } = await response.json() as SessionProgress & { labels: Partial<Labels> }
        if (!lifetime.signal.aborted) { reportLabels(names); setProgress(snapshot); setError(undefined) }
      } catch {
        if (!lifetime.signal.aborted) setError("progressLoadFailed")
      } finally {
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

  return h("section", { className: "bureau-progress-tab", "aria-label": t("progressTab", labels) },
    h("style", null, progressStyles, `
      .bureau-progress-tab {height:100%;overflow:auto;padding:12px;color:var(--dsw-alias-label-primary)}
      .bureau-progress-tab details {overflow-wrap:anywhere}
      .bureau-progress-tab details + details {border-top:1px solid var(--dsw-alias-border-l2);margin-top:12px;padding-top:12px}
      .bureau-progress-tab summary {cursor:pointer}
      .bureau-progress-tab button {font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 8px;overflow-wrap:anywhere}
    `),
    error && h("p", { role: "alert" }, t(error, labels), " ", h("button", { type: "button", onClick: retry }, t("retry"))),
    openFailed && h("p", { role: "alert" }, t("progressOpenFailed")),
    !error && !progress && h("p", { role: "status" }, t("progressLoading", labels)),
    progress?.kind === "direct" && h("p", null, t("progressDirect", labels)),
    progress?.kind === "unrelated" && h("p", null, t("progressUnrelated")),
    (progress?.kind === "coordinator" || progress?.kind === "task") && (progress.rooms.length
      ? progress.rooms.map(room => {
        const contents = h(React.Fragment, null,
          h(RoomProgress, { label: labels.progress, t, progress: room.progress }),
          h("button", { type: "button", onClick: () => {
            try { setOpenFailed(false); openRoom(room.id) } catch { setOpenFailed(true) }
          } }, t("progressOpenRoom", { title: room.title })))
        return progress.kind === "coordinator"
          ? h("details", { key: room.id, open: true }, h("summary", null, room.title), contents)
          : h("article", { key: room.id }, h("h3", null, room.title), contents)
      }) : h("p", null, t("progressNoRooms", labels))))
}
