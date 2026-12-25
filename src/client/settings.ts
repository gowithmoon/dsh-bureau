import * as React from "react"
import { coordinatorPersonaLimit, labelKeys, labelLimit, type CoordinatorPersona, type Labels } from "../shared/coordinator.js"
import { bureauSections, sectionLabel } from "./bureau-header.js"
import { type Translate, useRequest } from "./coordinator.js"
import { coordinatorRequest } from "./coordinator-request.js"
import { InlineStatus } from "./page-status.js"
import { personaField } from "./persona-view.js"
import { button } from "./workbench-controls.js"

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

export function SettingsPanel({ current, defaults, edits, setEdits, setLabels, persona, setPersona, personaDraft, setPersonaDraft, t }: {
  current: Partial<Labels>; defaults: Labels; edits: Partial<Labels>; setEdits: React.Dispatch<React.SetStateAction<Partial<Labels>>>;
  setLabels(value: Partial<Labels>): void; persona: CoordinatorPersona; setPersona(value: CoordinatorPersona): void;
  personaDraft: string | undefined; setPersonaDraft(value: string | undefined): void; t: Translate
}) {
  return h("div", { className: "bureau-settings" },
    h(DisplayLabels, { current, defaults, edits, setEdits, setLabels, t }),
    h(PersonaEditor, { persona, setPersona, personaDraft, setPersonaDraft, coordinator: current.coordinator ?? defaults.coordinator, t }))
}

function DisplayLabels({ current, defaults, edits, setEdits, setLabels, t }: Pick<Parameters<typeof SettingsPanel>[0],
  "current" | "defaults" | "edits" | "setEdits" | "setLabels" | "t">) {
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

  return h("form", { noValidate: true, "aria-labelledby": `${id}-title`,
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
         draft[key] !== defaults[key] && button(h(RestoreIcon), { size: "icon", ghost: true, className: "bureau-settings-reset",
          disabled: request.busy, title: t("resetLabel", { label: field }), "aria-label": t("resetLabel", { label: field }),
           onClick: () => { change(key, defaults[key]); inputRefs.current[key]?.focus() } }),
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
     button(t("reset"), { "aria-disabled": request.busy || undefined,
       onClick: () => { if (!request.busy) save({}, "labelsRestored") } }),
     button(t("save"), { type: "submit", variant: "primary", "aria-disabled": request.busy || undefined })),
  request.error && h("p", { className: "bureau-settings-error", role: "alert" }, request.error),
  h(InlineStatus, { message: feedback ? t(feedback) : undefined }))
}

function PersonaEditor({ persona, setPersona, personaDraft, setPersonaDraft, coordinator, t }:
  Pick<Parameters<typeof SettingsPanel>[0], "persona" | "setPersona" | "personaDraft" | "setPersonaDraft" | "t"> & { coordinator: string }) {
  const id = React.useId()
  const textarea = React.useRef<HTMLTextAreaElement>(null)
  const [feedback, setFeedback] = React.useState<"personaSaved" | "personaRestored">()
  const request = useRequest(t)
  const text = personaDraft ?? persona.text
  const changed = text !== persona.text
  const { count, overLimit, error } = personaField(text, request.errorCode)
  const canReset = changed || !persona.isDefault

  function update(action: { action: "persona.save"; text: string } | { action: "persona.reset" }) {
    setFeedback(undefined)
    void request.run(async signal => {
      const result = await coordinatorRequest<{ persona: CoordinatorPersona }>(signal, action)
      if (signal.aborted) return
      setPersona(result.persona)
      setPersonaDraft(undefined)
      setFeedback(action.action === "persona.reset" ? "personaRestored" : "personaSaved")
    })
  }

  return h("form", { className: "bureau-settings-persona", noValidate: true, "aria-labelledby": `${id}-title`,
    onSubmit: (event: React.FormEvent) => {
      event.preventDefault()
      if (request.busy || !changed) return
      if (overLimit) { textarea.current?.focus(); return }
      update({ action: "persona.save", text })
    },
  },
  h("h2", { id: `${id}-title`, className: "bureau-settings-title" },
    h("label", { htmlFor: id }, t("personaTitle", { coordinator }))),
  h("p", { id: `${id}-help`, className: "bureau-settings-help" },
    t("personaHelp", { placeholders: labelKeys.map(key => `{${key}}`).join(", ") })),
  h("textarea", { ref: textarea, id, className: "bureau-input", rows: 6, value: text, readOnly: request.busy,
    "aria-describedby": `${id}-help ${id}-count${error ? ` ${id}-error` : ""}`,
    "aria-invalid": !!error || undefined,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      setFeedback(undefined)
      request.clearError()
      setPersonaDraft(event.target.value)
    } }),
  h("div", { className: "bureau-settings-persona-details" },
    h("span", { id: `${id}-count`, className: "bureau-settings-persona-count" },
      t("personaCount", { count, limit: coordinatorPersonaLimit })),
    h("p", { id: `${id}-error`, className: "bureau-settings-field-error", role: "status" },
      error ? t(error, { limit: coordinatorPersonaLimit }) : undefined)),
  h("div", { className: "bureau-settings-actions" },
    button(t("personaReset"), { "aria-disabled": request.busy || !canReset || undefined,
      onClick: () => { if (!request.busy && canReset) update({ action: "persona.reset" }) } }),
    button(t("personaSave"), { type: "submit", variant: "primary", "aria-disabled": request.busy || !changed || overLimit || undefined })),
  request.error && request.errorCode !== "invalid_persona" && h("p", { className: "bureau-settings-error", role: "alert" }, request.error),
  h(InlineStatus, { message: feedback ? t(feedback) : undefined }))
}
