import * as React from "react"
import { button } from "./workbench-controls.js"

const h = React.createElement

interface OverlayProps {
  title: string
  onClose(): void
  closeLabel: string
  busy?: boolean
  returnFocus?: () => HTMLElement | null
  children?: React.ReactNode
}

function Overlay({ kind, title, onClose, closeLabel, busy, returnFocus, children }: OverlayProps & { kind: "drawer" | "dialog" }) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const restore = React.useRef(returnFocus)
  restore.current = returnFocus
  const titleId = React.useId()
  React.useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    const first = dialog.querySelector<HTMLElement>("[data-bureau-initial-focus]:not(:disabled)")
      ?? (kind === "drawer" ? dialog.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled), select:not(:disabled)") : null)
      ?? dialog.querySelector<HTMLElement>(".bureau-overlay-close")
    first?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      // A write may remove the opener and enable its fallback in the same commit.
      queueMicrotask(() => {
        const target = restore.current?.() ?? opener
        const activeOverlay = document.activeElement?.closest("dialog[open]")
        if (dialog.open || activeOverlay && !activeOverlay.contains(target)) return
        if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: target === opener })
      })
    }
  }, [kind])
  return h("dialog", { ref, className: `bureau-overlay bureau-overlay-${kind}`, "aria-labelledby": titleId, "aria-modal": true,
    onCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault(); event.stopPropagation(); if (!busy) onClose()
    } },
    h("header", { className: "bureau-overlay-header" },
      h("h2", { id: titleId }, title),
       button(h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": true },
         h("path", { d: "M4 4l8 8m0-8-8 8", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" })),
       { size: "icon", ghost: true, className: "bureau-overlay-close", "aria-label": closeLabel,
         "aria-disabled": busy || undefined, onClick: () => { if (!busy) onClose() } })),
    children)
}

/** Native modal stack keeps keyboard focus in the active layer. Mark the desired initial control with data-bureau-initial-focus. */
export function Drawer(props: OverlayProps) { return h(Overlay, { ...props, kind: "drawer" }) }
export function ConfirmDialog(props: OverlayProps) { return h(Overlay, { ...props, kind: "dialog" }) }

export function DeleteConfirmation({ removeLabel, cancelLabel, closeLabel, savingLabel, message, error, busy, close, returnFocus, confirm }: {
  removeLabel: string; cancelLabel: string; closeLabel: string; savingLabel: string; message: string
  error?: React.ReactNode; busy: boolean; close(): void; returnFocus(): HTMLElement | null; confirm(): void
}) {
  return h(ConfirmDialog, { title: removeLabel, onClose: close, closeLabel, busy, returnFocus },
    h("div", { className: "bureau-overlay-body" }, h("p", null, message), error),
    h("div", { className: "bureau-overlay-footer" }, busy && h("span", { role: "status" }, savingLabel),
      button(cancelLabel, { onClick: close, disabled: busy, "data-bureau-initial-focus": true }),
      button(removeLabel, { variant: "danger", disabled: busy, onClick: confirm })))
}

const glyphs = {
  add: "M8 3v10M3 8h10",
  direct: "M13.5 2.5h-11v8h2v3l3-3h6z",
  edit: "m3 10-1 4 4-1 8-8-3-3zM9 4l3 3",
  sessions: "M8 3h5v5m0-5L7 9m0-5H3v9h9V9",
  remove: "M2.5 4.5h11m-8 0V2h5v2.5m-7 0 1 9h7l1-9M6 7v4m4-4v4",
  copy: "M5.5 5.5h8v8h-8zM3 10.5h-.5v-8h8V3",
  person: "M10.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM3 14v-1a5 5 0 0 1 10 0v1",
  restore: "M3 3v4h4M3 7a5 5 0 1 1 1 4.5",
}

