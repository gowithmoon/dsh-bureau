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
          if (!lifetime.signal.aborted) {
            setProgress(undefined)
            setOpenFailed(false)
            setError("progressAccessFailed")
          }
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
      /* rc.4 uses a 12px sidebar inset and exports no general spacing tokens. */
      .bureau-progress-tab {--bureau-progress-inset:12px;--bureau-progress-gap:8px;height:100%;box-sizing:border-box;overflow:auto;padding:var(--bureau-progress-inset);color:var(--dsw-alias-label-primary)}
      .bureau-progress-tab article {overflow-wrap:anywhere}
      .bureau-progress-tab article + article {border-top:1px solid var(--dsw-alias-border-l2);margin-block-start:var(--bureau-progress-inset);padding-block-start:var(--bureau-progress-inset)}
      .bureau-progress-tab .bureau-progress-heading {display:flex;align-items:baseline;gap:var(--bureau-progress-gap)}
      .bureau-progress-heading h3 {margin:0;min-width:0}
      .bureau-progress-tab button {font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);padding:4px var(--bureau-progress-gap);overflow-wrap:anywhere;cursor:pointer}
      .bureau-progress-tab .bureau-progress-title {min-width:0;background:none;border:0;padding:0;color:var(--dsw-alias-brand-primary);text-align:start;text-decoration:underline}
      .bureau-progress-tab button:focus-visible {outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
    `),
    error && h("p", { role: "alert" }, t(error, labels), " ", h("button", { type: "button", onClick: retry }, t("retry"))),
    openFailed && h("p", { role: "alert" }, t("progressOpenFailed", labels)),
    !error && !progress && h("p", { role: "status" }, t("progressLoading", labels)),
    progress?.kind === "direct" && h("p", null, t("progressDirect", labels)),
    progress?.kind === "unrelated" && h("p", null, t("progressUnrelated", labels)),
    (progress?.kind === "coordinator" || progress?.kind === "task") && (progress.rooms.length
      ? progress.rooms.map(room => h(ProgressRoom, { key: room.id, room, labels, t, open: () => {
        try { setOpenFailed(false); openRoom(room.id) } catch { setOpenFailed(true) }
      } })) : h("p", null, t("progressNoRooms", labels))))
}

function ProgressRoom({ room, labels, t, open }: {
  room: SessionProgress["rooms"][number]; labels: Labels; t: Translate; open(): void
}) {
  const [expanded, setExpanded] = React.useState(true)
  const contentId = React.useId()
  return h("article", null,
    h("div", { className: "bureau-progress-heading" },
      h("h3", null, h("button", { type: "button", className: "bureau-progress-title", onClick: open,
        "aria-label": t("progressOpenRoom", { room: labels.room, title: room.title }) }, room.title)),
      h("button", { type: "button", "aria-expanded": expanded, "aria-controls": contentId,
        "aria-label": t("progressToggleRoom", { progress: labels.progress, title: room.title }),
        onClick: () => setExpanded(value => !value) }, h("span", { "aria-hidden": true }, expanded ? "▾" : "▸"))),
    h("div", { id: contentId, hidden: !expanded }, h(RoomProgress, { label: labels.progress, t, progress: room.progress, inline: true })))
}
