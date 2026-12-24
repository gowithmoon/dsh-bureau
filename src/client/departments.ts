import * as React from "react"
import { directoryNameLimit } from "../shared/directory.js"
import type { DepartmentInput, DepartmentView, DirectorySnapshot, EmployeeView } from "../shared/directory.js"
import { ConfirmDialog, DirectoryIcon, Drawer, EmployeeAvatar, MoreMenu, MultiSelectTags } from "./directory-controls.js"
import { useDirectory, type DirectoryState } from "./directory.js"
import { translator, type DirectoryTranslate, type PanelProps } from "./directory-locale.js"
import { defaultFields, departmentColorName, departmentColors, departmentDraft, departmentSave, initialDefaultRecipients,
  prepareDefaultReplacement, restoredBuiltins } from "./department-view.js"
import { button, EmptyState } from "./workbench-controls.js"

const h = React.createElement
type Key = Parameters<DirectoryTranslate>[0]
type OverlayProps = Pick<DirectoryState, "mutate" | "writeError" | "busy"> & {
  t: DirectoryTranslate; close(): void; returnFocus(): HTMLElement | null
}

function error(t: DirectoryTranslate, key?: Key, id?: string) {
  return key && h("p", { id, role: "alert", className: "bureau-department-error" }, t(key))
}

function warning(t: DirectoryTranslate, busy: boolean) {
  return busy && h("span", { className: "bureau-control-note", role: "status" }, t("saving"))
}

function field(label: string, control: React.ReactNode, feedback?: React.ReactNode) {
  return h("div", { className: "bureau-department-field" }, h("label", { className: "bureau-department-field" }, label, control), feedback)
}

function swatchStyle(color?: string) {
  return color ? { "--bureau-department-color": color } as React.CSSProperties : undefined
}

function ColorPicker({ t, saved, color, change }: {
  t: DirectoryTranslate; saved?: string; color?: string; change(value: string): void
}) {
  const group = React.useId()
  return h("fieldset", { className: "bureau-department-colors" }, h("legend", null, t("color")),
    h("div", { className: "bureau-department-palette" }, departmentColors(saved).map(value => {
      const label = t(departmentColorName(value))
      return h("label", { className: "bureau-department-color-option", key: value, title: label },
        h("input", { type: "radio", name: group, value, checked: value === (color ?? ""), "aria-label": label,
          onChange: () => change(value) }),
        h("span", { className: "bureau-department-swatch", "data-empty": !value || undefined,
          "aria-hidden": true, style: swatchStyle(value) }))
    })))
}

