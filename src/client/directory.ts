import * as React from "react"
import en from "../../locale/directory.en.json" with { type: "json" }
import zh from "../../locale/directory.zh.json" with { type: "json" }
import { directPath, type DirectResult, type DirectWorkspace } from "../shared/direct.js"
import { directoryNameLimit, directoryPath } from "../shared/directory.js"
import type { CapabilityDirectory, DefaultField, DepartmentInput, DepartmentView, DirectoryCommand,
  DirectorySnapshot, EmployeeInput, EmployeeView, Language } from "../shared/directory.js"

const h = React.createElement
const dictionaries = { en, zh }
interface PanelProps {
  labels?: Readonly<Partial<Record<"employee" | "department" | "direct", string>>>
  lang?: Language
}

function translator({ labels, lang = "zh" }: PanelProps) {
  const messages = dictionaries[lang]
  const names = { employee: messages.employee, department: messages.department, direct: messages.direct, ...labels }
  return (key: keyof typeof en, values?: Record<string, string | number>) => {
    const message = key === "employee" || key === "department" || key === "direct" ? names[key] : messages[key]
    const params: Record<string, string | number | undefined> = { ...names, limit: directoryNameLimit, ...values }
    return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params[name] ?? placeholder))
  }
}

const errors = new Set<string>(["invalid_input", "invalid_name", "unknown_employee", "unknown_department",
  "unknown_skill", "unknown_mcp", "duplicate_employee_name", "confirmation_required", "storage_incompatible",
  "storage_invalid", "directory_unavailable"])
class DirectoryError extends Error {}

async function request(lang: Language, signal: AbortSignal, command?: DirectoryCommand): Promise<DirectorySnapshot> {
  const url = new URL(`api/${directoryPath}`, document.baseURI)
  url.searchParams.set("lang", lang)
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal,
    ...(command && { method: "POST", headers: { "Content-Type": "application/json", "x-bureau-request": "1" },
      body: JSON.stringify({ ...command, lang }) }),
  })
  const body = await response.json()
  if (!response.ok || body?.code) throw new DirectoryError(body?.code)
  if (!Array.isArray(body?.employees) || !Array.isArray(body?.departments) ||
    !Array.isArray(body?.capabilities?.skills) || !Array.isArray(body?.capabilities?.mcp) ||
    !Array.isArray(body?.capabilities?.warnings)) throw new DirectoryError()
  return body
}

function errorKey(reason: unknown, fallback: keyof typeof en): keyof typeof en {
  return reason instanceof DirectoryError && errors.has(reason.message) ? reason.message as keyof typeof en : fallback
}

function useDirectory(lang: Language) {
  const [snapshot, setSnapshot] = React.useState<DirectorySnapshot>()
  const [loadError, setLoadError] = React.useState<keyof typeof en>()
  const [writeError, setWriteError] = React.useState<keyof typeof en>()
  const [busy, setBusy] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const [reload, refresh] = React.useReducer((n: number) => n + 1, 0)
  const readRequest = React.useRef<AbortController | null>(null)
  const writeRequest = React.useRef<AbortController | null>(null)
  const lastSnapshot = React.useRef<DirectorySnapshot | undefined>(undefined)

  React.useEffect(() => () => writeRequest.current?.abort(), [])
  React.useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      if (stopped) return
      if (!writeRequest.current) {
        const controller = new AbortController()
        readRequest.current = controller
        try {
          const next = await request(lang, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
          if (!stopped && !controller.signal.aborted) {
            lastSnapshot.current = next
            setSnapshot(next)
            setLoadError(undefined)
          }
        } catch (reason) {
          if (!stopped && !controller.signal.aborted) {
            setLoadError(errorKey(reason, lastSnapshot.current ? "refreshFailed" : "requestFailed"))
          }
        } finally {
          if (readRequest.current === controller) readRequest.current = null
        }
      }
      if (!stopped) timer = setTimeout(() => { void poll() }, 2_000)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer); readRequest.current?.abort() }
  }, [lang, reload])

  async function mutate(command: DirectoryCommand) {
    if (writeRequest.current) return false
    readRequest.current?.abort()
    const controller = new AbortController()
    writeRequest.current = controller
    setBusy(true)
    setSaved(false)
    setWriteError(undefined)
    try {
      const next = await request(lang, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), command)
      if (controller.signal.aborted) return false
      lastSnapshot.current = next
      setSnapshot(next)
      setLoadError(undefined)
      setSaved(true)
      return true
    } catch (reason) {
      if (!controller.signal.aborted) setWriteError(errorKey(reason, "writeFailed"))
      return false
    } finally {
      writeRequest.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function clearFeedback() { setWriteError(undefined); setSaved(false) }
  return { snapshot, loadError, writeError, busy, saved, refresh, mutate, clearFeedback }
}

