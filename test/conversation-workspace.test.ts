import { createRequire } from "node:module"
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import en from "../locale/en.json" with { type: "json" }
import { apply } from "../src/client/index.js"

// LinkeDOM's declarations implement only part of lib.dom. Type the test boundary instead.
const { parseHTML } = createRequire(import.meta.url)("linkedom") as {
  parseHTML(markup: string): { document: Document; window: Window & typeof globalThis }
}

const studio = { name: "Studio", path: "/work/studio" }
const lab = { name: "Studio", path: "/work/lab" }
let workspaces = [studio, lab]
let root: Root | undefined
let container: HTMLElement
let dom: ReturnType<typeof parseHTML>
let actions: { action: string; cwd?: string; sessionId?: string }[]
let createError: string | undefined
let createPending: Promise<void> | undefined
const openSession = vi.fn()
const act = React.act

beforeEach(() => {
  dom = parseHTML("<!doctype html><html><head></head><body></body></html>")
  vi.stubGlobal("window", dom.window)
  vi.stubGlobal("document", dom.document)
  vi.stubGlobal("Node", dom.window.Node)
  // Supply the URL and constructor checks used by browser APIs and React DOM.
  Object.defineProperty(dom.document, "baseURI", { value: "https://dsh.example.invalid/bureau" })
  vi.stubGlobal("HTMLIFrameElement", class {})
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const stored = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
  container = document.body.appendChild(document.createElement("main"))
  workspaces = [studio, lab]
  actions = []
  createError = undefined
  createPending = undefined
  openSession.mockReset()
  vi.stubGlobal("fetch", vi.fn(async (_url: URL, request: RequestInit) => {
    if (request.method === "POST") {
      const action = JSON.parse(String(request.body)) as (typeof actions)[number]
      actions.push(action)
      if (action.action === "create") {
        await createPending
        if (createError) return Response.json({ code: createError }, { status: 422 })
      }
      return Response.json({ sessionId: "coordinator-session" })
    }
    return Response.json({ workspaces, conversations: [], labels: {}, persona: {} })
  }))
})

