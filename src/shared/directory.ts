export const directoryPath = "bureau/directory"
export const directoryNameLimit = 80
export type Language = "zh" | "en"
export interface EmployeeInput {
  name: string; title: string; persona: string; departmentIds: string[]; skills: string[]; mcp: string[]; disabled: boolean
}
export interface DepartmentInput {
  name: string; duty: string; defaultPersona: string; defaultSkills: string[]; defaultMcp: string[]; color?: string; order: number
}
interface RecordIdentity { id: string; createdAt: number; updatedAt: number }
export type Employee = EmployeeInput & RecordIdentity
export type Department = DepartmentInput & RecordIdentity & { builtin: boolean }
interface Availability { unavailableSkills: string[]; unavailableMcp: string[] }
export type EmployeeView = Employee & Availability
export type DepartmentView = Department & Availability
export interface CapabilityDirectory { skills: string[]; mcp: string[]; warnings: ("skills" | "mcp")[] }
export interface DirectorySnapshot { employees: EmployeeView[]; departments: DepartmentView[]; capabilities: CapabilityDirectory }
export type DefaultField = "persona" | "skills" | "mcp"
export type DirectoryCommand = { lang?: Language } & (
  | { action: "employee.create"; input: EmployeeInput; templateId?: string }
  | { action: "employee.update"; id: string; input: Partial<EmployeeInput> }
  | { action: "employee.toggle"; id: string; disabled: boolean }
  | { action: "employee.delete"; id: string; confirmed: true }
  | { action: "department.create"; input: DepartmentInput }
  | { action: "department.update"; id: string; input: Partial<DepartmentInput> }
  | { action: "department.copy"; id: string }
  | { action: "department.delete"; id: string; confirmed: true }
  | { action: "department.restore" }
  | { action: "department.apply"; id: string; employeeIds: string[]; fields: DefaultField[]; confirmed: true }
 )