const border = "1px solid var(--dsw-alias-border-l2)"
const secondary = { color: "var(--dsw-alias-label-secondary)" }
const actions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }
const card: React.CSSProperties = { border, borderRadius: "0.5rem", padding: "0.75rem", overflowWrap: "anywhere" }
const field: React.CSSProperties = { display: "grid", gap: "0.25rem", minWidth: 0 }
const form: React.CSSProperties = { display: "grid", gap: "0.75rem", minWidth: 0 }
const control: React.CSSProperties = { font: "inherit", color: "inherit", minWidth: 0, padding: "0.375rem 0.5rem",
  border, borderRadius: "0.375rem", background: "var(--dsw-alias-bg-layer-2)" }
const list: React.CSSProperties = { ...form, listStyle: "none", padding: 0 }
const gap = { marginBlock: "0.25rem" }

type T = ReturnType<typeof translator>
type DirectoryState = ReturnType<typeof useDirectory>
type EditorProps = Pick<DirectoryState, "busy" | "writeError" | "mutate"> & { t: T; close: () => void }

function button(text: string, onClick?: () => void, disabled = false, type: "button" | "submit" = "button") {
  return h("button", { type, disabled, onClick, style: control }, text)
}

function feedback(t: T, error: keyof typeof en | undefined) {
  return error && h("p", { role: "alert", style: gap }, t(error))
}

function DirectoryPanel({ kind, t, state, toolbar, children, editing }: { kind: "department" | "employee"; t: T;
  state: DirectoryState; toolbar: React.ReactNode; children?: React.ReactNode; editing: boolean }) {
  const { snapshot, loadError, writeError, busy, saved, refresh } = state
  return h("section", { "aria-label": t(kind) },
    h("h2", null, t(kind)),
    h("div", { style: actions }, toolbar, button(t(loadError ? "retry" : "refresh"), refresh, busy)),
    feedback(t, loadError),
    !editing && feedback(t, writeError),
    h("div", { role: "status", style: secondary },
      !editing && busy ? t("saving") : !snapshot && !loadError ? t("loading") : saved ? t("saved") : ""),
    snapshot && h(React.Fragment, null,
      snapshot.capabilities.warnings.includes("skills") && h("p", { style: secondary }, t("skillsWarning")),
      snapshot.capabilities.warnings.includes("mcp") && h("p", { style: secondary }, t("mcpWarning")),
      children))
}

