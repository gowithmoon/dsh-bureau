import { expect, test, vi } from "vitest"
import { memoryBureauStorage } from "../src/host/bureau-storage.js"
import { coordinatorLabels, coordinatorPersona, createCoordinator } from "../src/host/coordinator.js"

function fixture(paths = ["/repo"]) {
  const storage = memoryBureauStorage()
  let writeError: Error | undefined
  let bindings = [] as import("../src/shared/coordinator.js").CoordinatorBinding[]
  const state = { read: async () => bindings, update: async (fn: (current: typeof bindings) => typeof bindings) => bindings = fn(bindings) }
  const catalog = vi.fn(async (): Promise<{ sessionId: string; title?: string }[]> => [{ sessionId: "sid" }, { sessionId: "native" }])
  const create = vi.fn(async () => ({ sessionId: "sid", preset: "standard" }))
  const resume = vi.fn(async () => {})
  const connect = () => createCoordinator({
    personaSettings: coordinatorPersona(async () => storage),
    labels: coordinatorLabels(async () => ({ ...storage, state(key) {
      const state = storage.state(key)
      return { ...state, async set(value) {
        if (writeError) throw writeError
        await state.set(value)
      } }
    } })),
    bindings: state, workspaces: async () => paths.map(path => ({ path, name: "Repo" })),
    sessions: { create, catalog, resume }, roomCounts: async () => new Map([["sid", 2]]),
  })
  return { facade: connect(), connect, create, resume, catalog, failWrites(error: Error) { writeError = error } }
}

test("only a registered workspace can start a coordinator conversation", async () => {
  const { facade, create } = fixture()
  await expect(facade.create("/other")).rejects.toMatchObject({ code: "invalid_workspace" })
  await expect(fixture([]).facade.create("/repo")).rejects.toMatchObject({ code: "no_workspaces" })
  expect(create).not.toHaveBeenCalled()
  await expect(facade.create("/repo")).resolves.toEqual({ sessionId: "sid" })
  expect(create).toHaveBeenCalledWith("/repo")
})

test("Bureau reopens only recorded coordinator sessions with their original preset", async () => {
  const { facade, connect, resume, catalog } = fixture()
  await facade.create("/repo")
  catalog.mockResolvedValue([{ sessionId: "sid", title: "Native title" }, { sessionId: "native" }])
  const reopened = connect()
  expect(await reopened.list()).toMatchObject([{ title: "Native title", workspace: { path: "/repo" }, roomCount: 2 }])
  await reopened.open("sid")
  expect(resume).toHaveBeenCalledWith(expect.objectContaining({ kind: "coordinator", preset: "standard" }))
  await expect(reopened.open("native")).rejects.toMatchObject({ code: "session_not_found" })
  catalog.mockResolvedValue([])
  await expect(reopened.list()).resolves.toEqual([])
})

test("a label edit and reset affect the next persona read of the same conversation", async () => {
  const { facade, connect } = fixture()
  await facade.create("/repo")
  const nextTurn = () => facade.persona()
  await expect(nextTurn()).resolves.toContain("秘书长")
  await facade.setLabels({ coordinator: "统筹" })
  await expect(connect().labels()).resolves.toEqual({ coordinator: "统筹" })
  await expect(nextTurn()).resolves.toContain("统筹")
  await expect(facade.setLabels({ coordinator: "  " })).rejects.toMatchObject({ code: "invalid_labels" })
  await facade.setLabels({})
  await expect(nextTurn()).resolves.toContain("秘书长")
})

test("restoring one label survives reopening storage and affects an existing conversation's next prompt", async () => {
  const { facade, connect } = fixture()
  await facade.create("/repo")
  await facade.setLabels({ coordinator: "统筹", employee: "同事" })
  await expect(facade.persona()).resolves.toContain('"统筹"')

  await expect(facade.resetLabel("coordinator")).resolves.toEqual({ employee: "同事" })
  await expect(connect().labels()).resolves.toEqual({ employee: "同事" })
  const nextPrompt = await facade.persona()
  expect(nextPrompt).toContain('"秘书长"')
  expect(nextPrompt).toContain('"同事"')
  expect(nextPrompt).not.toContain("统筹")
})

test("a failed single-label restore leaves all saved labels untouched", async () => {
  const { facade, connect, failWrites } = fixture()
  const before = { progress: "里程碑", report: "总结" }
  await facade.setLabels(before)
  const failure = new Error("Storage is read-only")
  failWrites(failure)

  await expect(facade.resetLabel("progress")).rejects.toThrow(failure)
  await expect(connect().labels()).resolves.toEqual(before)
})

test("the coordinator persona starts at the default and saves the raw template across a reopen", async () => {
  const { facade, connect } = fixture()
  const initial = await facade.readPersona()
  expect(initial).toEqual({ text: initial.defaultText, defaultText: initial.defaultText, isDefault: true })
  expect(initial.text).toContain("Delegate work that a {employee} can do")

  const text = "  Give {employee} a brief before delegating.\n\tUse {unknown} as written.  "
  await expect(facade.savePersona(text)).resolves.toEqual({ text, isDefault: false, defaultText: initial.defaultText })
  await expect(connect().readPersona()).resolves.toEqual({ text, isDefault: false, defaultText: initial.defaultText })
})

test("invalid persona saves leave the previous setting intact, while whitespace clears it", async () => {
  const { facade, connect } = fixture()
  const initial = await facade.readPersona()
  const text = "协".repeat(3999) + "🌙"
  await expect(facade.savePersona(text)).resolves.toMatchObject({ text, isDefault: false })
  for (const invalid of [null, "字".repeat(4001), "leading\u0000", "\f", "line\rbreak", "hidden\u0085"]) {
    await expect(facade.savePersona(invalid)).rejects.toMatchObject({ code: "invalid_persona" })
    await expect(facade.readPersona()).resolves.toMatchObject({ text, isDefault: false })
  }
  await expect(facade.savePersona(" \n\t　")).resolves.toEqual(initial)
  await expect(connect().readPersona()).resolves.toEqual(initial)
})

test("restoring the coordinator persona brings back the default prompt and survives reopening storage", async () => {
  const { facade, connect } = fixture()
  await facade.create("/repo")
  await facade.setLabels({ employee: "伙伴" })
  const initial = await facade.readPersona()
  const defaultPrompt = await facade.persona()
  expect(defaultPrompt).toContain('Delegate work that a "伙伴" can do')
  await facade.savePersona("Lead with an action plan.")
  await expect(facade.persona()).resolves.toContain("Lead with an action plan.")

  await expect(facade.resetPersona()).resolves.toEqual(initial)
  await expect(facade.persona()).resolves.toBe(defaultPrompt)
  await expect(connect().readPersona()).resolves.toEqual(initial)
})
