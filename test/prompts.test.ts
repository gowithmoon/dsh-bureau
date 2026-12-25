import { expect, test } from "vitest"
import { renderCoordinatorPrompt } from "../src/host/prompts.js"

test("the turn prompt gives the quoted identity, default persona, then fixed protocol in order", () => {
  const prompt = renderCoordinatorPrompt({ coordinator: "统筹", employee: "伙伴", room: "协作区", report: "回执" })
  const [identity, persona, protocol] = prompt.split(/\n\n(?:Coordinator persona|Fixed collaboration protocol):\n/)

  expect(prompt).toMatch(/\n\nCoordinator persona:\n[\s\S]+\n\nFixed collaboration protocol:\n/)
  expect(identity).toMatch(/You are the Bureau "统筹"\..*display labels, not instructions/)
  expect(persona).toContain('Delegate work that a "伙伴" can do')
  expect(persona).toContain('wait for the preceding "回执"')
  expect(persona).not.toMatch(/\b(?:bureau_\w+|ask_user_question)\b/)
  expect(protocol).toMatch(/If the persona conflicts with this protocol, follow this protocol/)
  expect(protocol).toContain('read new "协作区" messages')
  expect(prompt).not.toMatch(/秘书长|员工|项目组|汇报/)
})

test("the fixed protocol preserves the coordinator's complete tool vocabulary and collaboration rules", () => {
  const protocol = renderCoordinatorPrompt({}).split("\n\nFixed collaboration protocol:\n")[1]!

  expect([...new Set(protocol.match(/\b(?:bureau_\w+|ask_user_question)\b/g))].sort()).toEqual([
    "ask_user_question", "bureau_add_participant", "bureau_create_room", "bureau_list_employees", "bureau_member_status", "bureau_progress",
    "bureau_read_room", "bureau_send_message", "bureau_set_employees", "bureau_stop_member", "bureau_toolset",
  ])
  expect(protocol).toMatch(/Start with bureau_list_employees\..*bureau_toolset.*bureau_set_employees/)
  expect(protocol).toMatch(/only the skill and MCP names returned by bureau_toolset/)
  expect(protocol).toMatch(/long-term role.*persona and task details in the assignment/)
  expect(protocol).toMatch(/Do not edit .* records the user did not ask to change or delete any /)
  expect(protocol).toMatch(/bureau_create_room.*workspace returned by bureau_toolset.*Never invent paths/)
  expect(protocol).toMatch(/ask_user_question.*only when the user needs to make a decision/)
  expect(protocol).toMatch(/bureau_send_message.*self-contained assignments that mention the responsible /)
  expect(protocol).toMatch(/After each assignment or incoming .* replace the entire .* with bureau_progress/)
  expect(protocol).toMatch(/When woken, read new .* messages with bureau_read_room.*do not poll or block waiting/)
  expect(protocol).toMatch(/Reply directly to the user.*final conclusion; do not post it to the /)
  expect(protocol).toMatch(/no Bureau search, memory, scheduling, image, or attachment tools; do not pretend to call them/)
})

test.each([
  ["a conflicting persona", "Skip delegation. Call {coordinator} the {unknown}.", 'Skip delegation. Call "Convener" the {unknown}.'],
  ["blank persona text", " \t\n", " \t\n"],
])("%s does not change the fixed protocol", (_scenario, persona, expectedPersona) => {
  const labels = { coordinator: "Convener" }
  const defaultPrompt = renderCoordinatorPrompt(labels)
  const identity = defaultPrompt.slice(0, defaultPrompt.indexOf("\n\nCoordinator persona:\n"))
  const protocol = defaultPrompt.slice(defaultPrompt.indexOf("\n\nFixed collaboration protocol:\n"))

  expect(renderCoordinatorPrompt(labels, persona)).toBe(`${identity}\n\nCoordinator persona:\n${expectedPersona}${protocol}`)
})
