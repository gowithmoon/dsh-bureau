import * as React from "react"
import en from "./directory.en.json" with { type: "json" }
import zh from "./directory.zh.json" with { type: "json" }
import { directPath, type DirectResult, type DirectWorkspace } from "../shared/direct.js"
import { directoryNameLimit, directoryPath } from "../shared/directory.js"
import type { CapabilityDirectory, DefaultField, DepartmentInput, DepartmentView, DirectoryCommand,
  DirectorySnapshot, EmployeeInput, EmployeeView, Language } from "../shared/directory.js"
import { ConfirmDialog, Drawer, MoreMenu, MultiSelectTags, Switch } from "./directory-controls.js"
import { employeeGroups, selectEmployeeTemplate, type EmployeeDraft } from "./employee-view.js"
import { EmployeeTaskSessions } from "./employee-task-sessions.js"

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
  const [saved, setSaved] = React.useState<string>()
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

  async function mutate(command: DirectoryCommand, message?: string) {
    if (writeRequest.current) return false
    readRequest.current?.abort()
    const controller = new AbortController()
    writeRequest.current = controller
    setBusy(true)
    setSaved(undefined)
    setWriteError(undefined)
    try {
      const next = await request(lang, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), command)
      if (controller.signal.aborted) return false
      lastSnapshot.current = next
      setSnapshot(next)
      setLoadError(undefined)
      setSaved(message ?? translator({ lang })("saved"))
      return true
    } catch (reason) {
      if (!controller.signal.aborted) setWriteError(errorKey(reason, "writeFailed"))
      return false
    } finally {
      writeRequest.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function clearFeedback() { setWriteError(undefined); setSaved(undefined) }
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
      !editing && busy ? t("saving") : !snapshot && !loadError ? t("loading") : saved ?? ""),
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

function workbenchButton(text: string, props: React.ComponentPropsWithRef<"button"> & { "data-bureau-initial-focus"?: boolean } = {}) {
  const { className, ...options } = props
  return h("button", { type: "button", ...options, className: className ? `bureau-button ${className}` : "bureau-button" }, text)
}

function employeeError(t: T, error?: keyof typeof en, id?: string) {
  return error && h("p", { id, className: "bureau-employee-error", role: "alert" }, t(error))
}

function employeeField(label: string, input: React.ReactNode, error?: React.ReactNode) {
  return h("div", { className: "bureau-employee-field" },
    h("label", { className: "bureau-employee-field" }, label, input), error)
}

