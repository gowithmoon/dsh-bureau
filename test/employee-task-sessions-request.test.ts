import { afterEach, expect, it, vi } from "vitest"
import { readEmployeeTaskSessions } from "../src/client/employee-task-sessions-request.js"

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