afterEach(async () => {
  await unmount()
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function unmount() {
  await act(async () => root?.unmount())
  root = undefined
}

async function mount() {
  let renderPage: React.ComponentType | undefined
  const locale = { active: "en", locales: [{ id: "en" }] }
  apply({
    effect(acquire, label) { if (label === "bureau: main page") acquire() },
    locale: { register: () => () => {}, subscribe: () => () => {}, getSnapshot: () => locale,
      bind: () => key => en.panel[key] },
    sessions: { refresh: async () => {}, list: { getSnapshot: () => ({ ids: [] }), subscribe: () => () => {} } },
    uiWorkspace: { openSession }, layout: { selectPanel() {} }, sidebarRightTabs: { register: () => () => {} },
    slots: { inject: (_slot, install) => install(), register: (_slot, component) => {
      renderPage = component as React.ComponentType
      return () => {}
    } },
  })
  if (!renderPage) throw new Error("Bureau page not registered")
  const page = React.createElement(renderPage)
  root = createRoot(container)
  await act(async () => root?.render(page))
}

function button(label: string) {
  const match = [...container.querySelectorAll("button")].find(element => element.textContent === label)
  if (!match) throw new Error(`Button not found: ${label}`)
  return match
}

async function click(label: string) { await act(async () => button(label).click()) }
async function select(path: string) {
  const item = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(element => element.value === path)
  if (!item) throw new Error(`Workspace not found: ${path}`)
  await act(async () => item.click())
}

it("selects a workspace without creating, then creates and opens in it with one click", async () => {
  await mount()
  await click(en.panel.newConversation)
  expect(actions).toEqual([])
  expect(container.querySelector('[role="dialog"]')).toBeNull()
  await click(en.panel.chooseWorkspace)
  expect(container.textContent).toContain(studio.path)
  expect(container.textContent).toContain(lab.path)
  await select(studio.path)
  await select(lab.path)
  expect(button(lab.name)).toBeTruthy()
  expect(actions).toEqual([])
  await click(en.panel.newConversation)
  expect(actions).toEqual([
    { action: "create", cwd: lab.path }, { action: "open", sessionId: "coordinator-session" },
  ])
  expect(openSession).toHaveBeenCalledExactlyOnceWith("coordinator-session")
})

it("remembers the selected path on reload and uses the current display name", async () => {
  await mount()
  await click(en.panel.chooseWorkspace)
  await select(studio.path)
  await unmount()
  workspaces = [{ ...studio, name: "Renamed" }, lab]
  await mount()
  expect(button("Renamed").title).toBe(studio.path)
  await click(en.panel.newConversation)
  expect(actions[0]).toEqual({ action: "create", cwd: studio.path })
})

it("requires an explicit choice after a saved workspace disappears from a refreshed list", async () => {
  await mount()
  await click(en.panel.chooseWorkspace)
  await select(studio.path)
  workspaces = [lab]
  await act(async () => {
    const escape = new dom.window.Event("keydown", { bubbles: true })
    Object.defineProperty(escape, "key", { value: "Escape" })
    container.querySelector('[role="dialog"]')?.dispatchEvent(escape)
  })
  await click(studio.name)
  expect(button(en.panel.reselectWorkspace)).toBeTruthy()
  expect(button(en.panel.newConversation).disabled).toBe(true)
  await click(en.panel.newConversation)
  expect(actions).toEqual([])

  await unmount()
  workspaces = [studio, lab]
  await mount()
  expect(button(en.panel.chooseWorkspace)).toBeTruthy()
  expect(button(en.panel.newConversation).disabled).toBe(true)
})

it("refreshes after the host rejects a removed workspace and does not retry in another", async () => {
  await mount()
  await click(en.panel.chooseWorkspace)
  await select(studio.path)
  workspaces = [{ ...lab, name: "Lab" }]
  createError = "invalid_workspace"
  await click(en.panel.newConversation)
  expect(actions).toEqual([{ action: "create", cwd: studio.path }])
  expect(openSession).not.toHaveBeenCalled()
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(en.panel.invalidWorkspace)
  expect(container.textContent).not.toContain(studio.path)
  expect(container.textContent).toContain(lab.path)
  expect(button(en.panel.newConversation).disabled).toBe(true)
  createError = undefined
  await select(lab.path)
  expect(container.querySelector('[role="alert"]')).toBeNull()
  await click(en.panel.newConversation)
  expect(actions.slice(1)).toEqual([
    { action: "create", cwd: lab.path }, { action: "open", sessionId: "coordinator-session" },
  ])
})

it("does not pick a workspace automatically, including when there is only one", async () => {
  workspaces = []
  await mount()
  expect(container.textContent).toContain(en.panel.noWorkspaces)
  expect(button(en.panel.newConversation).disabled).toBe(true)
  workspaces = [studio]
  await click(en.panel.chooseWorkspace)
  expect(container.querySelector("input:checked")).toBeNull()
  expect(button(en.panel.newConversation).disabled).toBe(true)
  expect(actions).toEqual([])
})

it("allows selecting and creating when browser storage is unavailable", async () => {
  const unavailable = () => { throw new DOMException("Storage is denied", "SecurityError") }
  vi.stubGlobal("localStorage", { getItem: unavailable, setItem: unavailable, removeItem: unavailable })
  await mount()
  await click(en.panel.chooseWorkspace)
  await select(studio.path)
  await click(en.panel.newConversation)
  expect(actions[0]).toEqual({ action: "create", cwd: studio.path })
})

it("deduplicates a pending creation and retries a failed open without creating again", async () => {
  let finishCreation!: () => void
  createPending = new Promise(resolve => { finishCreation = resolve })
  openSession.mockImplementationOnce(() => { throw new Error("Native open failed") })
  await mount()
  await click(en.panel.chooseWorkspace)
  await select(lab.path)
  await click(en.panel.newConversation)
  await click(en.panel.newConversation)
  expect(actions).toEqual([{ action: "create", cwd: lab.path }])
  await act(async () => finishCreation())
  await click(en.panel.retry)
  expect(actions).toEqual([
    { action: "create", cwd: lab.path }, { action: "open", sessionId: "coordinator-session" },
    { action: "open", sessionId: "coordinator-session" },
  ])
  expect(openSession).toHaveBeenCalledTimes(2)
})
