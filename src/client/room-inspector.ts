import * as React from "react"
import type { Labels } from "../shared/coordinator.js"
import type { MemberState } from "../shared/member-status.js"
import { summarizeProgress } from "../shared/room-rules.js"
import type { ProgressCard, ProgressStatus, RoomMemberSummary, WebRoomDetails } from "../shared/rooms.js"
import type { Translate } from "./coordinator.js"
import { RoomAvatar } from "./room-avatar.js"
import { useRoomEscapeLayer } from "./room-escape-context.js"
import { PageLoadFailure } from "./page-status.js"
import { button, EmptyState, InlineConfirmation } from "./workbench-controls.js"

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

const memberMarks: Record<MemberState, string> = {
  not_started: "M8 2a6 6 0 1 0 0 12 6 6 0 1 0 0-12Z",
  idle: "M8 2a6 6 0 1 0 0 12 6 6 0 1 0 0-12ZM6 6v4m4-4v4",
  queued: "M3 4h10M3 8h10M3 12h7",
  working: marks.running,
  awaiting_approval: "M8 2 15 14H1L8 2Zm0 5v2m0 2.5v.1",
}

export function MemberStatusIcon({ state }: { state: MemberState }) {
  return h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor",
    className: "bureau-room-step-icon", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true },
  h("path", { d: memberMarks[state] }))
}

function WorkingTime({ startedAt, language, t }: { startedAt: number; language: string; t: Translate }) {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  const total = Math.max(0, Math.floor((now - startedAt) / 1000))
  const digits = new Intl.NumberFormat(language, { minimumIntegerDigits: 2, useGrouping: false })
  const counters = [Math.floor(total / 60) % 60, total % 60]
  if (total >= 3600) counters.unshift(Math.floor(total / 3600))
  const elapsed = counters.map(value => digits.format(value)).join(":")
  return h("span", { className: "bureau-room-person-elapsed" }, t("roomStatusWorkingTime", { elapsed }))
}

function ParticipantStatus({ member, name, labels, language, t, busy, open }: {
  member: RoomMemberSummary; name: string; labels: Labels; language: string; t: Translate; busy: boolean; open(id: string): void
}) {
  const { state, sessionId, queuedWakes, startedAt, pendingApprovalToolName } = member
  const status = t(`roomStatus_${state}`)
  const content = [h(MemberStatusIcon, { state, key: "icon" }), h("span", { key: "text" }, status,
    state === "working" && startedAt !== undefined && h(WorkingTime, { startedAt, language, t }),
    state === "awaiting_approval" && pendingApprovalToolName && ` · ${pendingApprovalToolName}`)]
  const className = "bureau-room-person-status"
  const actionTitle = t("roomStatusOpenTask", { name, room: labels.room })
  const label = state === "awaiting_approval" && sessionId
    ? h("button", { type: "button", className, "aria-disabled": busy || undefined, title: actionTitle,
      "aria-label": `${status}${pendingApprovalToolName ? ` · ${pendingApprovalToolName}` : ""} — ${actionTitle}`,
      onClick: () => { if (!busy) open(sessionId) } }, content)
    : h("span", { className }, content)
  return h("div", { className: "bureau-room-person-activity" }, label,
    queuedWakes > 0 && h("span", { className: "bureau-room-person-queue" }, t("roomStatusQueueCount", { count: queuedWakes.toLocaleString(language) })))
}

function InspectorProgress({ label, progress, t, date, language }: {
  label: string; progress: ProgressCard | null; t: Translate; date: Intl.DateTimeFormat; language: string
}) {
  const { counts, total } = summarizeProgress(progress?.steps ?? [])
  const doneCount = counts.done.toLocaleString(language)
  const totalCount = total.toLocaleString(language)
  return h("details", { className: "bureau-room-inspector-panel bureau-room-progress", open: true },
    h("summary", null, h("span", null, label),
      total > 0 && h("span", { className: "bureau-room-progress-count", "aria-label": t("roomProgressCount", { done: doneCount, total: totalCount }) },
        `${doneCount}/${totalCount}`)),
    total ? h("ol", { className: "bureau-room-progress-steps" }, progress?.steps.map((step, index) => {
      const prominent = step.status === "running" || step.status === "blocked" || step.status === "failed"
      return h("li", { key: index }, h(StepIcon, { status: step.status, label: prominent ? undefined : t(`progress_${step.status}`) }),
        h("div", null, h("span", null, step.title), prominent && h("span", { className: `bureau-room-progress-state bureau-room-step-${step.status}` },
          t(`progress_${step.status}`)), step.detail && h("p", null, step.detail)))
    })) : h(EmptyState, { className: "bureau-room-list-note", message: t("progressEmpty", { progress: label }) }),
    progress && h("p", { className: "bureau-room-progress-updated" }, t("roomProgressUpdated", { time: date.format(progress.updatedAt) })))
}