function DepartmentEditor({ t, department, snapshot, busy, writeError, close, returnFocus, mutate, clearFeedback }: OverlayProps & {
  department?: DepartmentView; snapshot: DirectorySnapshot; clearFeedback(): void
}) {
  const [base] = React.useState(() => departmentDraft(department, snapshot.departments))
  const [draft, setDraft] = React.useState(base)
  const [order, setOrder] = React.useState(String(base.order))
  const [invalid, setInvalid] = React.useState<"invalid_name" | "invalid_order">()
  const [submittedName, submitName] = React.useState<string>()
  const [deleteFrom, setDeleteFrom] = React.useState<HTMLButtonElement>()
  const nameInput = React.useRef<HTMLInputElement>(null)
  const orderInput = React.useRef<HTMLInputElement>(null)
  const nameErrorId = React.useId()
  const orderErrorId = React.useId()
  const nameError = invalid === "invalid_name" || (writeError === "invalid_name" && submittedName === draft.name)
  const orderError = invalid === "invalid_order"
  const { capabilities } = snapshot

  React.useEffect(() => {
    if (!busy && writeError === "invalid_name" && nameError) nameInput.current?.focus()
  }, [busy, nameError, writeError])

  function change<K extends keyof DepartmentInput>(key: K, value: DepartmentInput[K]) {
    setDraft(previous => ({ ...previous, [key]: value }))
  }
  function capabilityTags(key: "defaultSkills" | "defaultMcp", available: string[], help: string) {
    const known = new Set(available)
    const options = [...new Set([...available, ...base[key], ...draft[key]])]
      .map(value => ({ value, text: value, unavailable: !known.has(value) }))
    return h(MultiSelectTags, { legend: t(key), help, options, values: draft[key],
      empty: t("noOptions"), unavailableLabel: t("unavailable"), onChange: values => change(key, values) })
  }
  async function save() {
    const result = departmentSave(department?.id, base, draft, order)
    if ("error" in result) {
      setInvalid(result.error)
      ;(result.error === "invalid_name" ? nameInput : orderInput).current?.focus()
      return
    }
    setInvalid(undefined)
    submitName(draft.name)
    if (await mutate(result.command)) close()
  }

  return h(React.Fragment, null, h(Drawer, { title: department ? t("editDepartment", { name: department.name }) : t("newDepartment"),
    closeLabel: t("close"), onClose: close, returnFocus, busy },
    h("form", { className: "bureau-department-form", noValidate: true, onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault(); if (!busy) void save()
    } }, h("div", { className: "bureau-overlay-body" },
      h("fieldset", { className: "bureau-department-fields", disabled: busy },
        field(t("name"), h("input", { ref: nameInput, className: "bureau-input", value: draft.name, required: true,
          maxLength: directoryNameLimit, "data-bureau-initial-focus": true, "aria-invalid": nameError || undefined,
          "aria-describedby": nameError ? nameErrorId : undefined, onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            setInvalid(undefined); submitName(undefined); change("name", event.currentTarget.value)
          } }), error(t, nameError ? "invalid_name" : undefined, nameErrorId)),
        field(t("duty"), h("input", { className: "bureau-input", value: draft.duty,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => change("duty", event.currentTarget.value) })),
        field(t("defaultPersona"), h("textarea", { className: "bureau-input", rows: 4, value: draft.defaultPersona,
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => change("defaultPersona", event.currentTarget.value) })),
        capabilityTags("defaultSkills", capabilities.skills, t("skillsHelp")),
        capabilityTags("defaultMcp", capabilities.mcp, t("mcpHelp")),
        h(ColorPicker, { t, saved: base.color, color: draft.color, change: value => change("color", value) }),
        field(t("order"), h("input", { ref: orderInput, className: "bureau-input bureau-department-order", type: "number", step: 1,
          value: order, required: true, "aria-invalid": orderError || undefined, "aria-describedby": orderError ? orderErrorId : undefined,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setInvalid(undefined); setOrder(event.currentTarget.value) } }),
        error(t, orderError ? "invalid_order" : undefined, orderErrorId)),
        error(t, writeError === "invalid_name" || deleteFrom ? undefined : writeError))),
    h("div", { className: "bureau-overlay-footer" }, warning(t, busy),
      department && button(t("remove"), { variant: "danger", className: "bureau-editor-delete", disabled: busy,
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => { clearFeedback(); setDeleteFrom(event.currentTarget) } }),
      button(t("cancel"), { onClick: close, disabled: busy }),
      button(t("save"), { type: "submit", variant: "primary", disabled: busy })))),
    department && deleteFrom && h(DeleteDepartment, { department, t, busy, writeError, mutate, deleted: close,
      close: () => { clearFeedback(); setDeleteFrom(undefined) }, returnFocus: () => deleteFrom }))
}

function ApplyDefaults({ t, department, departments, employees, close, returnFocus, busy, writeError, mutate }: OverlayProps & {
  department: DepartmentView; departments: DepartmentView[]; employees: EmployeeView[]
}) {
  const [selected, setSelected] = React.useState(() => initialDefaultRecipients(department.id, employees))
  const [fields, setFields] = React.useState<string[]>([])
  const [confirmation, confirm] = React.useState<ReturnType<typeof prepareDefaultReplacement<EmployeeView>>>()
  const nextTarget = React.useRef<HTMLButtonElement>(null)
  const backTarget = React.useRef<HTMLButtonElement>(null)
  const focusStep = React.useRef(false)
  const ready = prepareDefaultReplacement(department.id, employees, selected, fields)
  const colors = new Map(departments.map(({ id, color }) => [id, color]))

  React.useLayoutEffect(() => {
    if (!focusStep.current) return
    focusStep.current = false
    ;(confirmation ? backTarget.current : nextTarget.current)?.focus()
  }, [confirmation])

  function go(next?: typeof confirmation) { focusStep.current = true; confirm(next) }

  return h(Drawer, { title: t("applyHeading", { name: department.name }), closeLabel: t("close"), onClose: close, returnFocus, busy },
    h("div", { className: "bureau-overlay-body bureau-department-step" }, confirmation
      ? h(React.Fragment, null,
        h("p", null, t("applyConfirm", { name: department.name, fields: confirmation.command.fields.map(key => t(key)).join(t("separator")) })),
        h("p", { className: "bureau-control-note" }, t("applyRecipientCount", { count: confirmation.recipients.length })),
        h("ul", { className: "bureau-department-recipients", role: "list" }, confirmation.recipients.map(({ id, name, title, departmentIds }) =>
          h("li", { key: id }, h(EmployeeAvatar, { name, color: departmentIds.map(id => colors.get(id)).find(Boolean) }),
            h("span", null, h("strong", null, name), h("small", { className: "bureau-control-note" }, title || t("noTitle")))))), error(t, writeError))
      : h(React.Fragment, null, h("p", { className: "bureau-control-note" }, t("applyHelp")),
        h(MultiSelectTags, { legend: t("applyEmployees"), empty: t("noOptions"), unavailableLabel: t("unavailable"),
          options: employees.map(({ id, name }) => ({ value: id, text: name })), values: selected, onChange: setSelected }),
        h(MultiSelectTags, { legend: t("applyFields"), empty: t("noOptions"), unavailableLabel: t("unavailable"),
          options: defaultFields.map(value => ({ value, text: t(value) })), values: fields, onChange: setFields }))),
    h("div", { className: "bureau-overlay-footer" }, warning(t, busy), confirmation
      ? h(React.Fragment, null,
        button(t("back"), { ref: backTarget, onClick: () => go(), disabled: busy }),
         button(t("replaceDefaults"), { variant: "primary", disabled: busy, onClick: () => {
          void mutate(confirmation.command, t("defaultsApplied")).then(success => { if (success) close() })
        } }))
      : h(React.Fragment, null, button(t("cancel"), { onClick: close }),
         button(t("next"), { ref: nextTarget, variant: "primary", disabled: !ready, onClick: () => { if (ready) go(ready) } }))))
}

