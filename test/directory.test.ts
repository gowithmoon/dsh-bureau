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

it("validates employee assignments, preserves old unavailable capabilities, and requires confirmation to delete", async () => {
  let skills = ["research"]
  const deleted: string[] = []
  const directory = createDirectory({ storage: memoryBureauStorage(), skills: { list: async () => skills.map(name => ({ name, description: "" })) },
    mcp: { list: async () => ["local"] }, async onEmployeeDelete(id) { deleted.push(id) } })
  const create = (input: Record<string, unknown>) => directory.execute({ action: "employee.create", input })
  await expect(create({ name: "   " })).rejects.toMatchObject({ code: "invalid_name" })
  await expect(create({ name: "a".repeat(81) })).rejects.toMatchObject({ code: "invalid_name" })
  await expect(create({ name: "Lin", departmentIds: ["absent"] })).rejects.toMatchObject({ code: "unknown_department" })
  await expect(create({ name: "Lin", mcp: ["absent"] })).rejects.toMatchObject({ code: "unknown_mcp" })
  await expect(create({ name: "Lin", skills: ["absent"] })).rejects.toMatchObject({ code: "unknown_skill" })
  const { employees: [record] } = await create({ name: " Lin ", departmentIds: ["quality", "product", "quality"],
    skills: ["research", "research"], mcp: ["local"] })
  expect(record).toMatchObject({ name: "Lin", departmentIds: ["quality", "product"], skills: ["research"], unavailableSkills: [] })
  const id = record!.id
  await expect(create({ name: " lIN " })).rejects.toMatchObject({ code: "duplicate_employee_name" })
  skills = []
  await expect(directory.execute({ action: "employee.update", id, input: { title: "Lead" } }))
    .resolves.toMatchObject({ employees: [{ title: "Lead", unavailableSkills: ["research"] }] })
  await expect(directory.execute({ action: "employee.toggle", id, disabled: true }))
    .resolves.toMatchObject({ employees: [{ disabled: true }] })
  await expect(directory.execute({ action: "department.delete", id: "quality", confirmed: true }))
    .resolves.toMatchObject({ employees: [{ id, departmentIds: ["product"] }] })
  await expect(directory.execute({ action: "employee.delete", id })).rejects.toMatchObject({ code: "confirmation_required" })
  expect(deleted).toEqual([])
  await expect(directory.execute({ action: "employee.delete", id, confirmed: true })).resolves.toMatchObject({ employees: [] })
  expect(deleted).toEqual([id])
})

it("copies templates and applies only selected defaults to selected employees", async () => {
  const directory = createDirectory({ storage: memoryBureauStorage(), skills: { list: async () => [{ name: "review", description: "Review a change" }] }, mcp: { list: async () => [] } })
  let state = await directory.execute({ action: "department.create", input: { name: "Testing", duty: "Specialist",
    defaultPersona: "Initial", defaultSkills: ["review"], defaultMcp: [], order: -1 } })
  const template = state.departments[0]!
  state = await directory.execute({ action: "employee.create", input: { name: "First" }, templateId: template.id })
  const first = state.employees[0]!
  expect(first).toMatchObject({ title: "Specialist", persona: "Initial", skills: ["review"], departmentIds: [template.id] })
  await directory.execute({ action: "employee.create", input: { name: "Second", persona: "Other" } })
  state = await directory.execute({ action: "department.update", id: template.id, input: { defaultPersona: "New", defaultSkills: [] } })
  expect(state.employees.map(e => e.persona)).toEqual(["Initial", "Other"])
  state = await directory.execute({ action: "department.copy", id: template.id, lang: "en" })
  const copy = state.departments.find(d => d.name === "Testing (copy)")!
  expect(copy).toMatchObject({ builtin: false, defaultPersona: "New", defaultSkills: [] })
  expect(copy.id).not.toBe(template.id)
  state = await directory.execute({ action: "department.apply", id: copy.id, employeeIds: [first.id], fields: ["persona"], confirmed: true })
  expect(state.employees).toMatchObject([{ title: "Specialist", persona: "New", skills: ["review"] }, { persona: "Other" }])
})
