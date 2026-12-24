import type { ProgressCard, RoomMessage } from "./rooms.js"

type WakeRoom = {
  archived: boolean
  participants: readonly { id: string; disabled: boolean }[]
}
type WakeMessage = Pick<RoomMessage, "senderKind" | "senderEmployeeId"> & {
  kind: "text" | "report"
  mentions: readonly string[]
}
export type RoomWakeTarget = { target: string; reason: "mention" | "report" | "user" }

/** Plan wakes for a draft or a validated post. Order follows first mention, then implicit targets.
 * Disabled mentions are informational even when the room is archived. Validation is the caller's responsibility.
 */
export function planRoomWakes(room: WakeRoom, message: WakeMessage): { targets: RoomWakeTarget[]; disabled: string[] } {
  const reasons = new Map<string, RoomWakeTarget["reason"]>(message.mentions.map(id => [id, "mention"]))
  if (message.kind === "report") reasons.set("coordinator", "report")
  if (message.senderKind === "user" && !message.mentions.length) reasons.set("coordinator", "user")
  reasons.delete(message.senderKind === "coordinator" ? "coordinator" : message.senderEmployeeId ?? "")
  const participantStatus = new Map(room.participants.map(({ id, disabled }) => [id, disabled]))
  const targets: RoomWakeTarget[] = []
  const disabled: string[] = []
  for (const [target, reason] of reasons) {
    const status = participantStatus.get(target)
    if (target !== "coordinator" && status === true) disabled.push(target)
    else if (!room.archived && (target === "coordinator" || status === false)) targets.push({ target, reason })
  }
  return { targets, disabled }
}

type ProgressStep = ProgressCard["steps"][number]

export function summarizeProgress(steps: readonly ProgressStep[]) {
  const counts: Record<ProgressStep["status"], number> = { pending: 0, running: 0, done: 0, blocked: 0, failed: 0 }
  for (const step of steps) counts[step.status]++
  const current = steps.find(step => step.status === "blocked" || step.status === "failed")
    ?? steps.find(step => step.status === "running")
    ?? steps.find(step => step.status === "pending")
    ?? steps.at(-1)
    ?? null
  return { current, counts, total: steps.length }
}