function DeleteDepartment({ department, t, close, deleted = close, returnFocus, busy, writeError, mutate }: OverlayProps & {
  department: DepartmentView; deleted?(): void
}) {
  return h(ConfirmDialog, { title: t("remove"), onClose: close, closeLabel: t("close"), returnFocus, busy },
    h("div", { className: "bureau-overlay-body" }, h("p", null, t("deleteDepartment", { name: department.name })), error(t, writeError)),
    h("div", { className: "bureau-overlay-footer" }, warning(t, busy),
      button(t("cancel"), { onClick: close, disabled: busy, "data-bureau-initial-focus": true }),
       button(t("remove"), { variant: "danger", disabled: busy, onClick: () => {
        void mutate({ action: "department.delete", id: department.id, confirmed: true }, t("departmentDeleted", { name: department.name }))
           .then(success => { if (success) deleted() })
      } })))
}

type Editor = ({ kind: "new" } | { kind: "edit" | "apply" | "delete"; department: DepartmentView }) & { trigger: HTMLElement }

export function DepartmentPanel(props: PanelProps = {}) {
  const t = translator(props)
  const { snapshot, busy, loadError, writeError, saved, refresh, mutate, clearFeedback } = useDirectory(props.lang ?? "zh")
  const [editor, setEditor] = React.useState<Editor>()
  const [menuRow, setMenuRow] = React.useState<string>()
  const newButton = React.useRef<HTMLButtonElement>(null)
  const restoreButton = React.useRef<HTMLButtonElement>(null)
  const table = React.useRef<HTMLTableElement>(null)
  const [copiedId, focusCopy] = React.useState<string>()
  const restoreTrigger = React.useRef<HTMLButtonElement>(null)
  const counts = new Map<string, number>()
  for (const employee of snapshot?.employees ?? []) {
    for (const id of employee.departmentIds) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  function open(next: Editor) { clearFeedback(); setEditor(next) }
  const overlay = { t, busy, mutate, writeError, close: () => setEditor(undefined),
    returnFocus: () => editor?.trigger.isConnected ? editor.trigger : newButton.current }

  React.useLayoutEffect(() => {
    if (!copiedId) return
    Array.from(table.current?.rows ?? []).find(row => row.dataset.bureauDepartment === copiedId)
      ?.querySelector<HTMLButtonElement>(".bureau-department-name")?.focus()
    focusCopy(undefined)
  }, [copiedId])
  React.useLayoutEffect(() => {
    if (!busy && restoreTrigger.current) {
      if (!restoreTrigger.current.isConnected && document.activeElement === document.body) restoreButton.current?.focus()
      restoreTrigger.current = null
    }
  }, [busy])

  function restore(event: React.MouseEvent<HTMLButtonElement>) {
    if (busy) return
    restoreTrigger.current = event.currentTarget
    void mutate({ action: "department.restore" }, (before, after) => {
      const count = restoredBuiltins(before?.departments ?? [], after.departments)
      return t(count ? "builtinsRestored" : "noBuiltinsMissing", { count })
    })
  }

  function copy(id: string, name: string) {
    void mutate({ action: "department.copy", id }, (before, after) => {
      const known = new Set(before?.departments.map(item => item.id))
      const added = after.departments.filter(item => !item.builtin && !known.has(item.id))
      const copied = added.length === 1 ? added[0] : undefined
      if (!copied) return t("departmentCopied", { name })
      focusCopy(copied.id)
      return t("departmentCopyCreated", { name: copied.name })
    })
  }

  const restoreAction = button(h(DirectoryIcon, { name: "restore" }), { ref: restoreButton,
    "aria-disabled": busy || undefined, onClick: restore }, t("restore"))

  return h("section", { className: "bureau-departments", "aria-label": t("department") },
    h("div", { className: "bureau-departments-toolbar" },
      h("p", { className: "bureau-departments-summary" }, snapshot && t("departmentCount", { count: snapshot.departments.length })),
      loadError && button(t("retry"), { onClick: refresh, disabled: busy }),
      !!snapshot?.departments.length && restoreAction,
       button(h(DirectoryIcon, { name: "add" }), { ref: newButton, variant: "primary", disabled: !snapshot,
        "aria-disabled": busy || undefined, onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
          if (!busy) open({ kind: "new", trigger: event.currentTarget })
        } }, t("newDepartment"))),
    error(t, loadError), !editor && error(t, writeError),
    h("p", { className: "bureau-inline-status", role: "status" },
      !editor && busy ? t("saving") : !snapshot && !loadError ? t("loading") : saved ?? ""),
    snapshot?.capabilities.warnings.includes("skills") && h("p", { className: "bureau-control-note" }, t("skillsWarning")),
    snapshot?.capabilities.warnings.includes("mcp") && h("p", { className: "bureau-control-note" }, t("mcpWarning")),
    snapshot && (snapshot.departments.length ? h("table", { ref: table, className: "bureau-departments-table", "aria-label": t("department") },
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, t("departmentIdentity")),
        h("th", { scope: "col", className: "bureau-department-count" }, t("departmentEmployeeCount")),
        h("th", { scope: "col", className: "bureau-department-count" }, t("departmentDefaults")),
        h("th", { scope: "col" }, t("departmentSource")),
        h("th", { scope: "col", className: "bureau-department-action-heading" }, t("rowActions")))),
      h("tbody", null, snapshot.departments.map(department => {
        const { id, name, duty, color, builtin, defaultSkills, defaultMcp } = department
        const edit = (trigger: HTMLElement) => { if (!busy) open({ kind: "edit", department, trigger }) }
        return h("tr", { key: id, "data-bureau-department": id },
          h("th", { scope: "row" }, h("div", { className: "bureau-department-identity" },
            h("span", { className: "bureau-department-swatch", style: swatchStyle(color), "data-empty": !color || undefined,
              title: t(departmentColorName(color)), role: "img", "aria-label": t(departmentColorName(color)) }),
            button(h("span", null, h("strong", null, name), h("small", { className: "bureau-control-note" }, duty || t("noDuty"))),
              { ghost: true, className: "bureau-department-name", "aria-disabled": busy || undefined,
                onClick: (event: React.MouseEvent<HTMLButtonElement>) => edit(event.currentTarget) }))),
          h("td", { className: "bureau-department-count" }, counts.get(id) ?? 0),
          h("td", { className: "bureau-department-count" }, t("counts", { skills: defaultSkills.length, mcp: defaultMcp.length })),
          h("td", { className: "bureau-department-source" }, t(builtin ? "builtin" : "customDepartment")),
          h("td", null, h("div", { className: "bureau-department-actions" },
             button(t("edit"), { size: "small", "aria-label": t("editDepartment", { name }),
              "aria-disabled": busy || undefined, onClick: (event: React.MouseEvent<HTMLButtonElement>) => edit(event.currentTarget) }),
            h(MoreMenu, { label: t("moreDepartment", { name }), open: menuRow === id,
              onOpenChange: open => setMenuRow(current => open && !busy ? id : current === id ? undefined : current),
              actions: [
                { label: t("copy"), icon: "copy", disabled: busy, onSelect: () => copy(id, name) },
                { label: t("apply"), icon: "person", disabled: busy, onSelect: trigger => open({ kind: "apply", department, trigger }) },
                { label: t("remove"), icon: "remove", disabled: busy, danger: true, onSelect: trigger => open({ kind: "delete", department, trigger }) },
              ] }))))
       }))) : h(EmptyState, { className: "bureau-directory-empty", message: t("noDepartments"), action: restoreAction })),
    snapshot && (editor?.kind === "new" || editor?.kind === "edit") && h(DepartmentEditor,
      { ...overlay, snapshot, clearFeedback, department: editor.kind === "edit" ? editor.department : undefined }),
    snapshot && editor?.kind === "apply" && h(ApplyDefaults, { ...overlay, department: editor.department,
      departments: snapshot.departments, employees: snapshot.employees }),
    editor?.kind === "delete" && h(DeleteDepartment, { ...overlay, department: editor.department }))
}