function EmployeeEditor({ t, employee, snapshot, mutate, busy, writeError, close, returnFocus, focusTasks, openNativeSession }: EditorProps & {
  employee?: EmployeeView; snapshot: DirectorySnapshot; returnFocus(): HTMLElement | null
  focusTasks: boolean; openNativeSession?: DirectOpen
}) {
  const [base] = React.useState<EmployeeInput>(() => employee ?? blankEmployee)
  const [{ draft, template }, setEditor] = React.useState<EmployeeDraft>(() => ({ draft: base }))
  const [submittedName, submitName] = React.useState<string>()
  const [removed, setRemoved] = React.useState({ skills: [] as string[], mcp: [] as string[] })
  const nameInput = React.useRef<HTMLInputElement>(null)
  const nameErrorId = React.useId()
  const serverNameError = writeError === "invalid_name" || writeError === "duplicate_employee_name" ? writeError : undefined
  const nameError = submittedName === draft.name ? (!draft.name.trim() ? "invalid_name" : serverNameError) : undefined
  React.useEffect(() => { if (nameError && !busy) nameInput.current?.focus() }, [nameError, busy])
  const { departments, capabilities } = snapshot
  function change<K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) {
    setEditor(previous => ({ ...previous, draft: { ...previous.draft, [key]: value } }))
  }
  function capabilityTags(key: "skills" | "mcp", legend: string, help: string) {
    const available = new Set(capabilities[key])
    const options = [...new Set([...available, ...draft[key], ...removed[key]])]
      .map(value => ({ value, text: value, unavailable: !available.has(value) }))
    return h(MultiSelectTags, { legend, help, options, values: draft[key], empty: t("noOptions"), unavailableLabel: t("unavailable"),
      onChange: values => {
        const dropped = draft[key].filter(value => !available.has(value) && !values.includes(value))
        if (dropped.length) setRemoved(previous => ({ ...previous, [key]: [...previous[key], ...dropped] }))
        change(key, values)
      } })
  }
  async function save() {
    const name = draft.name.trim()
    submitName(draft.name)
    if (!name) { nameInput.current?.focus(); return }
    const { title, persona, departmentIds, skills, mcp, disabled } = draft
    const input = { name, title, persona, departmentIds, skills, mcp, disabled }
    if (await mutate(employee ? { action: "employee.update", id: employee.id, input: changed(base, input) }
      : { action: "employee.create", input })) close()
  }
  const known = new Set(departments.map(({ id }) => id))
  const missing = draft.departmentIds.filter(id => !known.has(id))
  const taskSessions = employee && h(EmployeeTaskSessions, { key: employee.id, employeeId: employee.id, t, initialFocus: focusTasks,
    open: openNativeSession, busy, onOpened: close })
  return h(Drawer, { title: employee ? t("editEmployee", { name: employee.name }) : t("newEmployee"),
    onClose: close, closeLabel: t("close"), busy, returnFocus },
    h("form", { className: "bureau-employee-form", noValidate: true,
      onSubmit: (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!busy) void save() } },
    h("div", { className: "bureau-overlay-body" },
      focusTasks && taskSessions,
      h("fieldset", { className: "bureau-employee-fields", disabled: busy },
        employeeField(t("name"), h("input", { ref: nameInput, className: "bureau-input", value: draft.name, required: true,
          "data-bureau-initial-focus": !focusTasks || undefined, "aria-invalid": !!nameError, "aria-describedby": nameError ? nameErrorId : undefined,
          maxLength: directoryNameLimit, onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            submitName(undefined); change("name", event.currentTarget.value)
          } }), employeeError(t, nameError, nameErrorId)),
        !employee && departments.length > 0 && employeeField(t("template"),
          h("select", { className: "bureau-input", value: template?.id ?? "",
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
              const value = event.currentTarget.value
              setEditor(previous => selectEmployeeTemplate(previous, departments.find(department => department.id === value)))
            } }, h("option", { value: "" }, t("noTemplate")),
          departments.map(({ id, name }) => h("option", { key: id, value: id }, name)))),
        employeeField(t("title"), h("input", { className: "bureau-input", value: draft.title,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => change("title", event.currentTarget.value) })),
        employeeField(t("persona"), h("textarea", { className: "bureau-input", rows: 4, value: draft.persona,
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => change("persona", event.currentTarget.value) })),
        h(MultiSelectTags, { legend: t("membership"), values: draft.departmentIds, empty: t("noOptions"), unavailableLabel: t("unavailable"),
          options: [...departments.map(({ id, name }) => ({ value: id, text: name })),
            ...missing.map(value => ({ value, text: value, unavailable: true }))],
          onChange: values => change("departmentIds", values) }),
        capabilityTags("skills", t("skills"), t("skillsHelp")),
        capabilityTags("mcp", t("mcp"), t("mcpHelp")),
        employeeError(t, serverNameError ? undefined : writeError)),
      !focusTasks && taskSessions),
    h("div", { className: "bureau-overlay-footer" },
      busy && h("span", { role: "status", className: "bureau-control-note" }, t("saving")),
      workbenchButton(t("cancel"), { onClick: close, disabled: busy }),
      workbenchButton(t("save"), { className: "bureau-button-primary", type: "submit", disabled: busy }))))
}

type DirectOpen = (id: string, signal: AbortSignal) => Promise<void>
type DirectTarget = { rowId: string; employee: EmployeeView; trigger: HTMLElement }
type DirectAttempt = DirectTarget & { workspaces?: readonly DirectWorkspace[]; pending: boolean; error?: keyof typeof en }

