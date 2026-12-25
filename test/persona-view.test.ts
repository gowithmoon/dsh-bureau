import { expect, test } from "vitest"
import { personaField } from "../src/client/persona-view.js"

test("the persona counter counts Unicode code points and flags only drafts above 4000", () => {
  const text = "字".repeat(3999) + "🌙"
  expect(personaField(text)).toEqual({ count: 4000, overLimit: false, error: undefined })
  expect(personaField(`${text}\n`)).toEqual({ count: 4001, overLimit: true, error: "personaTooLong" })
})

test("a rejected draft shows field feedback, while a server failure is not a validation error", () => {
  expect(personaField("a\u0000", "invalid_persona")).toEqual({ count: 2, overLimit: false, error: "personaInvalid" })
  expect(personaField("My draft", "operation_failed")).toEqual({ count: 8, overLimit: false, error: undefined })
})
