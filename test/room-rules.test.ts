import { describe, expect, it } from "vitest"
import { planRoomWakes, summarizeProgress } from "../src/shared/room-rules.js"

const participants = [
  { id: "writer", disabled: false },
  { id: "reviewer", disabled: false },
  { id: "editor", disabled: false },
  { id: "paused", disabled: true },
]
const active = { archived: false, participants }

describe("room wake targets", () => {
  it("appends the coordinator to the mentions in a report", () => {
    expect(planRoomWakes(active, {
      senderKind: "employee", senderEmployeeId: "writer", kind: "report", mentions: ["editor", "reviewer"],
    })).toEqual({
      targets: [
        { target: "editor", reason: "mention" },
        { target: "reviewer", reason: "mention" },
        { target: "coordinator", reason: "report" },
      ],
      disabled: [],
    })
  })

  it("wakes the coordinator for an unmentioned user message", () => {
    expect(planRoomWakes(active, { senderKind: "user", kind: "text", mentions: [] })).toEqual({
      targets: [{ target: "coordinator", reason: "user" }], disabled: [],
    })
    expect(planRoomWakes(active, { senderKind: "employee", senderEmployeeId: "writer", kind: "text", mentions: [] }))
      .toEqual({ targets: [], disabled: [] })
  })

  it("keeps an explicitly mentioned coordinator in place when upgrading the reason to report", () => {
    expect(planRoomWakes(active, {
      senderKind: "employee", senderEmployeeId: "writer", kind: "text", mentions: ["coordinator", "editor", "coordinator"],
    }).targets).toEqual([{ target: "coordinator", reason: "mention" }, { target: "editor", reason: "mention" }])
    expect(planRoomWakes(active, {
      senderKind: "employee", senderEmployeeId: "writer", kind: "report", mentions: ["coordinator", "editor", "coordinator"],
    }).targets).toEqual([{ target: "coordinator", reason: "report" }, { target: "editor", reason: "mention" }])
  })

  it("never wakes the sending employee or coordinator", () => {
    expect(planRoomWakes(active, {
      senderKind: "employee", senderEmployeeId: "writer", kind: "text", mentions: ["writer", "editor"],
    }).targets).toEqual([{ target: "editor", reason: "mention" }])
    expect(planRoomWakes(active, {
      senderKind: "coordinator", kind: "text", mentions: ["coordinator", "editor"],
    }).targets).toEqual([{ target: "editor", reason: "mention" }])
  })

  it("reports disabled mentions separately and never wakes nonparticipants", () => {
    expect(planRoomWakes(active, {
      senderKind: "user", kind: "text", mentions: ["paused", "outsider", "reviewer", "paused"],
    })).toEqual({ targets: [{ target: "reviewer", reason: "mention" }], disabled: ["paused"] })
    expect(planRoomWakes(active, { senderKind: "user", kind: "text", mentions: ["paused"] })).toEqual({
      targets: [], disabled: ["paused"],
    })
  })

  it("does not plan any wakes for an archived room", () => {
    const archived = { ...active, archived: true }
    expect(planRoomWakes(archived, { senderKind: "user", kind: "text", mentions: [] }).targets).toEqual([])
    expect(planRoomWakes(archived, {
      senderKind: "employee", senderEmployeeId: "writer", kind: "report", mentions: ["editor", "paused"],
    })).toEqual({ targets: [], disabled: ["paused"] })
  })
})

describe("room progress summary", () => {
  it("has no current step and zero counts when there are no steps", () => {
    expect(summarizeProgress([])).toEqual({
      current: null, counts: { pending: 0, running: 0, done: 0, blocked: 0, failed: 0 }, total: 0,
    })
  })

  it.each([
    ["blocked", "failed"],
    ["failed", "blocked"],
  ] as const)("uses the first attention step (%s before %s) and counts all statuses", (first, second) => {
    expect(summarizeProgress([
      { title: "Plan", status: "done" },
      { title: "Build", status: "running" },
      { title: "Review", status: first, detail: "Needs attention" },
      { title: "Verify", status: second },
      { title: "Ship", status: "pending" },
    ])).toEqual({
      current: { title: "Review", status: first, detail: "Needs attention" },
      counts: { pending: 1, running: 1, done: 1, blocked: 1, failed: 1 }, total: 5,
    })
  })

  it("selects the first running step ahead of pending steps", () => {
    expect(summarizeProgress([
      { title: "Review", status: "pending" },
      { title: "Build", status: "running" },
      { title: "Check", status: "running" },
    ])).toEqual({
      current: { title: "Build", status: "running" },
      counts: { pending: 1, running: 2, done: 0, blocked: 0, failed: 0 }, total: 3,
    })
  })

  it("selects the first pending step when nothing needs attention or is running", () => {
    expect(summarizeProgress([
      { title: "Plan", status: "done" },
      { title: "Build", status: "pending" },
      { title: "Ship", status: "pending" },
    ]).current).toEqual({ title: "Build", status: "pending" })
  })

  it("falls back to the last step when all are done", () => {
    expect(summarizeProgress([
      { title: "Build", status: "done" },
      { title: "Ship", status: "done" },
    ])).toEqual({
      current: { title: "Ship", status: "done" },
      counts: { pending: 0, running: 0, done: 2, blocked: 0, failed: 0 }, total: 2,
    })
  })
})