function Modal({ title, close, busy, children }: Pick<EditorProps, "busy" | "close"> & {
  title: string; children?: React.ReactNode
}) {
  const dialog = React.useRef<HTMLDialogElement>(null)
  const titleId = React.useId()
  React.useEffect(() => {
    const element = dialog.current!
    const opener = document.activeElement
    element.showModal()
    return () => {
      element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return h("dialog", { ref: dialog, "aria-labelledby": titleId,
    onCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => { event.preventDefault(); if (!busy) close() },
    style: { ...card, width: "min(36rem, calc(100% - 2rem))", maxHeight: "calc(100% - 2rem)", boxSizing: "border-box",
      font: "inherit", color: "var(--dsw-alias-label-primary)", background: "var(--dsw-alias-bg-base)" } },
    h("h3", { id: titleId, style: { marginTop: 0 } }, title), children)
}

function fieldLabel(label: string, input: React.ReactNode, help?: string) {
  return h("label", { style: field }, label, input, help && h("small", { style: secondary }, help))
}

function textField(label: string, value: string, onChange: (value: string) => void, options?: React.InputHTMLAttributes<HTMLInputElement>, help?: string) {
  return fieldLabel(label, h("input", { ...options, value, style: control,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.value) }), help)
}

function textarea(label: string, value: string, onChange: (value: string) => void) {
  return fieldLabel(label, h("textarea", { value, style: control, rows: 4,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.currentTarget.value) }))
}

interface Option { value: string; text: string; unavailable?: boolean }
function Picker<V extends string>({ legend, options, values, onChange, help, empty }: {
  legend: string; options: readonly (Option & { value: V })[]; values: readonly V[];
  onChange: (values: V[]) => void; help?: string; empty: string
}) {
  return h("fieldset", { style: { ...field, border, borderRadius: "0.375rem", margin: 0 } },
    h("legend", null, legend),
    help && h("small", { style: secondary }, help),
    options.length === 0 && h("span", { style: secondary }, empty),
    options.map(({ value, text, unavailable }) => h("label", { key: value },
      h("input", { type: "checkbox", checked: values.includes(value), disabled: unavailable && !values.includes(value),
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.checked
          ? [...values, value] : values.filter(v => v !== value)) }), " ", text)))
}

function capabilityOptions(t: T, available: string[], selected: string[]): Option[] {
  const known = new Set(available)
  return [...new Set([...available, ...selected])].map(value => known.has(value) ? { value, text: value }
    : { value, text: `${value} (${t("unavailable")})`, unavailable: true })
}

function CapabilityPickers({ t, capabilities, skills, mcp, onSkills, onMcp, defaults = false }: {
  t: T; capabilities: CapabilityDirectory; skills: string[]; mcp: string[];
  onSkills: (value: string[]) => void; onMcp: (value: string[]) => void; defaults?: boolean
}) {
  return h(React.Fragment, null,
    h(Picker<string>, { legend: t(defaults ? "defaultSkills" : "skills"), empty: t("noOptions"),
      options: capabilityOptions(t, capabilities.skills, skills), values: skills, onChange: onSkills, help: t("skillsHelp") }),
    h(Picker<string>, { legend: t(defaults ? "defaultMcp" : "mcp"), empty: t("noOptions"),
      options: capabilityOptions(t, capabilities.mcp, mcp), values: mcp, onChange: onMcp, help: t("mcpHelp") }))
}

function changed<T extends object>(base: T, draft: T): Partial<T> {
  const input: Partial<T> = {}
  for (const key of Object.keys(draft) as (keyof T)[]) {
    const a = base[key], b = draft[key]
    if (Array.isArray(a) && Array.isArray(b) ? a.length !== b.length || a.some((value, index) => value !== b[index]) : a !== b) {
      input[key] = b
    }
  }
  return input
}

function SaveForm({ title, busy, writeError, t, close, onSave, children }: EditorProps & {
  title: string; onSave: () => Promise<void>; children?: React.ReactNode
}) {
  return h(Modal, { title, busy, close },
    h("form", { onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault(); if (!busy) void onSave()
    } }, h("fieldset", { disabled: busy, style: { ...form, margin: 0, padding: 0, border: 0 } },
      children, feedback(t, writeError),
      h("div", { style: actions }, button(t("cancel"), close, busy), button(t("save"), undefined, busy, "submit")))),
    busy && h("p", { role: "status" }, t("saving")))
}

function Confirmation({ title, message, command, busy, writeError, t, close, mutate }: EditorProps & {
  title: string; message: string; command: DirectoryCommand
}) {
  return h(Modal, { title, busy, close }, h("p", null, message), feedback(t, writeError),
    busy && h("p", { role: "status" }, t("saving")),
    h("div", { style: actions }, button(t("cancel"), close, busy),
      button(t("confirm"), () => { void mutate(command).then(success => { if (success) close() }) }, busy)))
}

const blankEmployee: EmployeeInput = { name: "", title: "", persona: "", departmentIds: [], skills: [], mcp: [], disabled: false }

