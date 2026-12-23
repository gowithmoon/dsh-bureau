import { expect, it } from "vitest"
import { createVersionedStore } from "../src/host/storage.js"

it("persists validated updates, serializes writers and refuses a newer version", async () => {
  let raw: unknown
  const state = { get: () => raw, async set(value: unknown) { raw = value } }
  const options = { version: 1, initial: () => 0, decode(value: unknown) {
    if (typeof value !== "number" || value < 0) throw new Error("invalid")
    return value
  } }
  const store = createVersionedStore(state, options)
  await Promise.all([store.update(n => n + 1), store.update(n => n + 1)])
  await expect(store.update(() => -1)).rejects.toThrow("invalid")
  await expect(createVersionedStore(state, options).read()).resolves.toBe(2)
  await expect(createVersionedStore(state, { ...options, version: 0 }).update(() => 0))
    .rejects.toMatchObject({ code: "storage_incompatible" })
  await expect(store.read()).resolves.toBe(2)
})
