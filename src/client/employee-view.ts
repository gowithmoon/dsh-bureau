import type { Department, EmployeeInput } from "../shared/directory.js"

type EmployeeMembership = { id: string; departmentIds: readonly string[] }

/** Department order comes from the directory; missing memberships count as unassigned. */
export function employeeGroups<E extends EmployeeMembership, D extends { id: string }>(employees: readonly E[], departments: readonly D[]) {
  const groups = new Map(departments.map(department => [department.id, { department, rows: [] as { id: string; employee: E }[] }]))
  const unassigned = { department: undefined, rows: [] as { id: string; employee: E }[] }
  for (const employee of employees) {
    const memberships = [...new Set(employee.departmentIds)].flatMap(id => {
      const group = groups.get(id)
      return group ? [group] : []
    })
    for (const group of memberships.length ? memberships : [unassigned]) {
      group.rows.push({ id: `bureau-employee-${encodeURIComponent(JSON.stringify([group.department?.id ?? null, employee.id]))}`, employee })
    }
  }
  return [...groups.values(), unassigned].filter(({ rows }) => rows.length)
}

export function employeeMembershipOptions(departments: readonly Pick<Department, "id" | "name">[],
  selected: readonly string[], removed: readonly string[]) {
  const available = new Set(departments.map(({ id }) => id))
  return [...departments.map(({ id, name }) => ({ value: id, text: name })),
    ...[...new Set([...selected, ...removed])].filter(id => !available.has(id))
      .map(value => ({ value, text: value, unavailable: true }))]
}

export interface EmployeeDraft {
  draft: EmployeeInput
  template?: { id: string; before: EmployeeInput }
}

export function selectEmployeeTemplate({ draft, template }: EmployeeDraft,
  department?: Pick<Department, "id" | "duty" | "defaultPersona" | "defaultSkills" | "defaultMcp">): EmployeeDraft {
  const before = template?.before ?? draft
  let departmentIds = draft.departmentIds
  if (template && !before.departmentIds.includes(template.id)) departmentIds = departmentIds.filter(id => id !== template.id)
  if (!department) {
    const { title, persona, skills, mcp } = before
    return { draft: { ...draft, title, persona, skills, mcp, departmentIds } }
  }
  return { template: { id: department.id, before }, draft: { ...draft, title: department.duty, persona: department.defaultPersona,
    skills: department.defaultSkills, mcp: department.defaultMcp, departmentIds: [...new Set([...departmentIds, department.id])] } }
}