function useDirect(open?: DirectOpen) {
  const [attempt, setAttempt] = React.useState<DirectAttempt>()
  const request = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => request.current?.abort(), [])
  async function run(target: DirectTarget, workspaceId?: string) {
    if (!open || request.current) return
    const controller = new AbortController()
    request.current = controller
    const existing = workspaceId ? attempt?.workspaces : undefined
    setAttempt({ ...target, workspaces: existing, pending: true })
    try {
      const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      const response = await fetch(new URL(directPath, document.baseURI), { method: "POST", credentials: "same-origin", signal: deadline,
        headers: { "Content-Type": "application/json", "x-bureau-request": "1" }, body: JSON.stringify({ employeeId: target.employee.id, workspaceId }) })
      const result: DirectResult & { code?: string } = await response.json()
      if (!response.ok) throw new Error(result.code)
      deadline.throwIfAborted()
      if (result.sessionId) {
        await open(result.sessionId, deadline)
        deadline.throwIfAborted()
        setAttempt(undefined)
      } else if (Array.isArray(result.workspaces)) setAttempt({ ...target, workspaces: result.workspaces, pending: false })
      else throw new Error("open_failed")
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : undefined
      const error = code === "invalid_workspace" ? "directInvalidWorkspace" : code === "disabled_employee" ? "directDisabled" : "directFailed"
      if (!controller.signal.aborted) setAttempt({ ...target, workspaces: existing, pending: false, error })
    } finally { request.current = null }
  }
  return { attempt, run, clear: () => { if (!request.current) setAttempt(undefined) } }
}

function DirectDialog({ attempt, t, close, confirm, returnFocus }: { attempt: DirectAttempt; t: T; close(): void;
  confirm(id: string): void; returnFocus(): HTMLElement | null }) {
  const [selection, select] = React.useState("")
  const { workspaces, pending, error } = attempt
  const workspacesId = React.useId()
  return h(ConfirmDialog, { title: t("directWith", { name: attempt.employee.name }), onClose: close,
    closeLabel: t("close"), busy: pending, returnFocus },
    h("form", { className: "bureau-employee-form",
      onSubmit: (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); if (selection && !pending) confirm(selection) } },
    h("div", { className: "bureau-overlay-body" }, workspaces?.length
      ? h("fieldset", { className: "bureau-workspace-options", disabled: pending },
        h("legend", null, t("directWorkspace")),
        workspaces.map(ws => h("label", { className: "bureau-workspace-option", key: ws.id },
          h("input", { type: "radio", name: workspacesId, checked: selection === ws.id, onChange: () => select(ws.id) }),
          h("span", null, ws.title || ws.path), ws.title && h("small", { className: "bureau-control-note" }, ws.path))))
      : h("p", null, t("directNoWorkspaces")), employeeError(t, error)),
    h("div", { className: "bureau-overlay-footer" },
      pending && h("span", { role: "status", className: "bureau-control-note" }, t("openingDirect")),
      workbenchButton(t("cancel"), { onClick: close, disabled: pending, "data-bureau-initial-focus": true }),
      !!workspaces?.length && workbenchButton(t("openDirect"), { type: "submit", className: "bureau-button-primary", disabled: !selection || pending }))))
}

function departmentColor(color?: string) {
  return color ? { "--bureau-employee-color": color } as React.CSSProperties : undefined
}