export function DirectoryIcon({ name }: { name: keyof typeof glyphs | "department" }) {
  if (name === "department") return h("svg", { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true,
    stroke: "currentColor", strokeWidth: 1.5 }, [4, 13].flatMap(y => [4, 13].map(x =>
    h("rect", { key: `${x},${y}`, x, y, width: 7, height: 7, rx: 1.5 }))))
  return h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", "aria-hidden": true },
    h("path", { d: glyphs[name], stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" }))
}

export function EmployeeAvatar({ name, color }: { name: string; color?: string }) {
  return h("span", { className: "bureau-employee-avatar", "aria-hidden": true,
    style: color ? { "--bureau-employee-color": color } as React.CSSProperties : undefined }, Array.from(name)[0])
}

export interface MenuAction { label: string; icon: keyof typeof glyphs; onSelect(trigger: HTMLButtonElement): void; danger?: boolean; disabled?: boolean }
export function MoreMenu({ label, open, onOpenChange, actions }: {
  label: string; open: boolean; onOpenChange(open: boolean): void; actions: readonly MenuAction[]
}) {
  const menuId = React.useId()
  const root = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  const startAtEnd = React.useRef(false)
  const changeOpen = React.useRef(onOpenChange)
  changeOpen.current = onOpenChange
  const items = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])
  function dismiss() {
    trigger.current?.focus()
    changeOpen.current(false)
  }
  React.useLayoutEffect(() => {
    if (!open) return
    const anchor = trigger.current!
    const popup = menu.current!
    const bottom = Math.min(window.innerHeight,
      root.current?.closest(".bureau-workbench-body")?.getBoundingClientRect().bottom ?? window.innerHeight)
    popup.classList.toggle("bureau-more-menu-above", anchor.getBoundingClientRect().bottom + popup.offsetHeight + 4 > bottom)
    const options = items()
    ;(startAtEnd.current ? options.at(-1) : options[0])?.focus({ preventScroll: true })
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) changeOpen.current(false)
    }
    document.addEventListener("pointerdown", outside)
    return () => document.removeEventListener("pointerdown", outside)
  }, [open])
  return h("div", { className: "bureau-more", ref: root,
    onBlur: (event: React.FocusEvent<HTMLDivElement>) => {
      if (open && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(false)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      const { key } = event
      if (open && key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); return }
      if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return
      event.preventDefault(); event.stopPropagation()
      if (!open) { startAtEnd.current = key === "ArrowUp" || key === "End"; onOpenChange(true); return }
      const options = items()
      const index = options.indexOf(document.activeElement as HTMLButtonElement)
      const next = key === "Home" ? 0 : key === "End" ? options.length - 1
        : (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length
      options[next]?.focus()
    } },
     button(h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "currentColor", "aria-hidden": true },
       [3, 8, 13].map(cx => h("circle", { key: cx, cx, cy: 8, r: 1.2 }))),
     { ref: trigger, size: "icon", ghost: true, className: "bureau-more-trigger", "aria-label": label,
       "aria-expanded": open, "aria-haspopup": "menu", "aria-controls": open ? menuId : undefined,
       onClick: () => { startAtEnd.current = false; onOpenChange(!open) } }),
    open && h("div", { ref: menu, id: menuId, role: "menu", "aria-label": label, className: "bureau-more-menu" },
      actions.map(action => button(h(DirectoryIcon, { name: action.icon }), { key: action.label, role: "menuitem", tabIndex: -1, disabled: action.disabled,
         className: action.danger ? "bureau-more-danger" : undefined,
        onClick: () => { const anchor = trigger.current!; dismiss(); action.onSelect(anchor) } }, action.label))))
}

export function Switch({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled?: boolean; onChange(checked: boolean): void
}) {
  return h("button", { type: "button", role: "switch", "aria-checked": checked, "aria-label": label,
    "aria-disabled": disabled || undefined, className: "bureau-toggle-switch", onClick: () => { if (!disabled) onChange(!checked) } }, h("span"))
}

export function MultiSelectTags({ legend, options, values, onChange, empty, unavailableLabel, help }: {
  legend: string; options: readonly { value: string; text: string; unavailable?: boolean }[]; values: readonly string[]
  onChange(values: string[]): void; empty: string; unavailableLabel: string; help?: string
}) {
  const helpId = React.useId()
  return h("fieldset", { className: "bureau-tags", "aria-describedby": help ? helpId : undefined },
    h("legend", null, legend), help && h("small", { id: helpId, className: "bureau-control-note" }, help),
    options.length ? h("div", { className: "bureau-tag-list" }, options.map(({ value, text, unavailable }) => {
      const checked = values.includes(value)
      return h("label", { key: value, className: "bureau-tag", "data-unavailable": unavailable || undefined },
        h("input", { type: "checkbox", checked, disabled: unavailable && !checked,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.checked
            ? [...values, value] : values.filter(candidate => candidate !== value)) }),
        h("span", null, text, unavailable && h("small", null, ` · ${unavailableLabel}`)))
    })) : h("span", { className: "bureau-control-note" }, empty))
}