function EmployeeEditor(props: EditorProps & { employee?: EmployeeView; snapshot: DirectorySnapshot }) {
  const { t, employee, snapshot, mutate, close } = props
  const [base] = React.useState<EmployeeInput>(() => employee ?? blankEmployee)
  const [draft, setDraft] = React.useState(base)
  const [template, setTemplate] = React.useState("")
  const prior = React.useRef<EmployeeInput | undefined>(undefined)
  const [invalid, setInvalid] = React.useState(false)
  const { departments, capabilities } = snapshot
  function change<K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) {
    setDraft(previous => ({ ...previous, [key]: value }))
  }
  function prefill(value: string) {
    setTemplate(value)
    const department = departments.find(candidate => candidate.id === value)
    const original = prior.current
    if (!department) {
      if (original) setDraft({ ...draft, title: original.title, persona: original.persona,
        skills: original.skills, mcp: original.mcp,
        departmentIds: draft.departmentIds.filter(id => id !== template || original.departmentIds.includes(id)) })
      prior.current = undefined
      return
    }
    prior.current ??= draft
    const ids = draft.departmentIds.filter(id => id !== template || original?.departmentIds.includes(id))
    setDraft({ ...draft, title: department.duty, persona: department.defaultPersona,
      skills: department.defaultSkills, mcp: department.defaultMcp, departmentIds: [...new Set([...ids, department.id])] })
  }
  async function save() {
    const name = draft.name.trim()
    setInvalid(!name)
    if (!name) return
    const input = { ...draft, name }
    if (await mutate(employee ? { action: "employee.update", id: employee.id, input: changed(base, input) }
      : { action: "employee.create", input })) close()
  }
  const known = new Set(departments.map(({ id }) => id))
  const missing = draft.departmentIds.filter(id => !known.has(id))
  return h(SaveForm, { ...props, onSave: save, title: employee ? t("editEmployee", { name: employee.name }) : t("newEmployee") },
    textField(t("name"), draft.name, value => { setInvalid(false); change("name", value) },
      { required: true, maxLength: directoryNameLimit, autoFocus: true, "aria-invalid": invalid }),
    invalid && feedback(t, "invalid_name"),
    !employee && departments.length > 0 && fieldLabel(t("template"), h("select", { value: template, style: control,
      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => prefill(event.currentTarget.value),
    }, h("option", { value: "" }, t("noTemplate")),
    departments.map(({ id, name }) => h("option", { key: id, value: id }, name))), t("templateHelp")),
    textField(t("title"), draft.title, value => change("title", value)),
    textarea(t("persona"), draft.persona, value => change("persona", value)),
    h(Picker<string>, { legend: t("membership"), values: draft.departmentIds, empty: t("noOptions"),
      options: [...departments.map(({ id, name }) => ({ value: id, text: name })),
        ...missing.map(id => ({ value: id, text: t("unavailable"), unavailable: true }))],
      onChange: values => change("departmentIds", values) }),
    h(CapabilityPickers, { t, capabilities, skills: draft.skills, mcp: draft.mcp,
      onSkills: value => change("skills", value), onMcp: value => change("mcp", value) }),
    employee && h("div", { role: "group", "aria-label": t("reserved"), style: actions },
      button(t("roomSessions"), undefined, true),
      h("small", { style: secondary }, t("reserved"))))
}

function employeeGroups(employees: EmployeeView[], departments: DepartmentView[]) {
  const groups = new Map(departments.map(department => [department.id, { department, people: [] as EmployeeView[] }]))
  const unassigned: EmployeeView[] = []
  for (const employee of employees) {
    let assigned = false
    for (const id of employee.departmentIds) {
      const group = groups.get(id)
      if (group) { assigned = true; group.people.push(employee) }
    }
    if (!assigned) unassigned.push(employee)
  }
  return [...groups.values(), { department: undefined, people: unassigned }].filter(({ people }) => people.length)
}