export function EmployeePanel(props: PanelProps & { openNativeSession?: DirectOpen } = {}) {
  const t = translator(props)
  const { snapshot, busy, saved, loadError, writeError, refresh, mutate, clearFeedback } = useDirectory(props.lang ?? "zh")
  const [editor, setEditor] = React.useState<({ kind: "new" } | { kind: "edit"; employee: EmployeeView; focusTasks?: boolean }
    | { kind: "delete"; employee: EmployeeView }) & { trigger: HTMLElement }>()
  const [menuRow, setMenuRow] = React.useState<string>()
  const newButton = React.useRef<HTMLButtonElement>(null)
  const [toggle, setToggle] = React.useState<{ id: string; disabled: boolean }>()
  const direct = useDirect(props.openNativeSession)
  const departments = snapshot?.departments ?? []
  const employees = snapshot?.employees ?? []
  const departmentById = new Map(departments.map(department => [department.id, department]))
  const groups = employeeGroups(employees, departments)
  const disabledCount = employees.filter(employee => toggle?.id === employee.id ? toggle.disabled : employee.disabled).length
  function open(next: NonNullable<typeof editor>) { clearFeedback(); direct.clear(); setEditor(next) }
  const restore = (trigger: HTMLElement) => () => trigger.isConnected ? trigger : newButton.current
  const close = () => setEditor(undefined)
  return h("section", { className: "bureau-employees", "aria-label": t("employee") },
    h("div", { className: "bureau-employees-toolbar" },
      h("p", { className: "bureau-employees-summary" }, snapshot && [t("employeeCount", { count: employees.length }),
        disabledCount > 0 && t("disabledCount", { count: disabledCount })].filter(Boolean).join(" · ")),
      loadError && workbenchButton(t("retry"), { onClick: refresh, disabled: busy }),
      workbenchButton(t("newEmployee"), { ref: newButton, className: "bureau-button-primary", disabled: !snapshot || busy || direct.attempt?.pending,
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => open({ kind: "new", trigger: event.currentTarget }) })),
    employeeError(t, loadError), !editor && employeeError(t, writeError),
    h("p", { className: "bureau-inline-status", role: "status" },
      !editor && busy ? t("saving") : !snapshot && !loadError ? t("loading") : saved ?? ""),
    snapshot?.capabilities.warnings.includes("skills") && h("p", { className: "bureau-control-note" }, t("skillsWarning")),
    snapshot?.capabilities.warnings.includes("mcp") && h("p", { className: "bureau-control-note" }, t("mcpWarning")),
    snapshot && (groups.length === 0 ? h("p", { className: "bureau-employees-empty" }, t("noEmployees"))
      : h("table", { className: "bureau-employees-table", "aria-label": t("employee") },
        h("thead", null, h("tr", null,
          h("th", { scope: "col" }, t("name")), h("th", { scope: "col", className: "bureau-employee-extra" }, t("membership")),
          h("th", { scope: "col", className: "bureau-employee-extra" }, t("skillsAndMcp")), h("th", { scope: "col" }, t("status")),
          h("th", { scope: "col", className: "bureau-employee-action-heading" }, t("rowActions")))),
        groups.map(({ department, rows }) => h("tbody", { key: department?.id ?? "" },
          h("tr", { className: "bureau-employee-group" }, h("th", { scope: "rowgroup", colSpan: 5 },
            h("span", { className: "bureau-employee-group-label" },
              h("span", { "aria-hidden": true, className: "bureau-employee-swatch", style: departmentColor(department?.color) }),
              department?.name ?? t("unassigned"), h("span", { className: "bureau-control-note" }, rows.length)))),
          rows.map(({ id: rowId, employee }) => {
            const { id, name, title, departmentIds, skills, mcp } = employee
            const disabled = toggle?.id === id ? toggle.disabled : employee.disabled
            const memberships = departmentIds.flatMap(value => departmentById.get(value) ?? [])
            const color = memberships.find(item => item.color)?.color
            const rowDirect = direct.attempt?.rowId === rowId ? direct.attempt : undefined
            const edit = (trigger: HTMLElement) => open({ kind: "edit", employee, trigger })
            const deleting = (trigger: HTMLElement) => open({ kind: "delete", employee, trigger })
            return h("tr", { id: rowId, key: rowId, className: "bureau-employee-row", "data-disabled": disabled || undefined },
              h("th", { scope: "row", className: "bureau-employee-name-cell" },
                h("button", { type: "button", className: "bureau-button bureau-employee-name",
                  "aria-disabled": (busy || direct.attempt?.pending) || undefined,
                  onClick: (event: React.MouseEvent<HTMLButtonElement>) => { if (!busy && !direct.attempt?.pending) edit(event.currentTarget) } },
                h("span", { className: "bureau-employee-avatar", "aria-hidden": true, style: departmentColor(color) }, Array.from(name)[0]),
                h("span", null, h("strong", null, name), h("small", { className: "bureau-control-note" }, title || t("noTitle"))))),
              h("td", { className: "bureau-employee-extra" }, memberships.map(item => item.name).join(t("separator")) || t("unassigned")),
              h("td", { className: "bureau-employee-extra" }, t("counts", { skills: skills.length, mcp: mcp.length })),
              h("td", null, h("div", { className: "bureau-employee-status" },
                h(Switch, { label: t("employeeSwitch", { name }), checked: !disabled, disabled: busy || direct.attempt?.pending,
                  onChange: checked => {
                    setToggle({ id, disabled: !checked }); direct.clear()
                    void mutate({ action: "employee.toggle", id, disabled: !checked }, t(checked ? "employeeToggledOn" : "employeeToggledOff", { name }))
                      .finally(() => setToggle(undefined))
                  } }), h("span", { className: "bureau-control-note" }, t(disabled ? "disabled" : "enabled")))),
              h("td", null, h("div", { className: "bureau-employee-actions" },
                workbenchButton(t("direct"), { className: "bureau-employee-direct", disabled: disabled || !props.openNativeSession,
                  "aria-disabled": (busy || direct.attempt?.pending) || undefined,
                  onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
                    if (busy || direct.attempt?.pending) return
                    clearFeedback(); void direct.run({ rowId, employee, trigger: event.currentTarget })
                  } }),
                h(MoreMenu, { label: t("moreEmployee", { name }), open: menuRow === rowId,
                  onOpenChange: open => setMenuRow(current => open ? rowId : current === rowId ? undefined : current),
                   actions: [{ label: t("edit"), onSelect: edit, disabled: busy || direct.attempt?.pending },
                     { label: t("roomSessions"), onSelect: trigger => open({ kind: "edit", employee, trigger, focusTasks: true }),
                       disabled: busy || direct.attempt?.pending },
                     { label: t("remove"), onSelect: deleting, danger: true, disabled: busy || direct.attempt?.pending }] })),
              rowDirect && !rowDirect.workspaces && (rowDirect.pending
                ? h("span", { role: "status", className: "bureau-control-note bureau-employee-direct-pending" }, t("openingDirect"))
                : employeeError(t, rowDirect.error))))
          }))))),
    direct.attempt?.workspaces && h(DirectDialog, { attempt: direct.attempt, t, close: direct.clear,
      returnFocus: restore(direct.attempt.trigger), confirm: id => { if (direct.attempt) void direct.run(direct.attempt, id) } }),
    snapshot && editor && editor.kind !== "delete" && h(EmployeeEditor,
       { snapshot, employee: editor.kind === "edit" ? editor.employee : undefined, t, busy, writeError, mutate, close,
         returnFocus: restore(editor.trigger), focusTasks: editor.kind === "edit" && !!editor.focusTasks, openNativeSession: props.openNativeSession }),
    editor?.kind === "delete" && h(ConfirmDialog, { title: t("remove"), onClose: close, closeLabel: t("close"),
      busy, returnFocus: restore(editor.trigger) },
    h("div", { className: "bureau-overlay-body" }, h("p", null, t("deleteEmployee", { name: editor.employee.name })), employeeError(t, writeError)),
    h("div", { className: "bureau-overlay-footer" }, busy && h("span", { role: "status" }, t("saving")),
      workbenchButton(t("cancel"), { onClick: close, disabled: busy, "data-bureau-initial-focus": true }),
      workbenchButton(t("remove"), { className: "bureau-button-danger", disabled: busy,
        onClick: () => { void mutate({ action: "employee.delete", id: editor.employee.id, confirmed: true },
          t("employeeDeleted", { name: editor.employee.name })).then(success => { if (success) close() }) } }))))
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
