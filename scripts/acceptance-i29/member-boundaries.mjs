import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

const eager = "i51eager", lazy = "i51lazy"
const echo = name => [`mcp__${name}__echo`, {}, "tools/call"]
const loader = [`mcp__${lazy}__load_tools`, { tools: ["echo"] }]
const resources = name => [
  ["list_mcp_resources", { server: name }, "resources/list"],
  ["list_mcp_resource_templates", { server: name }, "resources/templates/list"],
  ["read_mcp_resource", { server: name, uri: `fixture://${name}/sample` }, "resources/read"],
]
const methods = async name => (await readFile(`${process.env.ACCEPTANCE_ROOT}/${name}.jsonl`, "utf8")).trim().split("\n").map(JSON.parse)

export async function verifyBoundaries({ api, ft, call, eventually, idle }) {
  const { path, directPath, directId } = await ft("prepare")
  const { sessionId: owner } = await api("coordinator", { action: "create", cwd: directPath }, 201)
  const { sessionId: ordinary } = await ft("ordinary", { workspaceId: directId })
  const { employees: [{ id: employeeId }] } = await call(owner, "bureau_set_employees", { employees: [{ name: "Fixture member", mcp: [eager, lazy] }] })
  const { sessionId: direct } = await api("direct", { employeeId, workspaceId: directId })
  const { roomId } = await call(owner, "bureau_create_room", { title: "Capability boundaries", workspacePath: path, participantIds: [employeeId] })
  await api("rooms", { action: "send", roomId, content: "Fixture task", mentions: [employeeId] }, 201)
  const { id: task } = await eventually(async () => (await ft("seen"))[0], "Task did not start")
  await idle(task)
  assert.notEqual(task, direct)
  const invoke = (id, [name, args]) => ft("call", { id, name, args })
  async function check(id, server, spec, allowed) {
    const before = await methods(server)
    const result = await invoke(id, spec)
    assert.equal(!!result.isError, !allowed, `${spec[0]}: ${JSON.stringify(result)}`)
    const delta = (await methods(server)).slice(before.length)
    assert.deepEqual(delta, allowed && spec[2] ? [spec[2]] : [], spec[0])
    if (allowed) assert(JSON.stringify(result).includes(server), JSON.stringify(result))
    return result
  }
  const assign = mcp => api("directory", { action: "employee.update", id: employeeId, input: { mcp } })
  const members = [["task", task], ["direct", direct]]
  for (const [mode, id] of members) {
    await check(id, eager, echo(eager), true)
    await check(id, lazy, loader, true)
    await check(id, lazy, echo(lazy), true)
    for (const server of [eager, lazy]) for (const spec of resources(server)) await check(id, server, spec, true)
    console.log(`PASS #51 ${mode}: assigned ordinary tools and three resource APIs reach upstream once; assigned loader succeeds locally`)
  }
  await assign([])
  for (const [mode, id] of members) {
    for (const spec of [echo(eager), ...resources(eager)]) await check(id, eager, spec, false)
    for (const spec of [loader, echo(lazy), ...resources(lazy)]) await check(id, lazy, spec, false)
    console.log(`PASS #51 ${mode}: next calls after revocation deny ordinary, loader, loaded ordinary and three resource APIs; zero upstream delta`)
  }
  const card = ["ask_user_question", { questions: [{ id: "fixture", question: "Fixture question" }] }]
  for (const [mode, id] of members) {
    const denied = await invoke(id, card)
    assert(denied.isError && JSON.stringify(denied).includes("UNKNOWN_TOOL"), JSON.stringify(denied))
    console.log(`PASS #51 ${mode}: valid question-card call denied before opening a card`)
  }
  assert.deepEqual(await ft("cards"), [])
  for (const [mode, id] of [["ordinary", ordinary], ["coordinator", owner]]) {
    const allowed = await invoke(id, card)
    assert(!allowed.isError && JSON.stringify(allowed).includes("fixture-answer"), JSON.stringify(allowed))
    await check(id, eager, echo(eager), true)
    console.log(`PASS #51 ${mode}: question card reaches native answerer; MCP remains available`)
  }
  assert.deepEqual(await ft("cards"), [ordinary, owner])
  await assign([eager, lazy])
  for (const [mode, id] of members) {
    await check(id, eager, echo(eager), true)
    await check(id, lazy, loader, true)
    console.log(`PASS #51 ${mode}: same session has access on next calls after reassignment`)
  }

  const toolset = await call(owner, "bureau_toolset", {})
  assert(toolset.skills.some(({ name }) => name === "fixture-alpha"), JSON.stringify({ skills: toolset.skills, warnings: toolset.warnings }))
  await api("directory", { action: "employee.update", id: employeeId, input: { skills: ["fixture-alpha"] } })
  const recommendation = name => `DSH skill catalog remains available): ${name}.`
  async function nextTurn(id) {
    const count = (await ft("seen")).filter(x => x.id === id).length
    await ft("turn", { id })
    const seen = await eventually(async () => (await ft("seen")).filter(x => x.id === id)[count], "No new model request")
    await idle(id)
    return seen.prompt
  }
  const nativeSkill = id => invoke(id, ["skill", { name: "fixture-alpha" }])
  const catalogs = new Map()
  for (const [, id] of members) {
    assert((await nextTurn(id)).includes(recommendation("fixture-alpha")), "Missing initial recommendation")
    const catalog = await ft("skills", { id })
    assert(catalog.includes("fixture-alpha") && catalog.includes("fixture-beta"), JSON.stringify(catalog))
    catalogs.set(id, catalog)
    const result = await nativeSkill(id)
    assert(!result.isError && JSON.stringify(result).includes("fixture-alpha body"), JSON.stringify(result))
  }
  await api("directory", { action: "employee.update", id: employeeId, input: { skills: ["fixture-beta"] } })
  for (const [mode, id] of members) {
    assert((await nextTurn(id)).includes(recommendation("fixture-beta")), "Missing updated recommendation")
    assert.deepEqual(await ft("skills", { id }), catalogs.get(id))
    const result = await nativeSkill(id)
    assert(!result.isError && JSON.stringify(result).includes("fixture-alpha body"), JSON.stringify(result))
    console.log(`PASS #51 ${mode}: next model request recommends fixture-beta; removed recommendation fixture-alpha still loads natively`)
  }
}
