import { afterEach, expect, it, vi } from "vitest"
import { coordinatorRequest } from "../src/client/coordinator-request.js"

afterEach(() => vi.unstubAllGlobals())

it("distinguishes an unavailable coordinator route from a failed read and can retry", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  const snapshot = { labels: { room: "Projects" }, conversations: [], workspaces: [] }
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response("<h1>Not found</h1>", { status: 404 }))
    .mockResolvedValueOnce(new Response("Starting", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ code: "operation_failed" }, { status: 500 }))
    .mockResolvedValueOnce(Response.json(snapshot)))

  const read = () => coordinatorRequest(new AbortController().signal)
  await expect(read()).rejects.toMatchObject({ message: "bureau_unavailable" })
  await expect(read()).rejects.toMatchObject({ message: "bureau_unavailable" })
  await expect(read()).rejects.toMatchObject({ message: "operation_failed" })
  await expect(read()).resolves.toEqual(snapshot)
})
