import * as React from "react"
import { roomEventsPath } from "../shared/rooms.js"
import { sessionRolesEvent, sessionRolesPath, type SessionRole, type SessionRoles } from "../shared/session-roles.js"

const h = React.createElement
type SessionList = { getSnapshot(): { ids: readonly string[] }; subscribe(listener: () => void): () => void }

export function mountSessionRoleStyles() {
  const style = document.createElement("style")
  style.textContent = `
    [data-bureau-session-role-hint] { display: inline-flex; align-items: center; gap: 4px; }
  `
  document.head.append(style)
  return () => style.remove()
}

/** One shared snapshot, refreshed by the native catalog and committed Bureau changes. */
export function createSessionRoles(list: SessionList) {
  let snapshot: SessionRoles | undefined
  const listeners = new Set<() => void>()
  function start() {
    const lifetime = new AbortController()
    const stream = new EventSource(new URL(roomEventsPath, document.baseURI))
    let known = new Set(list.getSnapshot().ids)
    let pending = false
    let running = false
    let polling: ReturnType<typeof setInterval> | undefined

    async function refresh() {
      if (lifetime.signal.aborted) return
      if (running) { pending = true; return }
      running = true
      try {
        const response = await fetch(new URL(sessionRolesPath, document.baseURI), {
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]),
        })
        if (!response.ok) return
        const next: SessionRoles = await response.json()
        if (!lifetime.signal.aborted) {
          snapshot = next
          for (const listener of listeners) listener()
        }
      } catch { /* Sidebar is still usable without Bureau metadata. */ }
      finally {
        running = false
        if (pending) { pending = false; void refresh() }
      }
    }

    const unsubscribe = list.subscribe(() => {
      const ids = list.getSnapshot().ids
      const added = ids.some(id => !known.has(id) && !Object.hasOwn(snapshot?.roles ?? {}, id))
      known = new Set(ids)
      if (added) void refresh()
    })
    function stopPolling() { clearInterval(polling); polling = undefined }
    stream.addEventListener("ready", () => { stopPolling(); void refresh() })
    stream.addEventListener(sessionRolesEvent, refresh)
    stream.onerror = () => {
      if (!lifetime.signal.aborted) polling ??= setInterval(refresh, 2000)
    }
    void refresh()
    return () => { lifetime.abort(); unsubscribe(); stream.close(); stopPolling(); snapshot = undefined }
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  return { start, useSnapshot: () => React.useSyncExternalStore(subscribe, () => snapshot) }
}

export function SessionRoleIcon({ kind, label, decorative }: { kind: SessionRole["kind"]; label: string; decorative?: boolean }) {
  // DSH hides trailing icons when hovering the row; the visible hint is in its hover card.
  return h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", role: decorative ? undefined : "img",
    "aria-label": decorative ? undefined : label, "aria-hidden": decorative || undefined,
    "data-bureau-session-role": decorative ? undefined : kind, fill: "none", stroke: "currentColor", strokeWidth: 1.3,
    strokeLinecap: "round", strokeLinejoin: "round" },
  h("path", { d: kind === "coordinator" ? "M2 13h12M3 13V7l5-4 5 4v6M6 8v3m4-3v3" :
    "M13.2 13c0-2.2-2.3-3.5-5.2-3.5S2.8 10.8 2.8 13M8 3a2.2 2.2 0 1 0 0 4.4A2.2 2.2 0 0 0 8 3Z" }))
}
