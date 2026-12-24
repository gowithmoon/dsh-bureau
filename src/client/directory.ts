import * as React from "react"
import type en from "./directory.en.json"
import { directPath, type DirectWorkspace } from "../shared/direct.js"
import { directoryNameLimit } from "../shared/directory.js"
import type { DirectoryCommand, DirectorySnapshot, EmployeeInput, EmployeeView, Language } from "../shared/directory.js"
import { ConfirmDialog, DirectoryIcon, Drawer, EmployeeAvatar, MoreMenu, MultiSelectTags, Switch } from "./directory-controls.js"
import { DirectoryRequestError, directoryRequest } from "./directory-request.js"
import { employeeGroups, employeeMembershipOptions, selectEmployeeTemplate, type EmployeeDraft } from "./employee-view.js"
import { EmployeeTaskSessions } from "./employee-task-sessions.js"
import { openEmployeeDirect, type DirectOpen, type DirectSelection } from "./direct-open.js"
import { changedDirectoryFields } from "./directory-diff.js"
import { button, EmptyState } from "./workbench-controls.js"
import { translator, type DirectoryTranslate, type PanelProps } from "./directory-locale.js"
import { departmentColorName } from "./department-view.js"

const h = React.createElement

const errors = new Set<string>(["invalid_input", "invalid_name", "unknown_employee", "unknown_department",
  "unknown_skill", "unknown_mcp", "duplicate_employee_name", "confirmation_required", "storage_incompatible",
  "storage_invalid", "directory_unavailable"])
function errorKey(reason: unknown, fallback: keyof typeof en): keyof typeof en {
  return reason instanceof DirectoryRequestError && errors.has(reason.message) ? reason.message as keyof typeof en : fallback
}

