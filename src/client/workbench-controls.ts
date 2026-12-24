import * as React from "react"

const h = React.createElement

type ButtonProps = React.ComponentPropsWithRef<"button"> & {
  variant?: "secondary" | "primary" | "danger"
  ghost?: boolean
  size?: "small" | "icon"
  "data-bureau-initial-focus"?: boolean
}

export function button(content: React.ReactNode, props: ButtonProps = {}, ...more: React.ReactNode[]) {
  const { className, variant = "secondary", ghost, size, ...attributes } = props
  const classes = ["bureau-button", variant !== "secondary" && `bureau-button-${variant}`,
    ghost && "bureau-button-ghost", size && `bureau-button-${size}`, className].filter(Boolean).join(" ")
  return h("button", { type: "button", ...attributes, className: classes }, content, ...more)
}

export function EmptyState({ message, icon, action, className, role }: {
  message: string; icon?: React.ReactElement; action?: React.ReactElement; className?: string; role?: "status"
}) {
  return icon || action ? h("div", { className, role }, icon, h("p", null, message), action)
    : h("p", { className, role }, message)
}

export function SegmentedFilter({ label, selected, options, onChange, className }: {
  label: string; selected: string; onChange(id: string): void; className?: string
  options: readonly { id: string; label: string; count?: string; ref?: React.Ref<HTMLButtonElement> }[]
}) {
  return h("div", { className: className ? `bureau-segmented-filter ${className}` : "bureau-segmented-filter", role: "group", "aria-label": label },
    options.map(({ id, label, count, ref }) => h("button", { key: id, type: "button", ref,
      "aria-pressed": selected === id, onClick: () => onChange(id) }, label, count !== undefined && h("span", null, count))))
}

export function InlineConfirmation({ message, closeLabel, confirmLabel, closeDisabled, confirmDisabled, onClose, onConfirm, groupRef, closeRef }: {
  message: string; closeLabel: string; confirmLabel: string; closeDisabled?: boolean; confirmDisabled?: boolean
  onClose(): void; onConfirm(): void; groupRef?: React.Ref<HTMLDivElement>; closeRef?: React.Ref<HTMLButtonElement>
}) {
  return h("div", { ref: groupRef, className: "bureau-inline-confirm", role: "group", "aria-label": confirmLabel },
    h("p", null, message), h("div", null,
      button(closeLabel, { ref: closeRef, "aria-disabled": closeDisabled || undefined, onClick: () => { if (!closeDisabled) onClose() } }),
      button(confirmLabel, { variant: "danger", "aria-disabled": confirmDisabled || undefined,
        onClick: () => { if (!confirmDisabled) onConfirm() } })))
}
