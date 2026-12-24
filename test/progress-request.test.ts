import { afterEach, expect, it, vi } from "vitest"
import { readSessionProgress } from "../src/client/progress-request.js"

afterEach(() => vi.unstubAllGlobals())

it("distinguishes denied access and a failed progress read, and can retry", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/chat" })
  const snapshot = { kind: "task", rooms: [{ id: "room-1", title: "Build", progress: null }] }
  const labels = { room: "Project", progress: "Progress" }
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response("Not signed in", { status: 401 }))
    .mockResolvedValueOnce(new Response("Not allowed", { status: 403 }))
    .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...snapshot, labels }))
  vi.stubGlobal("fetch", fetch)

  const signal = new AbortController().signal
  const read = () => readSessionProgress("session / one", signal)
  await expect(read()).resolves.toEqual({ kind: "access-denied" })
  await expect(read()).resolves.toEqual({ kind: "access-denied" })
  await expect(read()).rejects.toThrow("Progress unavailable")
  await expect(read()).resolves.toEqual({ kind: "loaded", snapshot, labels })
  expect(fetch).toHaveBeenLastCalledWith(new URL("https://bureau.test/api/bureau/rooms/session-progress?sessionId=session+%2F+one"), {
    credentials: "same-origin", cache: "no-store", signal,
  })
})
