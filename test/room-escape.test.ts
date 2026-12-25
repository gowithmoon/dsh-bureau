import { expect, it, vi } from "vitest"
import { createRoomEscape } from "../src/client/room-escape.js"

it("dismisses only the top room surface and leaves the next Escape for the next layer", () => {
  const escape = createRoomEscape()
  const restore = vi.fn()
  const inspector = escape.register("inspector", () => { restore("details trigger"); inspector(); return true })
  const popup = escape.register("mention", () => { restore("composer"); popup(); return true })
  const confirmation = escape.register("confirmation", () => { restore("archive trigger"); confirmation(); return true })

  expect(escape.dismiss()).toBe(true)
  expect(restore.mock.calls).toEqual([["composer"]])
  expect(escape.dismiss()).toBe(true)
  expect(restore.mock.calls).toEqual([["composer"], ["archive trigger"]])
  expect(escape.dismiss()).toBe(true)
  expect(restore.mock.calls).toEqual([["composer"], ["archive trigger"], ["details trigger"]])
  expect(escape.dismiss()).toBe(false)
})