export function useDirectory(lang: Language) {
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
          const next = await directoryRequest(lang, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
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

  async function mutate(command: DirectoryCommand, message?: string | ((before: DirectorySnapshot | undefined, after: DirectorySnapshot) => string)) {
    if (writeRequest.current) return false
    readRequest.current?.abort()
    const controller = new AbortController()
    writeRequest.current = controller
    setBusy(true)
    setSaved(undefined)
    setWriteError(undefined)
    const before = lastSnapshot.current
    try {
      const next = await directoryRequest(lang, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), command)
      if (controller.signal.aborted) return false
      lastSnapshot.current = next
      setSnapshot(next)
      setLoadError(undefined)
      setSaved(typeof message === "function" ? message(before, next) : message ?? translator({ lang })("saved"))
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

export type DirectoryState = ReturnType<typeof useDirectory>
type T = DirectoryTranslate
type EditorProps = Pick<DirectoryState, "busy" | "writeError" | "mutate"> & { t: T; close: () => void }

const blankEmployee: EmployeeInput = { name: "", title: "", persona: "", departmentIds: [], skills: [], mcp: [], disabled: false }

function employeeError(t: T, error?: keyof typeof en, id?: string) {
  return error && h("p", { id, className: "bureau-employee-error", role: "alert" }, t(error))
}

function employeeField(label: string, input: React.ReactNode, error?: React.ReactNode) {
  return h("div", { className: "bureau-employee-field" },
    h("label", { className: "bureau-employee-field" }, label, input), error)
}

function EmployeeEditor({ t, employee, snapshot, mutate, busy, writeError, close, returnFocus, focusTasks, openNativeSession, clearFeedback }: EditorProps & {
  employee?: EmployeeView; snapshot: DirectorySnapshot; returnFocus(): HTMLElement | null
  focusTasks: boolean; openNativeSession?: DirectOpen; clearFeedback(): void
}) {
  const [base] = React.useState<EmployeeInput>(() => employee ?? blankEmployee)
  const [{ draft, template }, setEditor] = React.useState<EmployeeDraft>(() => ({ draft: base }))
  const [submittedName, submitName] = React.useState<string>()
  const [removed, setRemoved] = React.useState({ skills: [] as string[], mcp: [] as string[], departmentIds: [] as string[] })
  const [deleteFrom, setDeleteFrom] = React.useState<HTMLButtonElement>()
  const nameInput = React.useRef<HTMLInputElement>(null)
  const nameErrorId = React.useId()
  const serverNameError = writeError === "invalid_name" || writeError === "duplicate_employee_name" ? writeError : undefined
  const nameError = submittedName === draft.name ? (!draft.name.trim() ? "invalid_name" : serverNameError) : undefined
  React.useEffect(() => { if (nameError && !busy) nameInput.current?.focus() }, [nameError, busy])
  const { departments, capabilities } = snapshot
  function change<K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) {
    setEditor(previous => ({ ...previous, draft: { ...previous.draft, [key]: value } }))
  }
  function changeTags(key: keyof typeof removed, values: string[], available: ReadonlySet<string>) {
    const dropped = draft[key].filter(value => !available.has(value) && !values.includes(value))
    if (dropped.length) setRemoved(previous => ({ ...previous, [key]: [...previous[key], ...dropped] }))
    change(key, values)
  }
  function capabilityTags(key: "skills" | "mcp", legend: string, help: string) {
    const available = new Set(capabilities[key])
    const options = [...new Set([...available, ...draft[key], ...removed[key]])]
      .map(value => ({ value, text: value, unavailable: !available.has(value) }))
    return h(MultiSelectTags, { legend, help, options, values: draft[key], empty: t("noOptions"), unavailableLabel: t("unavailable"),
      onChange: values => changeTags(key, values, available) })
  }
  async function save() {
    const name = draft.name.trim()
    submitName(draft.name)
    if (!name) { nameInput.current?.focus(); return }
    const { title, persona, departmentIds, skills, mcp, disabled } = draft
    const input = { name, title, persona, departmentIds, skills, mcp, disabled }
    if (await mutate(employee ? { action: "employee.update", id: employee.id, input: changedDirectoryFields(base, input) }
      : { action: "employee.create", input })) close()
  }
  const known = new Set(departments.map(({ id }) => id))
  const taskSessions = employee && h(EmployeeTaskSessions, { key: employee.id, employeeId: employee.id, t, initialFocus: focusTasks,
    open: openNativeSession, busy, onOpened: close })
  return h(React.Fragment, null, h(Drawer, { title: employee ? t("editEmployee", { name: employee.name }) : t("newEmployee"),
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
          options: employeeMembershipOptions(departments, draft.departmentIds, removed.departmentIds),
          onChange: values => changeTags("departmentIds", values, known) }),
        capabilityTags("skills", t("skills"), t("skillsHelp")),
        capabilityTags("mcp", t("mcp"), t("mcpHelp")),
        employeeError(t, serverNameError || deleteFrom ? undefined : writeError)),
      !focusTasks && taskSessions),
     h("div", { className: "bureau-overlay-footer" },
       employee && button(t("remove"), { variant: "danger", className: "bureau-editor-delete", disabled: busy,
         onClick: (event: React.MouseEvent<HTMLButtonElement>) => { clearFeedback(); setDeleteFrom(event.currentTarget) } }),
       busy && h("span", { role: "status", className: "bureau-control-note" }, t("saving")),
        button(t("cancel"), { onClick: close, disabled: busy }),
        button(t("save"), { variant: "primary", type: "submit", disabled: busy })))),
    employee && deleteFrom && h(DeleteEmployee, { employee, t, busy, writeError, mutate, deleted: close,
      close: () => { clearFeedback(); setDeleteFrom(undefined) }, returnFocus: () => deleteFrom }))
}

