import { expect, it, vi } from "vitest"
import { readRoomDetails } from "../src/client/room-request.js"

it("reads participant summaries from the detail response and rejects an invalid member state", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  const member = { employeeId: "lin", sessionId: "task-lin", disabled: false, state: "awaiting_approval",
    queuedWakes: 2, startedAt: 1234, pendingApprovalToolName: "bash" }
  const detail = { room: { id: "launch" }, participants: [{ id: "lin" }], progress: null, memberStatus: [member], stoppable: true }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(Response.json({ ...detail, memberStatus: [{ ...member, state: "guessed" }] }))
    .mockResolvedValueOnce(Response.json({ ...detail, stoppable: "no" }))
  vi.stubGlobal("fetch", fetch)
  const signal = new AbortController().signal
  try {
    expect(await readRoomDetails("launch", signal)).toEqual(detail)
    expect(fetch).toHaveBeenCalledWith(new URL("https://bureau.test/api/bureau/rooms?id=launch"), expect.objectContaining({ signal }))
    await expect(readRoomDetails("launch", signal)).rejects.toThrow()
    await expect(readRoomDetails("launch", signal)).rejects.toThrow()
  } finally { vi.unstubAllGlobals() }
})
