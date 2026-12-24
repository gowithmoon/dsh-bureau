import { expect, it, vi } from "vitest"
import { openEmployeeDirect } from "../src/client/direct-open.js"

it.each([{}, { workspaceId: "workspace-1" }])("retries native open without requesting another direct session (%j)", async selection => {
  const url = new URL("https://bureau.test/api/bureau/direct")
  const signal = new AbortController().signal
  const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ sessionId: "session-1" }))
  const open = vi.fn().mockRejectedValueOnce(new Error("open_failed")).mockResolvedValueOnce(undefined)
  const first = await openEmployeeDirect(url, { employeeId: "employee-1", ...selection }, signal, open, post)
  expect(first).toEqual({ kind: "failed", error: "directFailed", retry: { employeeId: "employee-1", sessionId: "session-1" } })
  if (first.kind !== "failed") throw new Error("Expected a failed native open")
  expect(await openEmployeeDirect(url, first.retry, signal, open, post)).toEqual({ kind: "opened" })
  expect(open.mock.calls.map(([id]) => id)).toEqual(["session-1", "session-1"])
  expect(post).toHaveBeenCalledTimes(1)
  expect(JSON.parse(String(post.mock.calls[0]?.[1]?.body))).toEqual({ employeeId: "employee-1", ...selection })
})

it("keeps a workspace rejection distinct from a native navigation failure", async () => {
  const target = { employeeId: "employee-1", workspaceId: "stale" }
  const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: "invalid_workspace" }, { status: 400 }))
  const open = vi.fn()
  expect(await openEmployeeDirect(new URL("https://bureau.test/api/bureau/direct"), target,
    new AbortController().signal, open, post)).toEqual({ kind: "failed", error: "directInvalidWorkspace", retry: target })
  expect(open).not.toHaveBeenCalled()
})