function DirectDialog({ employee, t, close, open }: { employee: EmployeeView; t: T; close(): void;
  open(id: string, signal: AbortSignal): Promise<void> }) {
  const [workspaces, setWorkspaces] = React.useState<readonly DirectWorkspace[]>()
  const [selection, select] = React.useState("")
  const [busy, setBusy] = React.useState(true)
  const [error, setError] = React.useState<keyof typeof en>()
  const controller = React.useMemo(() => new AbortController(), [])
  async function run(workspaceId?: string, signal = controller.signal) {
    setBusy(true); setError(undefined)
    try {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
      const response = await fetch(new URL(directPath, document.baseURI), { method: "POST", credentials: "same-origin", signal: deadline,
        headers: { "Content-Type": "application/json", "x-bureau-request": "1" }, body: JSON.stringify({ employeeId: employee.id, workspaceId }) })
      const result: DirectResult & { code?: string } = await response.json()
      if (!response.ok) throw new Error(result.code)
      if (result.sessionId) { await open(result.sessionId, deadline); if (!signal.aborted) close() }
      else setWorkspaces(result.workspaces)
    } catch (cause) {
      const code = (cause as Error)?.message
      if (!signal.aborted) setError(code === "invalid_workspace" ? "directInvalidWorkspace" : code === "disabled_employee" ? "directDisabled" : "directFailed")
    } finally { if (!signal.aborted) setBusy(false) }
  }
  React.useEffect(() => {
    const initial = new AbortController()
    void run(undefined, initial.signal)
    return () => initial.abort()
  }, [])
  React.useEffect(() => () => controller.abort(), [controller])
  return h(Modal, { title: t("directWith", { name: employee.name }), close, busy },
    h("p", null, t("directHelp")),
    busy && h("p", { role: "status" }, t("loading")),
    feedback(t, error),
    error && button(t("retry"), () => { select(""); void run() }, busy),
    workspaces?.length === 0 && h("p", null, t("directNoWorkspaces")),
    !!workspaces?.length && h("form", { onSubmit: (event: React.FormEvent) => { event.preventDefault(); if (selection) void run(selection) } },
      h("label", null, t("directWorkspace"), h("select", { value: selection, required: true, disabled: busy,
        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => select(event.target.value) },
        h("option", { value: "" }, t("directChoose")),
        workspaces.map(ws => h("option", { key: ws.id, value: ws.id }, `${ws.title || ws.path} — ${ws.path}`)))),
      button(t("openDirect"), undefined, !selection || busy, "submit")))
}

export function EmployeePanel(props: PanelProps & { openNativeSession?: (id: string, signal: AbortSignal) => Promise<void> } = {}) {
  const t = translator(props)
  const state = useDirectory(props.lang ?? "zh")
  const { snapshot, busy, mutate, clearFeedback } = state
  const [editor, setEditor] = React.useState<{ kind: "new" } | { kind: "edit" | "delete"; employee: EmployeeView }>()
  function open(next: typeof editor) { clearFeedback(); setEditor(next) }
  const modal = { t, busy, mutate, writeError: state.writeError, close: () => setEditor(undefined) }
  const departments = snapshot?.departments ?? []
  const names = new Map(departments.map(({ id, name }) => [id, name]))
  const groups = employeeGroups(snapshot?.employees ?? [], departments)
  const [direct, setDirect] = React.useState<EmployeeView>()
  return h(DirectoryPanel, { kind: "employee", t, state, editing: !!editor,
    toolbar: button(t("newEmployee"), () => open({ kind: "new" }), !snapshot || busy) },
    groups.length === 0 && h("p", { style: secondary }, t("noEmployees")),
    groups.map(({ department, people }) => h("section", { key: department?.id ?? "" },
      h("h3", null, department?.name ?? t("unassigned")),
      h("ul", { style: list }, people.map(employee => {
        const { id, name, title, departmentIds, skills, mcp, disabled } = employee
        const memberships = departmentIds.flatMap(value => names.has(value) ? [names.get(value)!] : [])
        return h("li", { key: id, style: card },
          h("strong", null, name), " · ", title || t("noTitle"),
          h("p", { style: { ...gap, ...secondary } }, t("memberships", { names: memberships.join(t("separator")) || t("unassigned") })),
          h("p", { style: gap }, t(disabled ? "disabled" : "enabled"), " · ", t("counts", { skills: skills.length, mcp: mcp.length })),
          h("div", { style: actions }, button(t("edit"), () => open({ kind: "edit", employee }), busy),
            button(t(disabled ? "enable" : "disable"), () => { void mutate({ action: "employee.toggle", id, disabled: !disabled }) }, busy),
            button(t("remove"), () => open({ kind: "delete", employee }), busy),
            button(t("openDirect"), () => setDirect(employee), busy || disabled || !props.openNativeSession)))
      })))),
    direct && props.openNativeSession && h(DirectDialog, { key: direct.id, employee: direct, t, close: () => setDirect(undefined), open: props.openNativeSession }),
    snapshot && (editor?.kind === "new" || editor?.kind === "edit") && h(EmployeeEditor,
      { ...modal, snapshot, employee: editor.kind === "edit" ? editor.employee : undefined }),
    editor?.kind === "delete" && h(Confirmation, { ...modal, title: t("remove"),
      message: t("deleteEmployee", { name: editor.employee.name }),
      command: { action: "employee.delete", id: editor.employee.id, confirmed: true } }))
}