function DeleteEmployee({ employee, t, close, deleted = close, returnFocus, busy, writeError, mutate }: EditorProps & {
  employee: EmployeeView; returnFocus(): HTMLElement | null; deleted?(): void
}) {
  return h(ConfirmDialog, { title: t("remove"), onClose: close, closeLabel: t("close"), busy, returnFocus },
    h("div", { className: "bureau-overlay-body" }, h("p", null, t("deleteEmployee", { name: employee.name })), employeeError(t, writeError)),
    h("div", { className: "bureau-overlay-footer" }, busy && h("span", { role: "status" }, t("saving")),
      button(t("cancel"), { onClick: close, disabled: busy, "data-bureau-initial-focus": true }),
      button(t("remove"), { variant: "danger", disabled: busy, onClick: () => {
        void mutate({ action: "employee.delete", id: employee.id, confirmed: true },
          t("employeeDeleted", { name: employee.name })).then(success => { if (success) deleted() })
      } })))
}

type DirectTarget = { rowId: string; employee: EmployeeView; trigger: HTMLElement }
type DirectAttempt = DirectTarget & { workspaces?: readonly DirectWorkspace[]; pending: boolean; error?: keyof typeof en; retry?: DirectSelection }

function useDirect(open?: DirectOpen) {
  const [attempt, setAttempt] = React.useState<DirectAttempt>()
  const request = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => request.current?.abort(), [])
  async function run(target: DirectTarget, selection: DirectSelection = { employeeId: target.employee.id }) {
    if (!open || request.current) return
    const controller = new AbortController()
    request.current = controller
    const { rowId, employee, trigger } = target
    const existing = attempt?.rowId === rowId ? attempt.workspaces : undefined
    const previousFailure = target === attempt ? attempt : undefined
    setAttempt({ rowId, employee, trigger, workspaces: existing, pending: true,
      error: previousFailure?.error, retry: previousFailure?.retry })
    try {
      const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      const result = await openEmployeeDirect(new URL(directPath, document.baseURI), selection, deadline, open)
      if (controller.signal.aborted) return
      if (result.kind === "opened") setAttempt(undefined)
      else if (result.kind === "choose") setAttempt({ rowId, employee, trigger, workspaces: result.workspaces, pending: false })
      else setAttempt({ rowId, employee, trigger, workspaces: existing, pending: false, error: result.error, retry: result.retry })
    } finally { request.current = null }
  }
  return { attempt, run, retry: () => { if (attempt?.retry) void run(attempt, attempt.retry) },
    clear: () => { if (!request.current) setAttempt(undefined) } }
}

