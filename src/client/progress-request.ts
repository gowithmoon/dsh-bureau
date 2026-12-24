import type { Labels } from "../shared/coordinator.js"
import { sessionProgressPath, type SessionProgress } from "../shared/rooms.js"

export async function readSessionProgress(sessionId: string, signal: AbortSignal): Promise<
  { kind: "access-denied" } | { kind: "loaded"; snapshot: SessionProgress; labels: Partial<Labels> }
> {
  const url = new URL(sessionProgressPath, document.baseURI)
  url.searchParams.set("sessionId", sessionId)
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal })
  if (response.status === 401 || response.status === 403) return { kind: "access-denied" }
  if (!response.ok) throw new Error("Progress unavailable")
  const { labels, ...snapshot } = await response.json() as SessionProgress & { labels: Partial<Labels> }
  return { kind: "loaded", snapshot, labels }
}
