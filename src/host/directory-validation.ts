import { directoryNameLimit, type DepartmentInput, type Department, type Employee, type EmployeeInput } from "../shared/directory.js"
import { StorageError } from "./storage.js"

type Code = "invalid_input" | "invalid_name" | "unknown_employee" | "unknown_department" | "unknown_skill" | "unknown_mcp" | "duplicate_employee_name" | "confirmation_required"
export class DirectoryError extends Error {
  constructor(readonly code: Code, readonly field?: string, readonly value?: string) { super(code) }
}
export function fail(code: Code = "invalid_input", field?: string, value?: string): never { throw new DirectoryError(code, field, value) }
export function object(value: unknown, field?: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("invalid_input", field)
  return value as Record<string, unknown>
}
function name(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim() || raw.trim().length > directoryNameLimit) fail("invalid_name", "name")
  return raw.trim()
}
export function text(raw: unknown, max = 16000, field?: string) {
  if (typeof raw !== "string" || raw.length > max) fail("invalid_input", field)
  return raw
}
export function bool(raw: unknown, field?: string) { if (typeof raw !== "boolean") fail("invalid_input", field); return raw }
function integer(raw: unknown) { if (typeof raw !== "number" || !Number.isSafeInteger(raw)) fail(); return raw }
export function list(raw: unknown, field?: string): string[] {
  if (!Array.isArray(raw) || raw.length > 2000) fail("invalid_input", field)
  return [...new Set(raw.map(item => { const val = text(item, 512, field); if (!val) fail("invalid_input", field); return val }))]
}
export function employeeInput(raw: unknown): EmployeeInput {
  const o = object(raw)
  return { name: name(o.name), title: text(o.title, undefined, "title"), persona: text(o.persona, undefined, "persona"),
    departmentIds: list(o.departmentIds, "departmentIds"), skills: list(o.skills, "skills"), mcp: list(o.mcp, "mcp"),
    disabled: bool(o.disabled, "disabled") }
}
export function departmentInput(raw: unknown): DepartmentInput {
  const o = object(raw)
  const color = o.color === undefined || o.color === "" ? undefined : text(o.color, 7)
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) fail()
  return { name: name(o.name), duty: text(o.duty), defaultPersona: text(o.defaultPersona),
    defaultSkills: list(o.defaultSkills), defaultMcp: list(o.defaultMcp), color, order: integer(o.order) }
}
function identity(o: Record<string, unknown>) {
  const id = text(o.id, 128)
  if (!/^[a-z0-9-]+$/.test(id)) fail()
  return { id, createdAt: integer(o.createdAt), updatedAt: integer(o.updatedAt) }
}
function persisted<T>(decode: () => T): T {
  try { return decode() } catch { throw new StorageError("storage_invalid") }
}
export function decodeEmployee(raw: unknown): Employee {
  return persisted(() => ({ ...employeeInput(raw), ...identity(object(raw)) }))
}
export function decodeDepartment(raw: unknown): Department {
  return persisted(() => ({ ...departmentInput(raw), ...identity(object(raw)), builtin: bool(object(raw).builtin) }))
}
