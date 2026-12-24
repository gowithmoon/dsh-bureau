import { expect, it } from "vitest"
import { createDirect } from "../src/host/direct.js"
import { memoryBureauStorage } from "../src/host/bureau-storage.js"

it("requires a registered workspace once and reopens the durable session after restart", async () => {
  const storage = memoryBureauStorage()
  const created: string[] = [], resumed: string[] = []
  const deps = { storage: async () => storage, employee: () => ({ disabled: false }),
    workspaces: () => [{ id: "registered", path: "/registered", title: "Registered" }],
    async create(workspaceId: string, sessionId: string) { created.push(workspaceId); return { sessionId, agentPreset: "default" } },
    async resume(id: string) { resumed.push(id) },
  }
  const first = createDirect(deps)
  expect(await first.open("employee")).toEqual({ workspaces: deps.workspaces() })
  await expect(first.open("employee", "unregistered")).rejects.toMatchObject({ code: "invalid_workspace" })
  const [{ sessionId }, reused] = await Promise.all([first.open("employee", "registered"), first.open("employee", "registered")])
  expect(sessionId).toBeTruthy()
  expect(reused).toEqual({ sessionId })
  const reopened = createDirect(deps)
  expect(await reopened.binding(sessionId!)).toMatchObject({ employeeId: "employee", cwd: "/registered", preset: "default" })
  expect(await reopened.open("employee")).toEqual({ sessionId })
  expect(created).toEqual(["registered"])
  expect(resumed).toEqual([sessionId, sessionId])
  await reopened.removeEmployee("employee")
  const afterDelete = createDirect(deps)
  expect(await afterDelete.binding(sessionId!)).toBeUndefined()
  expect(await afterDelete.employeeFor(sessionId!)).toBeUndefined()
  expect(await afterDelete.wasMember(sessionId!)).toBe(true)
  expect(await afterDelete.wasMember("ordinary-session")).toBe(false)
})