export function RoomInspector({ id, detail, labels, t, language, shown, dismiss, busy, archivePending, mutationFailed, archive, restore, openTask,
  openingTask, taskOpenFailure }: {
  id: string; detail: WebRoomDetails; labels: Labels; t: Translate; language: string
  shown: boolean; dismiss(): void; busy: boolean; archivePending: boolean; mutationFailed: boolean; archive(): void; restore(): void; openTask(id: string): void
  openingTask: boolean; taskOpenFailure?: () => void
}) {
  const { room, participants } = detail
  const statusById = new Map(detail.memberStatus.map(member => [member.employeeId, member]))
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
  useRoomEscapeLayer("archive", () => {
    if (!confirming || room.archived || !confirmation.current?.getClientRects().length) return false
    if (!archivePending) setConfirmation(false)
    return true
  })
  function close() {
    confirm(false)
    dismiss()
  }
  return h("aside", { id, className: "bureau-room-inspector", "aria-label": t("roomDetails"), "data-bureau-room-inspector": shown },
  h("header", { className: "bureau-room-inspector-header" }, h("h2", null, t("roomDetails")),
    button(h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true },
      h("path", { d: marks.failed })), { ref: closeButton, "aria-label": t("roomCloseDetails"), onClick: close })),
  h(InspectorProgress, { label: labels.progress, progress: detail.progress, t, date, language }),
  h("section", { className: "bureau-room-inspector-panel" }, h("h3", null, t("roomParticipants"),
     h("span", { className: "bureau-room-progress-count" }, participants.length.toLocaleString(language))),
     h("ul", { className: "bureau-room-people" },
       h("li", null, h(RoomAvatar, { name: labels.coordinator, kind: "coordinator" }), h("strong", null, labels.coordinator)),
        participants.map(person => {
          const member = statusById.get(person.id)
          return h("li", { key: person.id }, h(RoomAvatar, { name: person.name, color: person.color }),
            h("div", { className: "bureau-room-person-info" },
              h("div", null, h("strong", null, person.name), person.title && h("span", { className: "bureau-room-person-title" }, person.title)),
              member && h(ParticipantStatus, { member, name: person.name, labels, language, t, busy, open: openTask })))
        })),
       participants.length === 0 && h(EmptyState, { className: "bureau-room-list-note", message: t("roomParticipantsEmpty", labels) }),
       openingTask && h("p", { className: "bureau-room-progress-updated", role: "status" }, t("roomOwnerOpening")),
       taskOpenFailure && h(PageLoadFailure, { message: t("roomStatusOpenFailed"), retryLabel: t("retry"), retry: taskOpenFailure, busy })),
  h("section", { className: "bureau-room-inspector-panel" }, h("h3", null, t("roomInformation")),
    h("dl", { className: "bureau-room-facts" }, h("dt", null, t("roomWorkspace")), h("dd", { className: "bureau-room-workspace" }, room.workspacePath),
      h("dt", null, t("roomCreatedAt")), h("dd", null, h("time", { dateTime: new Date(room.createdAt).toISOString() }, date.format(room.createdAt))))),
  h("footer", { className: "bureau-room-inspector-panel bureau-room-inspector-end" },
    room.archived ? button(t("roomRestore"), { disabled: busy, onClick: restore })
      : confirming ? h(InlineConfirmation, { groupRef: confirmation, closeRef: cancelButton,
        message: t("roomArchiveExplanation", labels), closeLabel: t("roomCancel"), confirmLabel: t("roomArchiveConfirm"),
        closeDisabled: archivePending, confirmDisabled: busy, onClose: () => setConfirmation(false), onConfirm: archive })
        : button(t("roomArchive"), { ref: archiveButton, variant: "danger", ghost: true, "aria-disabled": busy || undefined,
          onClick: () => { if (!busy) setConfirmation(true) } }),
    mutationFailed && h("p", { className: "bureau-room-list-note", role: "alert" }, t("failed"))))
}
