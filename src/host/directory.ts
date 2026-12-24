import { randomUUID } from "node:crypto"
import { directoryNameLimit, type CapabilityDirectory, type Department, type DirectorySnapshot, type Employee, type Language } from "../shared/directory.js"
import type { BureauStorage } from "./bureau-storage.js"
import { builtinDepartments } from "./directory-seeds.js"
import { bool, decodeDepartment, decodeEmployee, departmentInput, employeeInput, fail, list, object, text } from "./directory-validation.js"
import { createVersionedStore, serialQueue, StorageError } from "./storage.js"

interface SkillSummary { name: string; description: string }
interface Dependencies {
  storage: BureauStorage
  skills: { list(): Promise<readonly SkillSummary[]> }
  mcp: { list(): Promise<readonly string[]> }
  // #33/#28 install cleanup for participants, bindings and active turns. Never delete a DSH session here.
  onEmployeeDelete?(id: string): Promise<void>
  onEmployeeChange?(): void
}
interface SeedPrefs { departmentSeedVersion: 0 | 1; lang: Language }
export function createDirectory(deps: Dependencies) {
  const people = deps.storage.table("employees", decodeEmployee)
  const groups = deps.storage.table("departments", decodeDepartment)
  const prefs = createVersionedStore<SeedPrefs>(deps.storage.state("directory-prefs"), {
    version: 1, initial: () => ({ departmentSeedVersion: 0, lang: "en" }),
    decode(raw) {
      const v = raw as Partial<SeedPrefs> | null
      if (!v || (v.departmentSeedVersion !== 0 && v.departmentSeedVersion !== 1) || (v.lang !== "en" && v.lang !== "zh"))
        throw new StorageError("storage_invalid")
      return { departmentSeedVersion: v.departmentSeedVersion, lang: v.lang }
    },
  })
  const run = serialQueue()
  const records = <T extends { id: string }>(entries: [string, T][]) => new Map(entries.map(([key, record]) => {
    if (key !== record.id) throw new StorageError("storage_invalid")
    return [key, record]
  }))
  const readRecords = () => ({ employees: records(people.entries()), departments: records(groups.entries()) })
  async function catalog() {
    const load = async <T>(source: { list(): Promise<readonly T[]> }) => {
      try { return await source.list() } catch { return undefined }
    }
    const [skills, mcp] = await Promise.all([load(deps.skills), load(deps.mcp)])
    const warnings: CapabilityDirectory["warnings"] = []
    if (!skills) warnings.push("skills")
    if (!mcp) warnings.push("mcp")
    const skillSummaries = new Map<string, SkillSummary>()
    for (const { name, description } of skills ?? []) {
      if (!skillSummaries.has(name)) skillSummaries.set(name, { name, description })
    }
    return { skills: [...skillSummaries.keys()], skillSummaries: [...skillSummaries.values()], mcp: [...new Set(mcp)], warnings }
  }
  async function addMissing(lang: Language, current: Map<string, Department>) {
    for (const record of builtinDepartments(lang, Date.now())) if (!current.has(record.id)) await groups.put(record.id, record)
  }
  async function open(lang: Language) {
    const { employees, departments } = readRecords()
    let seed = await prefs.read()
    if (!seed.departmentSeedVersion) {
      // Persist the choice before the first seed write so a partial bootstrap can resume in the same language.
      const chosen = departments.size ? seed.lang : lang
      seed = await prefs.update(() => ({ departmentSeedVersion: 0, lang: chosen }))
      await addMissing(seed.lang, departments)
      seed = await prefs.update(v => ({ ...v, departmentSeedVersion: 1 }))
    }
    return { employees, departments: records(groups.entries()), seed }
  }
  function validateEmployee(record: Employee, previous: Employee | undefined, employees: Map<string, Employee>, departments: Map<string, Department>, cap: CapabilityDirectory) {
    const unknownDepartment = record.departmentIds.find(id => !departments.has(id))
    if (unknownDepartment !== undefined) fail("unknown_department", "departmentIds", unknownDepartment)
    const unknownSkill = record.skills.find(s => !cap.skills.includes(s) && !previous?.skills.includes(s))
    if (unknownSkill !== undefined) fail("unknown_skill", "skills", unknownSkill)
    const unknownMcp = record.mcp.find(s => !cap.mcp.includes(s) && !previous?.mcp.includes(s))
    if (unknownMcp !== undefined) fail("unknown_mcp", "mcp", unknownMcp)
    if ([...employees.values()].some(e => e.id !== record.id && e.name.toLowerCase() === record.name.toLowerCase()))
      fail("duplicate_employee_name", "name", record.name)
  }
  function snapshot({ skills, mcp, warnings }: CapabilityDirectory): DirectorySnapshot {
    const capabilities = { skills, mcp, warnings }
    const available = (skills: string[], mcp: string[]) => ({
      unavailableSkills: skills.filter(entry => !capabilities.skills.includes(entry)),
      unavailableMcp: mcp.filter(entry => !capabilities.mcp.includes(entry)),
    })
    return { capabilities,
      employees: people.entries().map(([, e]) => ({ ...e, ...available(e.skills, e.mcp) })),
      departments: groups.entries().map(([, d]) => ({ ...d, ...available(d.defaultSkills, d.defaultMcp) }))
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    }
  }
  return {
    async validateStorage() { readRecords(); await prefs.read() },
    withEmployeeRecords: run,
    setEmployees: (raw: unknown, lang: Language = "en") => run(async () => {
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return fail("invalid_input", "employees")
      const { employees, departments } = await open(lang)
      const cap = await catalog()
      const pending = new Map<string, Employee>()
      for (const value of raw) {
        const { id, ...fields } = object(value, "employees")
        const employeeId = id === undefined ? undefined : text(id, 128, "id")
        const previous = employeeId === undefined ? undefined : employees.get(employeeId) ?? fail("unknown_employee", "id", employeeId)
        const now = Date.now()
        const input = employeeInput({ title: "", persona: "", departmentIds: [], skills: [], mcp: [], disabled: false, ...previous, ...fields })
        const record = { ...input, id: previous?.id ?? randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now }
        validateEmployee(record, previous, employees, departments, cap)
        pending.set(record.id, record)
        employees.set(record.id, record)
      }
      for (const [id, record] of pending) await people.put(id, record)
      deps.onEmployeeChange?.()
      return { changedEmployees: [...pending.values()].map(({ id, name }) => ({ id, name })) }
    }),
    read: (lang: Language = "en") => run(async () => { await open(lang); return snapshot(await catalog()) }),
    listEmployees: ({ departmentId, includeDisabled }: { departmentId?: unknown; includeDisabled?: unknown }) => run(async () => {
      if (departmentId !== undefined && (typeof departmentId !== "string" || !departmentId || departmentId.length > 128))
        return fail("invalid_input", "departmentId")
      if (includeDisabled !== undefined && typeof includeDisabled !== "boolean") return fail("invalid_input", "includeDisabled")
      const { employees, departments } = await open("en")
      if (departmentId !== undefined && !departments.has(departmentId)) return fail("unknown_department", "departmentId", departmentId)
      return {
        employees: [...employees.values()].filter(item => (includeDisabled || !item.disabled) &&
          (departmentId === undefined || item.departmentIds.includes(departmentId))),
        departments: [...departments.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
      }
    }),
    readToolset: () => run(async () => {
      const { departments } = await open("en")
      const { skillSummaries, mcp, warnings } = await catalog()
      return {
        departments: [...departments.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
          .map(({ id, name, duty }) => ({ id, name, duty })),
        skills: skillSummaries,
        mcpServers: mcp.map(name => ({ name })),
        warnings,
      }
    }),
    execute: (raw: unknown) => run(async () => {
      const command = object(raw)
      const lang = command.lang === "zh" ? "zh" : "en"
      const { employees, departments, seed } = await open(lang)
      const cap = await catalog()
      const employee = (id: unknown) => employees.get(text(id, 128)) ?? fail("unknown_employee")
      const department = (id: unknown) => departments.get(text(id, 128)) ?? fail("unknown_department")
      const confirm = () => { if (command.confirmed !== true) fail("confirmation_required") }
      const checkCapabilities = (skills: string[], mcp: string[], previousSkills: string[] = [], previousMcp: string[] = []) => {
        if (skills.some(s => !cap.skills.includes(s) && !previousSkills.includes(s))) fail("unknown_skill")
        if (mcp.some(s => !cap.mcp.includes(s) && !previousMcp.includes(s))) fail("unknown_mcp")
      }
      const saveEmployee = (record: Employee, previous?: Employee) => {
        validateEmployee(record, previous, employees, departments, cap)
        return people.put(record.id, record)
      }
      const now = Date.now()
      const identity = () => ({ id: randomUUID(), createdAt: now, updatedAt: now })
      switch (command.action) {
        case "employee.create": {
          const template = command.templateId === undefined ? undefined : department(command.templateId)
          const input = employeeInput({ title: template?.duty ?? "", persona: template?.defaultPersona ?? "",
            departmentIds: template ? [template.id] : [], skills: template?.defaultSkills ?? [], mcp: template?.defaultMcp ?? [],
            disabled: false, ...object(command.input) })
          await saveEmployee({ ...input, ...identity() })
          break
        }
        case "employee.update": {
          const previous = employee(command.id)
          const input = employeeInput({ ...previous, ...object(command.input) })
          await saveEmployee({ ...previous, ...input, updatedAt: now }, previous)
          break
        }
        case "employee.toggle": {
          const previous = employee(command.id)
          await people.put(previous.id, { ...previous, disabled: bool(command.disabled), updatedAt: now })
          break
        }
        case "employee.delete": {
          confirm()
          const { id } = employee(command.id)
          await deps.onEmployeeDelete?.(id)
          await people.delete(id)
          break
        }
        case "department.create":
        case "department.update": {
          const previous = command.action === "department.update" ? department(command.id) : undefined
          const input = departmentInput({ ...previous, ...object(command.input) })
          checkCapabilities(input.defaultSkills, input.defaultMcp, previous?.defaultSkills, previous?.defaultMcp)
          const record = { ...previous ?? { ...identity(), builtin: false }, ...input, updatedAt: now }
          await groups.put(record.id, record)
          break
        }
        case "department.copy": {
          const source = department(command.id)
          const suffix = lang === "zh" ? "（副本）" : " (copy)"
          checkCapabilities(source.defaultSkills, source.defaultMcp)
          const record = { ...source, ...identity(), builtin: false, name: source.name.slice(0, directoryNameLimit - suffix.length).trimEnd() + suffix }
          await groups.put(record.id, record)
          break
        }
        case "department.delete": {
          confirm()
          const { id } = department(command.id)
          // Clear references before deleting their target, so a failed durable write remains retryable.
          for (const e of employees.values()) if (e.departmentIds.includes(id))
            await people.put(e.id, { ...e, departmentIds: e.departmentIds.filter(d => d !== id), updatedAt: now })
          await groups.delete(id)
          break
        }
        case "department.restore": await addMissing(seed.lang, departments); break
        case "department.apply": {
          const ids = list(command.employeeIds)
          if (!ids.length) break
          confirm()
          const fields = list(command.fields)
          if (fields.some(f => f !== "persona" && f !== "skills" && f !== "mcp")) fail()
          const source = department(command.id)
        const selected = ids.map(employee)
          if (!fields.length) break
          checkCapabilities(fields.includes("skills") ? source.defaultSkills : [], fields.includes("mcp") ? source.defaultMcp : [])
          for (const e of selected) await people.put(e.id, { ...e, updatedAt: now,
            persona: fields.includes("persona") ? source.defaultPersona : e.persona,
            skills: fields.includes("skills") ? source.defaultSkills : e.skills,
            mcp: fields.includes("mcp") ? source.defaultMcp : e.mcp,
          })
          break
        }
        default: fail()
      }
      if (typeof command.action === "string" && (command.action.startsWith("employee.") || command.action === "department.apply"))
        deps.onEmployeeChange?.()
      return snapshot(cap)
    }),
  }
}
