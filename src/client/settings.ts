import * as React from "react"
import { labelKeys, labelLimit, type Labels } from "../shared/coordinator.js"
import { bureauSections, sectionLabel } from "./bureau-header.js"
import { type Translate, useRequest } from "./coordinator.js"
import { coordinatorRequest } from "./coordinator-request.js"
import { InlineStatus } from "./page-status.js"

const h = React.createElement
const fields = { coordinator: "labelCoordinator", employee: "labelEmployee", department: "labelDepartment",
  room: "labelRoom", direct: "labelDirect", progress: "labelProgress", report: "labelReport" } as const

function labelError(label: string): "labelEmpty" | "labelTooLong" | "nameInvalid" | undefined {
  if (!label.trim()) return "labelEmpty"
  if (label.length > labelLimit) return "labelTooLong"
  if (/[\u0000-\u001f\u007f]/u.test(label)) return "nameInvalid"
}

function RestoreIcon() {
  return h("svg", { "aria-hidden": true, width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
  h("path", { d: "M4 5v5h5M4 10a8 8 0 1 1 1.4 7" }))
}

export function SettingsPanel({ current, defaults, edits, setEdits, setLabels, t }: {
  current: Partial<Labels>; defaults: Labels; edits: Partial<Labels>; setEdits: React.Dispatch<React.SetStateAction<Partial<Labels>>>;
  setLabels(value: Partial<Labels>): void; t: Translate
}) {
  const id = React.useId()
  const inputRefs = React.useRef<Partial<Record<keyof Labels, HTMLInputElement | null>>>({})
  const [feedback, setFeedback] = React.useState<"saved" | "labelsRestored">()
  const draft = { ...defaults, ...current, ...edits }
  const request = useRequest(t)

  function change(key: keyof Labels, value: string) {
    setFeedback(undefined)
    request.clearError()
    setEdits(previous => ({ ...previous, [key]: value }))
  }

  function save(labels: Partial<Labels>, feedbackKey: "saved" | "labelsRestored") {
    setFeedback(undefined)
    void request.run(async signal => {
      const result = await coordinatorRequest<{ labels: Partial<Labels> }>(signal, { action: "labels", labels })
      if (signal.aborted) return
      setLabels(result.labels)
      setEdits({})
      setFeedback(feedbackKey)
    })
  }

  return h("form", { className: "bureau-settings", noValidate: true, "aria-labelledby": `${id}-title`,
    onSubmit: (event: React.FormEvent) => {
      event.preventDefault()
      if (request.busy) return
      const invalid = labelKeys.find(key => labelError(draft[key]))
      if (invalid) { inputRefs.current[invalid]?.focus(); return }
      const next = { ...current, ...edits }
      for (const key of labelKeys) if (edits[key] === defaults[key]) delete next[key]
      save(next, "saved")
    },
  },
  h("h2", { id: `${id}-title`, className: "bureau-settings-title" }, t("labelTitle")),
  h("p", { className: "bureau-settings-help" }, t("labelHelp")),
  h("div", { className: "bureau-settings-layout" },
    h("div", { className: "bureau-settings-labels" }, labelKeys.map(key => {
      const inputId = `${id}-${key}`
      const error = labelError(draft[key])
      const field = t(fields[key])
      return h("div", { key, className: "bureau-settings-row" },
        h("label", { htmlFor: inputId, className: "bureau-settings-name" }, field),
        h("input", { ref: (node: HTMLInputElement | null) => { inputRefs.current[key] = node }, id: inputId,
          className: "bureau-input bureau-settings-input", required: true, readOnly: request.busy, value: draft[key],
          "aria-invalid": error ? true : undefined,
          "aria-describedby": `${inputId}-default${error ? ` ${inputId}-error` : ""}`,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => change(key, event.target.value) }),
        h("span", { id: `${inputId}-default`, className: "bureau-settings-default" }, t("labelDefault", { value: defaults[key] })),
        draft[key] !== defaults[key] && h("button", { type: "button", className: "bureau-button bureau-settings-reset",
          disabled: request.busy, title: t("resetLabel", { label: field }), "aria-label": t("resetLabel", { label: field }),
          onClick: () => { change(key, defaults[key]); inputRefs.current[key]?.focus() } }, h(RestoreIcon)),
        error && h("p", { id: `${inputId}-error`, className: "bureau-settings-field-error", role: "status" }, t(error, { limit: labelLimit })))
    })),
    h("aside", { className: "bureau-settings-preview", "aria-labelledby": `${id}-preview`, "aria-live": "polite" },
      h("h3", { id: `${id}-preview` }, t("labelPreview")),
      h("ul", { className: "bureau-settings-preview-tabs" }, bureauSections.map(key =>
        h("li", { key, "data-bureau-preview-current": key === "room" || undefined }, sectionLabel(key, draft, t)))),
      h("ul", { className: "bureau-settings-preview-samples" }, [
        t("labelPreviewConversation", { name: draft.coordinator }),
        t("labelPreviewDirect", { name: draft.direct }),
        t("progressTab", { progress: draft.progress }),
        draft.report,
      ].map((text, index) => h("li", { key: index }, text))))),
  h("div", { className: "bureau-settings-actions" },
    h("button", { type: "button", className: "bureau-button", "aria-disabled": request.busy || undefined,
      onClick: () => { if (!request.busy) save({}, "labelsRestored") } }, t("reset")),
    h("button", { type: "submit", className: "bureau-button bureau-button-primary", "aria-disabled": request.busy || undefined }, t("save"))),
  request.error && h("p", { className: "bureau-settings-error", role: "alert" }, request.error),
  h(InlineStatus, { message: feedback ? t(feedback) : undefined }))
}
