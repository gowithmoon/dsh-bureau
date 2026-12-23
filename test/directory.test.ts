import { expect, it } from "vitest"
import { createDirectory } from "../src/host/directory.js"
import { memoryBureauStorage } from "../src/host/bureau-storage.js"

it("seeds the initial language once and restores only missing built-ins", async () => {
  const storage = memoryBureauStorage()
  const open = () => createDirectory({ storage, skills: { list: async () => [] }, mcp: { list: async () => [] } })
  const first = open()
  const snapshot = await first.read("en")
  expect(snapshot.departments).toHaveLength(9)
  expect(snapshot.departments[0]).toMatchObject({ id: "product", name: "Product" })
  await first.execute({ action: "department.update", id: "product", input: { name: "Edited" } })
  await first.execute({ action: "department.delete", id: "engineering", confirmed: true })
  const restarted = open()
  expect((await restarted.read("zh")).departments).toHaveLength(8)
  const restored = await restarted.execute({ action: "department.restore", lang: "zh" })
  expect(restored.departments).toHaveLength(9)
  expect(restored.departments[0]?.name).toBe("Edited")
  expect(restored.departments[1]?.name).toBe("Engineering")
})
