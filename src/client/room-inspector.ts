import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import { summarizeProgress } from "../shared/room-rules.js"
import type { ProgressCard, ProgressStatus, RoomDetails } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { SessionRoleIcon } from "./session-roles.js"

const h = React.createElement
const marks: Record<ProgressStatus, string> = {
  pending: "M8 2a6 6 0 1 0 0 12 6 6 0 1 0 0-12Z",
  running: "M8 2a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm0 3v3l2 1",
  done: "m3 8 3 3 7-7",
  blocked: "M8 2a6 6 0 1 0 0 12 6 6 0 1 0 0-12ZM5.5 8h5",
  failed: "m4 4 8 8m0-8-8 8",
}

export function StepIcon({ status, label }: { status: ProgressStatus; label?: string }) {
  return h("svg", { className: `bureau-room-step-icon bureau-room-step-${status}`, width: 14, height: 14,
    viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round",
    role: label ? "img" : undefined, "aria-label": label, "aria-hidden": label ? undefined : true }, h("path", { d: marks[status] }))
}

function InspectorProgress({ label, progress, t, date, language }: {
  label: string; progress: ProgressCard | null; t: Translate; date: Intl.DateTimeFormat; language: string
}) {
  const { counts, total } = summarizeProgress(progress?.steps ?? [])
  const doneCount = counts.done.toLocaleString(language)
  const totalCount = total.toLocaleString(language)
  return h("details", { className: "bureau-room-inspector-panel bureau-room-progress", open: true },
    h("summary", null, h("span", null, label),
      h("span", { className: "bureau-room-progress-count", "aria-label": t("roomProgressCount", { done: doneCount, total: totalCount }) },
        `${doneCount}/${totalCount}`)),
    total ? h("ol", { className: "bureau-room-progress-steps" }, progress?.steps.map((step, index) => {
      const prominent = step.status === "running" || step.status === "blocked" || step.status === "failed"
      return h("li", { key: index }, h(StepIcon, { status: step.status, label: prominent ? undefined : t(`progress_${step.status}`) }),
        h("div", null, h("span", null, step.title), prominent && h("span", { className: `bureau-room-progress-state bureau-room-step-${step.status}` },
          t(`progress_${step.status}`)), step.detail && h("p", null, step.detail)))
    })) : h("p", { className: "bureau-room-list-note" }, t("progressEmpty", { progress: label })),
    progress && h("p", { className: "bureau-room-progress-updated" }, t("roomProgressUpdated", { time: date.format(progress.updatedAt) })))
}

export function RoomInspector({ id, detail, labels, t, language, shown, dismiss, busy, archivePending, mutationFailed, archive, restore }: {
  id: string; detail: RoomDetails; labels: Labels; t: Translate; language: string
  shown: boolean; dismiss(): void; busy: boolean; archivePending: boolean; mutationFailed: boolean; archive(): void; restore(): void
}) {
  const { room, participants } = detail
  const [confirming, confirm] = React.useState(false)
  const archiveButton = React.useRef<HTMLButtonElement>(null)
  const cancelButton = React.useRef<HTMLButtonElement>(null)
  const closeButton = React.useRef<HTMLButtonElement>(null)
  const confirmation = React.useRef<HTMLDivElement>(null)
  const restoreArchiveFocus = React.useRef(false)
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
  React.useLayoutEffect(() => {
    if (!restoreArchiveFocus.current) return
    restoreArchiveFocus.current = false
    const target = confirming ? cancelButton : archiveButton
    target.current?.focus()
  }, [confirming])
  React.useLayoutEffect(() => { if (shown) closeButton.current?.focus() }, [shown])
  const setConfirmation = React.useCallback((value: boolean) => {
    restoreArchiveFocus.current = true
    confirm(value)
  }, [])
  React.useEffect(() => {
    if (!confirming || room.archived) return
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !confirmation.current?.getClientRects().length) return
      // This stays the topmost layer even if the user tabs or clicks out of it.
      event.preventDefault()
      event.stopPropagation()
      if (!archivePending) setConfirmation(false)
    }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  }, [confirming, room.archived, archivePending, setConfirmation])
  function close() {
    confirm(false)
    dismiss()
  }
  return h("aside", { id, className: "bureau-room-inspector", "aria-label": t("roomDetails"), "data-bureau-room-inspector": shown },
  h("header", { className: "bureau-room-inspector-header" }, h("h2", null, t("roomDetails")),
    h("button", { type: "button", ref: closeButton, className: "bureau-button", "aria-label": t("roomCloseDetails"), onClick: close },
      h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true },
        h("path", { d: marks.failed })))),
  h(InspectorProgress, { label: labels.progress, progress: detail.progress, t, date, language }),
  h("section", { className: "bureau-room-inspector-panel" }, h("h3", null, t("roomParticipants"),
    h("span", { className: "bureau-room-progress-count" }, (participants.length + 1).toLocaleString(language))),
    h("ul", { className: "bureau-room-people" },
      h("li", null, h("span", { className: "bureau-room-avatar bureau-room-avatar-coordinator" },
        h(SessionRoleIcon, { kind: "coordinator", label: labels.coordinator, decorative: true })), h("strong", null, labels.coordinator)),
      participants.map(person => h("li", { key: person.id }, h("span", { className: "bureau-room-avatar", "aria-hidden": true,
        style: person.color ? { "--bureau-room-member-color": person.color } as React.CSSProperties : undefined }, Array.from(person.name)[0]),
      h("span", null, h("strong", null, person.name), person.title && h("span", { className: "bureau-room-person-title" }, person.title)))))),
  h("section", { className: "bureau-room-inspector-panel" }, h("h3", null, t("roomInformation")),
    h("dl", { className: "bureau-room-facts" }, h("dt", null, t("roomWorkspace")), h("dd", { className: "bureau-room-workspace" }, room.workspacePath),
      h("dt", null, t("roomCreatedAt")), h("dd", null, h("time", { dateTime: new Date(room.createdAt).toISOString() }, date.format(room.createdAt))))),
  h("footer", { className: "bureau-room-inspector-panel bureau-room-inspector-end" },
    room.archived ? h("button", { type: "button", className: "bureau-button", disabled: busy, onClick: restore }, t("roomRestore"))
      : confirming ? h("div", { ref: confirmation, className: "bureau-room-archive-confirm", role: "group", "aria-label": t("roomArchiveConfirm") },
        h("p", null, t("roomArchiveExplanation", labels)),
        h("div", null,
          h("button", { ref: cancelButton, className: "bureau-button", type: "button", "aria-disabled": archivePending || undefined,
            onClick: () => { if (!archivePending) setConfirmation(false) } }, t("roomCancel")),
          h("button", { className: "bureau-button bureau-room-danger", type: "button", "aria-disabled": busy || undefined,
            onClick: () => { if (!busy) archive() } }, t("roomArchiveConfirm"))))
        : h("button", { ref: archiveButton, type: "button", className: "bureau-button bureau-room-archive", "aria-disabled": busy || undefined,
          onClick: () => { if (!busy) setConfirmation(true) } }, t("roomArchive")),
    mutationFailed && h("p", { className: "bureau-room-list-note", role: "alert" }, t("failed"))))
}
