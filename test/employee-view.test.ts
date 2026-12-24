import { describe, expect, it } from "vitest"
import { employeeGroups, employeeMembershipOptions, selectEmployeeTemplate } from "../src/client/employee-view.js"

describe("employee table", () => {
  it("keeps department order, repeats members with distinct row ids, and puts unassigned last", () => {
    const groups = employeeGroups([
      { id: "lee", departmentIds: ["build", "ops", "build"] },
      { id: "ari", departmentIds: ["removed"] },
    ], [{ id: "ops" }, { id: "empty" }, { id: "build" }])
    expect(groups.map(group => [group.department?.id, group.rows.map(row => row.employee.id)])).toEqual([
      ["ops", ["lee"]], ["build", ["lee"]], [undefined, ["ari"]],
    ])
    const rowIds = groups.flatMap(group => group.rows.map(row => row.id))
    expect(new Set(rowIds).size).toBe(3)
    expect(rowIds[0]).toBe(employeeGroups([{ id: "lee", departmentIds: ["ops"] }], [{ id: "ops" }])[0].rows[0].id)
  })

  it("replaces template fields on each selection and restores their original values on clearing", () => {
    const original = { name: "Lee", title: "My title", persona: "My persona", skills: ["mine"], mcp: ["mcp-mine"],
      departmentIds: ["ops"], disabled: false }
    const build = { id: "build", duty: "Build", defaultPersona: "Builder", defaultSkills: ["build"], defaultMcp: ["build-mcp"] }
    const ops = { id: "ops", duty: "Ops", defaultPersona: "Operator", defaultSkills: ["ops"], defaultMcp: [] }
    const first = selectEmployeeTemplate({ draft: original }, build)
    expect(first.draft).toEqual({ ...original, title: "Build", persona: "Builder", skills: ["build"], mcp: ["build-mcp"], departmentIds: ["ops", "build"] })
    const second = selectEmployeeTemplate({ ...first, draft: { ...first.draft, name: "Lee S.", departmentIds: ["ops", "build", "sales"] } }, ops)
    expect(second.draft).toEqual({ ...original, name: "Lee S.", title: "Ops", persona: "Operator", skills: ["ops"], mcp: [], departmentIds: ["ops", "sales"] })
    expect(selectEmployeeTemplate(second).draft).toEqual({ ...original, name: "Lee S.", departmentIds: ["ops", "sales"] })
  })
})

it("keeps an unavailable department visible after it is unchecked", () => {
  const departments = [{ id: "current", name: "Current" }]
  expect(employeeMembershipOptions(departments, ["current", "removed"], [])).toEqual(
    employeeMembershipOptions(departments, ["current"], ["removed"]))
  expect(employeeMembershipOptions(departments, ["current"], ["removed"])).toEqual([
    { value: "current", text: "Current" }, { value: "removed", text: "removed", unavailable: true },
  ])
})
