import { directoryNameLimit } from "../shared/directory.js"
import type { DefaultField, DepartmentInput, DepartmentView, DirectoryCommand, EmployeeView } from "../shared/directory.js"
import { changedDirectoryFields } from "./directory-diff.js"

const colorEntries = [
  ["", "noColor"], ["#3d6fd6", "blueColor"], ["#c2611f", "orangeColor"], ["#2f8f6b", "greenColor"],
  ["#8a6a12", "ochreColor"], ["#b03a64", "roseColor"], ["#4f7a8c", "blueGrayColor"],
  ["#5e7f2e", "oliveColor"], ["#7a5bb5", "purpleColor"],
] as const
const colorNames = new Map<string, typeof colorEntries[number][1]>(colorEntries)
const palette = [...colorNames.keys()]

export function departmentColorName(color = "") {
  return colorNames.get(color.toLowerCase()) ?? "customColor"
}

export function departmentColors(saved?: string): readonly string[] {
  if (!saved) return palette
  // Offer the original value, including its casing, without displaying duplicate swatches.
  return departmentColorName(saved) !== "customColor" ? palette.map(color => color === saved.toLowerCase() ? saved : color)
    : [...palette, saved]
}

export function departmentDraft(department: DepartmentView | undefined, departments: readonly DepartmentView[]): DepartmentInput {
  return { name: department?.name ?? "", duty: department?.duty ?? "", defaultPersona: department?.defaultPersona ?? "",
    defaultSkills: department?.defaultSkills ?? [], defaultMcp: department?.defaultMcp ?? [], color: department?.color ?? "",
    order: department?.order ?? (departments.length ? Math.max(...departments.map(item => item.order)) + 1 : 0) }
}

type Save = { error: "invalid_name" | "invalid_order" } | { command: Extract<DirectoryCommand, { action: "department.update" | "department.create" }> }

export function departmentSave(id: string | undefined, base: DepartmentInput, draft: DepartmentInput, orderText: string): Save {
  const name = draft.name.trim()
  if (!name || name.length > directoryNameLimit) return { error: "invalid_name" }
  const order = Number(orderText)
  if (!orderText.trim() || !Number.isSafeInteger(order)) return { error: "invalid_order" }
  const input = { ...draft, name, order }
  if (id === undefined) return { command: { action: "department.create", input } }

  return { command: { action: "department.update", id, input: changedDirectoryFields(base, input) } }
}

export const defaultFields: readonly DefaultField[] = ["persona", "skills", "mcp"]

type Member = Pick<EmployeeView, "id" | "name" | "departmentIds">

export function initialDefaultRecipients(id: string, employees: readonly Member[]) {
  return employees.filter(employee => employee.departmentIds.includes(id)).map(employee => employee.id)
}

export function prepareDefaultReplacement<E extends Member>(id: string, employees: readonly E[], selected: readonly string[], fields: readonly string[]) {
  const recipients = employees.filter(employee => selected.includes(employee.id))
  const checked = defaultFields.filter(field => fields.includes(field))
  if (!recipients.length || !checked.length) return undefined
  const command: Extract<DirectoryCommand, { action: "department.apply" }> = {
    action: "department.apply", id, employeeIds: recipients.map(employee => employee.id), fields: checked, confirmed: true,
  }
  return { command, recipients }
}

type DepartmentSource = Pick<DepartmentView, "id" | "builtin">

export function restoredBuiltins(before: readonly DepartmentSource[], after: readonly DepartmentSource[]) {
  const existing = new Set(before.map(department => department.id))
  return after.filter(department => department.builtin && !existing.has(department.id)).length
}