function DepartmentEditor(props: EditorProps & { department?: DepartmentView; snapshot: DirectorySnapshot }) {
  const { t, department, snapshot, mutate, close } = props
  const [base] = React.useState<DepartmentInput>(() => ({
    name: department?.name ?? "", duty: department?.duty ?? "", defaultPersona: department?.defaultPersona ?? "",
    defaultSkills: department?.defaultSkills ?? [], defaultMcp: department?.defaultMcp ?? [], color: department?.color ?? "",
    order: department?.order ?? (snapshot.departments.length ? Math.max(...snapshot.departments.map(d => d.order)) + 1 : 0),
  }))
  const [draft, setDraft] = React.useState(base)
  const [order, setOrder] = React.useState(String(base.order))
  const [invalid, setInvalid] = React.useState<"invalid_name" | "invalid_order">()
  function change<K extends keyof DepartmentInput>(key: K, value: DepartmentInput[K]) {
    setDraft(previous => ({ ...previous, [key]: value }))
  }
  async function save() {
    const name = draft.name.trim()
    if (!name) { setInvalid("invalid_name"); return }
    if (!Number.isSafeInteger(Number(order))) { setInvalid("invalid_order"); return }
    setInvalid(undefined)
    const input = { ...draft, name, order: Number(order) }
    if (await mutate(department ? { action: "department.update", id: department.id, input: changed(base, input) }
      : { action: "department.create", input })) close()
  }
  return h(SaveForm, { ...props, onSave: save, title: department ? t("editDepartment", { name: department.name }) : t("newDepartment") },
    textField(t("name"), draft.name, value => { setInvalid(undefined); change("name", value) },
      { required: true, maxLength: directoryNameLimit, autoFocus: true, "aria-invalid": invalid === "invalid_name" }),
    textField(t("duty"), draft.duty, value => change("duty", value)),
    textarea(t("defaultPersona"), draft.defaultPersona, value => change("defaultPersona", value)),
    h(CapabilityPickers, { t, defaults: true, capabilities: snapshot.capabilities, skills: draft.defaultSkills, mcp: draft.defaultMcp,
      onSkills: value => change("defaultSkills", value), onMcp: value => change("defaultMcp", value) }),
    textField(t("color"), draft.color ?? "", value => change("color", value), { pattern: "#[0-9a-fA-F]{6}", maxLength: 7 }, t("colorFormat")),
    textField(t("order"), order, value => { setInvalid(undefined); setOrder(value) },
      { type: "number", required: true, step: 1, "aria-invalid": invalid === "invalid_order" }),
    feedback(t, invalid))
}