function DirectDialog({ attempt, t, close, confirm, retry, returnFocus }: { attempt: DirectAttempt; t: T; close(): void; retry(): void;
  confirm(id: string): void; returnFocus(): HTMLElement | null }) {
  const [selection, select] = React.useState("")
  const { workspaces, pending, error } = attempt
  const nativeRetry = !!attempt.retry?.sessionId
  const retryingWorkspace = !!attempt.retry && attempt.retry.workspaceId === selection
  const workspacesId = React.useId()
  return h(ConfirmDialog, { title: t("directWith", { name: attempt.employee.name }), onClose: close,
    closeLabel: t("close"), busy: pending, returnFocus },
    h("form", { className: "bureau-employee-form",
      onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault(); if (!pending) { if (nativeRetry) retry(); else if (selection) confirm(selection) }
      } },
    h("div", { className: "bureau-overlay-body" }, !nativeRetry && (workspaces?.length
      ? h("fieldset", { className: "bureau-workspace-options", disabled: pending },
        h("legend", null, t("directWorkspace")),
        workspaces.map(ws => h("label", { className: "bureau-workspace-option", key: ws.id },
          h("input", { type: "radio", name: workspacesId, checked: selection === ws.id, onChange: () => select(ws.id) }),
          h("span", null, ws.title || ws.path), ws.title && h("small", { className: "bureau-control-note" }, ws.path))))
       : h(EmptyState, { message: t("directNoWorkspaces") })), employeeError(t, error)),
    h("div", { className: "bureau-overlay-footer" },
      pending && h("span", { role: "status", className: "bureau-control-note" }, t("openingDirect")),
       button(t("cancel"), { onClick: close, disabled: pending, "data-bureau-initial-focus": true }),
       (nativeRetry || !!workspaces?.length) && button(t(nativeRetry || retryingWorkspace ? "retry" : "openDirect"),
         { type: "submit", variant: "primary", disabled: (!selection && !nativeRetry) || pending }))))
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
  const table = React.useRef<HTMLTableElement>(null)
  const [toggle, setToggle] = React.useState<{ id: string; disabled: boolean }>()
  const direct = useDirect(props.openNativeSession)
  const departments = snapshot?.departments ?? []
  const employees = snapshot?.employees ?? []
  const departmentById = new Map(departments.map(department => [department.id, department]))
  const groups = employeeGroups(employees, departments)
  const disabledCount = employees.filter(employee => toggle?.id === employee.id ? toggle.disabled : employee.disabled).length
  function open(next: NonNullable<typeof editor>) { clearFeedback(); direct.clear(); setEditor(next) }
  const restore = (trigger: HTMLElement, employeeId?: string) => () => {
    if (trigger.isConnected) return trigger
    const relocated = employeeId && Array.from(table.current?.rows ?? []).find(row => row.dataset.bureauEmployee === employeeId)
      ?.querySelector<HTMLButtonElement>(".bureau-employee-name")
    return relocated || newButton.current
  }
  const close = () => setEditor(undefined)
  return h("section", { className: "bureau-employees", "aria-label": t("employee") },
    h("div", { className: "bureau-employees-toolbar" },
      h("p", { className: "bureau-employees-summary" }, snapshot && [t("employeeCount", { count: employees.length }),
        disabledCount > 0 && t("disabledCount", { count: disabledCount })].filter(Boolean).join(" · ")),
       loadError && button(t("retry"), { onClick: refresh, disabled: busy }),
        button(h(DirectoryIcon, { name: "add" }), { ref: newButton, variant: "primary", disabled: !snapshot || busy || direct.attempt?.pending,
         onClick: (event: React.MouseEvent<HTMLButtonElement>) => open({ kind: "new", trigger: event.currentTarget }) }, t("newEmployee"))),
    employeeError(t, loadError), !editor && employeeError(t, writeError),
    h("p", { className: "bureau-inline-status", role: "status" },
      !editor && busy ? t("saving") : !snapshot && !loadError ? t("loading") : saved ?? ""),
    snapshot?.capabilities.warnings.includes("skills") && h("p", { className: "bureau-control-note" }, t("skillsWarning")),
    snapshot?.capabilities.warnings.includes("mcp") && h("p", { className: "bureau-control-note" }, t("mcpWarning")),
     snapshot && (groups.length === 0 ? h(EmptyState, { className: "bureau-directory-empty", message: t("noEmployees"),
       icon: h(DirectoryIcon, { name: "person" }) })
      : h("table", { ref: table, className: "bureau-employees-table", "aria-label": t("employee") },
        h("thead", null, h("tr", null,
          h("th", { scope: "col" }, t("name")), h("th", { scope: "col", className: "bureau-employee-extra" }, t("membership")),
          h("th", { scope: "col", className: "bureau-employee-extra" }, t("skillsAndMcp")), h("th", { scope: "col" }, t("status")),
          h("th", { scope: "col", className: "bureau-employee-action-heading" }, t("rowActions")))),
        groups.map(({ department, rows }) => h("tbody", { key: department?.id ?? "" },
          h("tr", { className: "bureau-employee-group" }, h("th", { scope: "rowgroup", colSpan: 5 },
            h("span", { className: "bureau-employee-group-label" },
              h("span", { role: department ? "img" : undefined, "aria-label": department && t(departmentColorName(department.color)),
                "aria-hidden": !department || undefined, className: "bureau-employee-swatch", style: departmentColor(department?.color) }),
              department?.name ?? t("unassigned"), h("span", { className: "bureau-control-note" }, rows.length)))),
          rows.map(({ id: rowId, employee }) => {
            const { id, name, title, departmentIds, skills, mcp } = employee
            const disabled = toggle?.id === id ? toggle.disabled : employee.disabled
            const memberships = departmentIds.flatMap(value => departmentById.get(value) ?? [])
            const color = memberships.find(item => item.color)?.color
            const rowDirect = direct.attempt?.rowId === rowId ? direct.attempt : undefined
            const edit = (trigger: HTMLElement) => open({ kind: "edit", employee, trigger })
            const deleting = (trigger: HTMLElement) => open({ kind: "delete", employee, trigger })
            return h("tr", { id: rowId, key: rowId, className: "bureau-employee-row", "data-bureau-employee": id, "data-disabled": disabled || undefined },
              h("th", { scope: "row", className: "bureau-employee-name-cell" },
                 button(h(EmployeeAvatar, { name, color }),
                   { ghost: true, className: "bureau-employee-name",
                   "aria-disabled": (busy || direct.attempt?.pending) || undefined,
                   onClick: (event: React.MouseEvent<HTMLButtonElement>) => { if (!busy && !direct.attempt?.pending) edit(event.currentTarget) } },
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
                  button(h(DirectoryIcon, { name: "direct" }),
                    { size: "small", className: "bureau-employee-direct", disabled: disabled || !props.openNativeSession,
                  "aria-disabled": (busy || direct.attempt?.pending) || undefined,
                  onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
                    if (busy || direct.attempt?.pending) return
                     clearFeedback()
                     if (rowDirect?.retry && !rowDirect.workspaces) direct.retry()
                     else void direct.run({ rowId, employee, trigger: event.currentTarget })
                  } }, t(rowDirect?.retry && !rowDirect.workspaces ? "retry" : "direct")),
                h(MoreMenu, { label: t("moreEmployee", { name }), open: menuRow === rowId,
                  onOpenChange: open => setMenuRow(current => open ? rowId : current === rowId ? undefined : current),
                   actions: [{ label: t("edit"), icon: "edit", onSelect: edit, disabled: busy || direct.attempt?.pending },
                     { label: t("roomSessions"), icon: "sessions", onSelect: trigger => open({ kind: "edit", employee, trigger, focusTasks: true }),
                       disabled: busy || direct.attempt?.pending },
                     { label: t("remove"), icon: "remove", onSelect: deleting, danger: true, disabled: busy || direct.attempt?.pending }] })),
               rowDirect && !rowDirect.workspaces && h(React.Fragment, null,
                 rowDirect.pending && h("span", { role: "status", className: "bureau-control-note bureau-employee-direct-pending" }, t("openingDirect")),
                 employeeError(t, rowDirect.error))))
          }))))),
    direct.attempt?.workspaces && h(DirectDialog, { attempt: direct.attempt, t, close: direct.clear, retry: direct.retry,
      returnFocus: restore(direct.attempt.trigger), confirm: workspaceId => {
        if (direct.attempt) void direct.run(direct.attempt, { employeeId: direct.attempt.employee.id, workspaceId })
      } }),
     snapshot && editor && editor.kind !== "delete" && h(EmployeeEditor,
        { snapshot, employee: editor.kind === "edit" ? editor.employee : undefined, t, busy, writeError, mutate, close, clearFeedback,
          returnFocus: restore(editor.trigger, editor.kind === "edit" ? editor.employee.id : undefined),
          focusTasks: editor.kind === "edit" && !!editor.focusTasks, openNativeSession: props.openNativeSession }),
     editor?.kind === "delete" && h(DeleteEmployee, { employee: editor.employee, t, close, busy, writeError, mutate,
       returnFocus: restore(editor.trigger) }))
}
