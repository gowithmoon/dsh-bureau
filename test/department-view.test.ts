import { expect, it } from "vitest"
import { departmentColorName, departmentColors, departmentDraft, departmentSave, prepareDefaultReplacement, initialDefaultRecipients,
  restoredBuiltins } from "../src/client/department-view.js"
import type { DepartmentView } from "../src/shared/directory.js"

const engineering: DepartmentView = { id: "engineering", name: "Engineering", duty: "Build", defaultPersona: "Engineer",
  defaultSkills: ["review"], defaultMcp: [], color: "#Ab1234", order: 2, builtin: true, createdAt: 0, updatedAt: 0,
  unavailableSkills: [], unavailableMcp: [] }

it("keeps the saved custom swatch available and omits its value on an unrelated edit", () => {
  const base = departmentDraft(engineering, [])

  expect(departmentColors(base.color)).toContain("#Ab1234")
  expect(departmentSave(engineering.id, base, { ...base, duty: "Build and ship" }, "2")).toEqual({
    command: { action: "department.update", id: "engineering", input: { duty: "Build and ship" } },
  })
  expect(departmentSave(engineering.id, base, { ...base, color: "" }, "2")).toEqual({
    command: { action: "department.update", id: "engineering", input: { color: "" } },
  })
})

it("identifies preset, custom and unset swatches without exposing their hex labels", () => {
  expect(departmentColorName("#3D6FD6")).toBe("blueColor")
  expect(departmentColorName(engineering.color)).toBe("customColor")
  expect(departmentColorName("")).toBe("noColor")
})

it("creates a department after the highest sort order and rejects a blank sort order", () => {
  const base = departmentDraft(undefined, [engineering])
  const draft = { ...base, name: "  Product  " }

  expect(departmentSave(undefined, base, draft, String(base.order))).toEqual({
    command: { action: "department.create", input: { name: "Product", duty: "", defaultPersona: "",
      defaultSkills: [], defaultMcp: [], color: "", order: 3 } },
  })
  expect(departmentSave(undefined, base, draft, "")).toEqual({ error: "invalid_order" })
})

it("preselects department members but confirms only current selected people and checked fields", () => {
  const employees = [{ id: "ada", name: "Ada", title: "Engineer", departmentIds: ["engineering", "design"] },
    { id: "mei", name: "Mei", title: "Designer", departmentIds: ["design"] },
    { id: "noah", name: "Noah", title: "Reviewer", departmentIds: ["engineering"] }]

  expect(initialDefaultRecipients("engineering", employees)).toEqual(["ada", "noah"])
  expect(prepareDefaultReplacement("engineering", employees, ["ada", "mei", "gone"], [])).toBeUndefined()
  expect(prepareDefaultReplacement("engineering", employees, ["ada", "mei", "gone"], ["mcp"])).toEqual({
    command: { action: "department.apply", id: "engineering", employeeIds: ["ada", "mei"], fields: ["mcp"], confirmed: true },
    recipients: [employees[0], employees[1]],
  })
})

it("counts only newly returned built-in templates after restore", () => {
  const design = { ...engineering, id: "design" }
  const custom = { ...engineering, id: "custom", builtin: false }

  expect(restoredBuiltins([engineering], [engineering, custom])).toBe(0)
  expect(restoredBuiltins([engineering], [engineering, design, custom])).toBe(1)
})