const defaultFields = ["persona", "skills", "mcp"] as const
function ApplyDefaults(props: EditorProps & { department: DepartmentView; employees: EmployeeView[] }) {
  const { t, busy, department, employees, close } = props
  const [selected, setSelected] = React.useState<string[]>([])
  const [fields, setFields] = React.useState<DefaultField[]>([])
  const [confirmation, setConfirmation] = React.useState<{ command: Extract<DirectoryCommand, { action: "department.apply" }>; names: string[] }>()
  const options = employees.map(({ id, name }) => ({ value: id, text: name }))
  const current = selected.filter(id => employees.some(employee => employee.id === id))
  const title = t("applyHeading", { name: department.name })
  return h(Modal, { title, busy, close: confirmation ? () => setConfirmation(undefined) : close }, confirmation
    ? h("div", { style: form },
      h("p", { style: gap }, t("applyConfirm", { name: department.name,
        fields: confirmation.command.fields.map(key => t(key)).join(t("separator")) })),
      h("ul", { style: gap }, confirmation.names.map(name => h("li", { key: name }, name))),
      feedback(t, props.writeError), busy && h("p", { role: "status" }, t("saving")),
      h("div", { style: actions }, button(t("back"), () => setConfirmation(undefined), busy),
        button(t("confirm"), () => { void props.mutate(confirmation.command).then(success => { if (success) close() }) }, busy)))
    : h("div", { style: form },
      h("p", { style: gap }, t("applyHelp")),
      h(Picker<string>, { legend: t("applyEmployees"), options, values: current, onChange: setSelected, empty: t("noOptions") }),
      h(Picker<DefaultField>, { legend: t("applyFields"), options: defaultFields.map(key => ({ value: key, text: t(key) })),
        values: fields, onChange: setFields, empty: t("noOptions") }),
      h("div", { style: actions }, button(t("cancel"), close),
        button(t("apply"), () => setConfirmation({
          command: { action: "department.apply", id: department.id, employeeIds: current, fields, confirmed: true },
          names: employees.filter(employee => current.includes(employee.id)).map(employee => employee.name),
        }), current.length === 0 || fields.length === 0))))
}

export function DepartmentPanel(props: PanelProps = {}) {
  const t = translator(props)
  const state = useDirectory(props.lang ?? "zh")
  const { snapshot, busy, clearFeedback, mutate } = state
  const [editor, setEditor] = React.useState<{ kind: "new" } | { kind: "edit" | "delete" | "apply"; department: DepartmentView }>()
  function open(next: typeof editor) { clearFeedback(); setEditor(next) }
  const modal = { t, busy, mutate, writeError: state.writeError, close: () => setEditor(undefined) }
  return h(DirectoryPanel, { kind: "department", t, state, editing: !!editor, toolbar: h(React.Fragment, null,
    button(t("newDepartment"), () => open({ kind: "new" }), !snapshot || busy),
    button(t("restore"), () => { void mutate({ action: "department.restore" }) }, !snapshot || busy)) },
    h("p", { style: secondary }, t("restoreHelp")),
    snapshot?.departments.length === 0 ? h("p", { style: secondary }, t("noDepartments")) :
      h("ul", { style: list }, snapshot?.departments.map(department => h("li", { key: department.id, style: card },
        h("p", { style: gap }, h("strong", null, department.name), department.duty && ` · ${department.duty}`,
          department.builtin && h("small", { style: secondary }, ` · ${t("builtin")}`)),
        h("div", { style: actions }, button(t("edit"), () => open({ kind: "edit", department }), busy),
          button(t("copy"), () => { void mutate({ action: "department.copy", id: department.id }) }, busy),
          button(t("apply"), () => open({ kind: "apply", department }), busy),
          button(t("remove"), () => open({ kind: "delete", department }), busy))))),
    snapshot && (editor?.kind === "new" || editor?.kind === "edit") && h(DepartmentEditor,
      { ...modal, snapshot, department: editor.kind === "edit" ? editor.department : undefined }),
    snapshot && editor?.kind === "apply" && h(ApplyDefaults, { ...modal,
      department: editor.department, employees: snapshot.employees }),
    editor?.kind === "delete" && h(Confirmation, { ...modal, title: t("remove"),
      message: t("deleteDepartment", { name: editor.department.name }),
      command: { action: "department.delete", id: editor.department.id, confirmed: true } }))
}
