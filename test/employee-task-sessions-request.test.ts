import { afterEach, expect, it, vi } from "vitest"
import { readEmployeeTaskSessions, watchEmployeeTaskSessions } from "../src/client/employee-task-sessions-request.js"

afterEach(() => vi.unstubAllGlobals())

it("reads task sessions for the selected employee and distinguishes denial, deletion and retryable failures", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/prefix/" })
  const sessions = [{ roomId: "work", title: "Work", archived: true, sessionId: null, current: null }]
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ unexpected: true }))
    .mockResolvedValueOnce(Response.json(sessions))
  vi.stubGlobal("fetch", fetch)
  const signal = new AbortController().signal
  const read = () => readEmployeeTaskSessions("member / one", signal)
  await expect(read()).resolves.toEqual({ kind: "denied" })
  await expect(read()).resolves.toEqual({ kind: "missing" })
  await expect(read()).rejects.toThrow()
  await expect(read()).rejects.toThrow()
  await expect(read()).resolves.toEqual({ kind: "loaded", sessions })
  expect(fetch).toHaveBeenLastCalledWith(new URL("https://bureau.test/prefix/api/bureau/directory/task-sessions?employeeId=member+%2F+one"), {
    credentials: "same-origin", cache: "no-store", signal,
  })
})

it("recovers from a transient read failure without waiting for a new room event and stops on close", async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([])).mockImplementationOnce(() => new Promise(() => {}))
    vi.stubGlobal("fetch", fetch)
    let activity: (() => void) | undefined
    const publish = vi.fn()
    const dispose = watchEmployeeTaskSessions("member", publish, updated => {
      activity = updated
      return () => { activity = undefined }
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(publish.mock.calls).toEqual([[{ kind: "failed" }]])
    await vi.advanceTimersByTimeAsync(2000)
    expect(publish.mock.calls).toEqual([[{ kind: "failed" }], [{ kind: "loaded", sessions: [] }]])
    activity?.()
    const inFlight: AbortSignal = fetch.mock.calls[2]?.[1]?.signal
    activity?.()
    expect(fetch).toHaveBeenCalledTimes(3)
    dispose()
    expect(inFlight.aborted).toBe(true)
    expect(activity).toBeUndefined()
    await vi.advanceTimersByTimeAsync(4000)
    expect(fetch).toHaveBeenCalledTimes(3)
  } finally { vi.useRealTimers() }
})
