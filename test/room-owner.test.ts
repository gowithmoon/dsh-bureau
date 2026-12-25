import { afterEach, expect, it, vi } from "vitest"
import { openRoomOwner, openRoomTask } from "../src/client/coordinator-request.js"

const signal = new AbortController().signal

afterEach(() => vi.unstubAllGlobals())

function stubCoordinator(...responses: Response[]) {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  const fetch = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>()
  for (const response of responses) fetch.mockResolvedValueOnce(response)
  vi.stubGlobal("fetch", fetch)
  return fetch
}

it("opens the task room's owner coordinator session in native chat", async () => {
  const fetch = stubCoordinator(Response.json({}))
  const openNative = vi.fn(async () => {})

  await openRoomOwner("owner-1", openNative)(signal)

  expect(fetch).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ method: "POST", body: '{"action":"open","sessionId":"owner-1"}' }))
  expect(openNative).toHaveBeenCalledExactlyOnceWith("owner-1", signal)
})

it("reports that a missing owner conversation no longer exists without navigating", async () => {
  stubCoordinator(Response.json({ code: "session_not_found" }, { status: 404 }))
  const openNative = vi.fn(async () => {})

  await expect(openRoomOwner("owner-1", openNative)(signal)).resolves.toBe("sessionNotFound")
  expect(openNative).not.toHaveBeenCalled()
})

it("retries temporary owner opening failures with the same session ID and then navigates", async () => {
  const fetch = stubCoordinator(Response.json({ code: "open_failed" }, { status: 500 }), Response.json({}))
  const openNative = vi.fn(async () => {})
  const attempt = openRoomOwner("owner-1", openNative)

  await expect(attempt(signal)).resolves.toBe("roomOwnerOpenFailed")
  expect(openNative).not.toHaveBeenCalled()
  await expect(attempt(new AbortController().signal)).resolves.toBeUndefined()

  expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)))).toEqual([
    { action: "open", sessionId: "owner-1" }, { action: "open", sessionId: "owner-1" },
  ])
  expect(openNative).toHaveBeenCalledExactlyOnceWith("owner-1", expect.any(AbortSignal))
})

it("offers generic feedback for an unrecognized failure without navigating", async () => {
  stubCoordinator(Response.json({ code: "unexpected_code" }, { status: 500 }))
  const openNative = vi.fn(async () => {})

  await expect(openRoomOwner("owner-1", openNative)(signal)).resolves.toBe("failed")
  expect(openNative).not.toHaveBeenCalled()
})

it("releases the owner open on timeout during native refresh, blocks late navigation, and retries the same owner", async () => {
  const fetch = stubCoordinator(Response.json({}), Response.json({}))
  let finishRefresh!: () => void
  let startRefresh!: () => void
  const refresh = new Promise<void>(resolve => { finishRefresh = resolve })
  const refreshStarted = new Promise<void>(resolve => { startRefresh = resolve })
  const navigate = vi.fn()
  const openNative = vi.fn(async (id: string, signal: AbortSignal) => {
    if (openNative.mock.calls.length === 1) {
      startRefresh()
      await refresh
    }
    if (!signal.aborted) navigate(id)
  })
  const controller = new AbortController()
  const attempt = openRoomOwner("owner-1", openNative)
  const result = vi.fn()
  void attempt(controller.signal).then(result)
  await refreshStarted

  controller.abort(new DOMException("Timed out", "TimeoutError"))
  await vi.waitFor(() => expect(result).toHaveBeenCalledExactlyOnceWith("roomOwnerOpenFailed"))
  expect(navigate).not.toHaveBeenCalled()

  await expect(attempt(signal)).resolves.toBeUndefined()
  finishRefresh()
  await openNative.mock.results[0]!.value
  expect(navigate).toHaveBeenCalledExactlyOnceWith("owner-1")
  expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)))).toEqual([
    { action: "open", sessionId: "owner-1" }, { action: "open", sessionId: "owner-1" },
  ])
})

it("allows retry when native chat fails to open after the coordinator responds successfully", async () => {
  stubCoordinator(Response.json({}), Response.json({}))
  const openNative = vi.fn<(id: string, signal: AbortSignal) => Promise<void>>()
    .mockRejectedValueOnce(new Error("open_failed")).mockResolvedValueOnce(undefined)
  const attempt = openRoomOwner("owner-1", openNative)

  await expect(attempt(signal)).resolves.toBe("roomOwnerOpenFailed")
  await expect(attempt(signal)).resolves.toBeUndefined()
  expect(openNative.mock.calls).toEqual([["owner-1", signal], ["owner-1", signal]])
})

it("times out a task approval open during refresh, then allows retry without late navigation", async () => {
  const post = stubCoordinator()
  let finishRefresh!: () => void
  const refresh = new Promise<void>(resolve => { finishRefresh = resolve })
  const navigate = vi.fn()
  const openNative = vi.fn(async (id: string, signal: AbortSignal) => {
    if (openNative.mock.calls.length === 1) await refresh
    if (!signal.aborted) navigate(id)
  })
  const controller = new AbortController()
  const attempt = openRoomTask("task-1", controller.signal, openNative)
  controller.abort(new DOMException("Timed out", "TimeoutError"))
  await expect(attempt).rejects.toMatchObject({ name: "TimeoutError" })
  expect(navigate).not.toHaveBeenCalled()

  await openRoomTask("task-1", signal, openNative)
  finishRefresh()
  await openNative.mock.results[0]!.value
  expect(navigate).toHaveBeenCalledExactlyOnceWith("task-1")
  expect(post).not.toHaveBeenCalled()
})
