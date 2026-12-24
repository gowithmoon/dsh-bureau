import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { setTimeout as sleep } from "node:timers/promises"
async function eventually(fn, label) {
  const until = Date.now() + 12000
  do { const result = await fn(); if (result) return result; await sleep(75) } while (Date.now() < until)
  assert.fail(label)
}
const login = await eventually(async () => (await readFile(process.env.HOST_LOG, "utf8"))
  .match(/http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]*/g)?.find(url => url.includes("token") || url.includes("login")), "No isolated login URL")
const auth = await fetch(login, { redirect: "manual", signal: AbortSignal.timeout(5000) }); await auth.text()
const cookie = auth.headers.getSetCookie().map(s => s.split(";", 1)[0]).join("; "); assert(cookie)
async function request(path, data, status = 200) {
  const response = await fetch(new URL(path, login), { method: data === undefined ? "GET" : "POST",
    headers: { cookie, "content-type": "application/json", "X-Bureau-Request": "1" },
    body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(10000), redirect: "error" })
  const text = await response.text(); assert.equal(response.status, status, `${path}: ${text.slice(0, 2000)}`)
  return JSON.parse(text)
}
const ft = (action, rest) => request(`/i29-fixture?${new URLSearchParams({ input: JSON.stringify({ action, ...rest }) })}`)
const api = (path, data, status) => request(`/api/bureau/${path}`, data, status)
async function call(id, name, args) {
  const result = await ft("call", { id, name, args }); assert(!result.isError, JSON.stringify(result))
  const body = JSON.parse(result.value); assert(!body.code, JSON.stringify(body)); return body
}
const stateFile = `${process.env.ACCEPTANCE_ROOT}/scenario.json`
const unread = async (id, roomId) => (await call(id, "bureau_read_room", { roomId })).messages.map(m => m.content)
const receipts = id => ft("receipts", { id })
const idle = id => eventually(async () => (await ft("status", { id })) === "idle", "Task did not go idle")
if (process.env.PHASE === "boundaries") {
  const { verifyBoundaries } = await import("./member-boundaries.mjs")
  await verifyBoundaries({ api, ft, call, eventually, idle })
} else if (process.env.PHASE === "pending") {
  const { path, directPath, directId } = await ft("prepare")
  const { sessionId: owner } = await api("coordinator", { action: "create", cwd: directPath }, 201)
  const { departments } = await api("directory")
  assert.equal(departments.length, 9)
  const departmentIds = departments.slice(0, 2).map(d => d.id)
  const { employees: [{ id: employeeId }, { id: deletedId }] } = await call(owner, "bureau_set_employees",
    { employees: [{ name: "Lin", departmentIds }, { name: "Departing member" }] })
  await api("directory", { action: "employee.update", id: employeeId, input: { title: "Tester" } })
  await api("directory", { action: "employee.toggle", id: employeeId, disabled: true })
  const lin = (await api("directory")).employees.find(e => e.id === employeeId)
  assert.equal(lin.title, "Tester"); assert.equal(lin.disabled, true); assert.deepEqual(lin.departmentIds, departmentIds)
  await api("directory", { action: "employee.toggle", id: employeeId, disabled: false })
  const { sessionId: direct } = await api("direct", { employeeId, workspaceId: directId })
  const { roomId } = await call(owner, "bureau_create_room", { title: "Coalescing", workspacePath: path, participantIds: [employeeId] })
  async function ping(content) {
    const { messageId, seq } = await api("rooms", { action: "send", roomId, content, mentions: [employeeId] }, 201)
    assert.equal(typeof messageId, "string"); assert(Number.isSafeInteger(seq))
  }
  await ft("hold"); await ping("initial")
  const { id } = await eventually(async () => (await ft("seen"))[0], "Task did not start")
  assert.notEqual(id, direct)
  for (const agentId of [id, direct])
    assert((await ft("call", { id: agentId, name: "ask_user_question", args: {} })).isError)
  assert((await ft("call", { id: direct, name: "bureau_read_room", args: { roomId } })).isError)
  console.log("PASS E2E-3 Host: native direct session is separate; task tools do not leak; question card blocked for both member roles")
  assert.equal(await ft("status", { id }), "running")
  assert.deepEqual(await unread(id, roomId), ["initial"])
  for (const text of ["one", "two", "three"]) await ping(text)
  assert.equal((await receipts(id)).length, 1)
  await ft("release", { id })
  await eventually(async () => (await ft("seen")).length === 2, "No merged followup")
  await idle(id)
  assert.equal((await receipts(id)).length, 2)
  assert.deepEqual(await unread(id, roomId), ["one", "two", "three"])
  console.log("PASS busy: three mentions yielded one later turn; cursor read all three")
  await ft("hold"); await ping("before crash")
  await eventually(async () => (await ft("seen")).length === 3, "Crash setup did not start")
  assert.deepEqual(await unread(id, roomId), ["before crash"])
  // Use a distinct room for report and deletion checks so the crash cursor assertion remains exact.
  const { roomId: reportRoom } = await call(owner, "bureau_create_room", { title: "Report", workspacePath: path, participantIds: [deletedId] })
  const { sessionId: deletedDirect } = await api("direct", { employeeId: deletedId, workspaceId: directId })
  await api("rooms", { action: "send", roomId: reportRoom, content: "assignment", mentions: [deletedId] }, 201)
  const reporter = await eventually(async () => (await ft("seen")).find(e => e.id !== id && e.text.includes(reportRoom)), "Reporter did not start")
  await idle(reporter.id)
  await call(reporter.id, "bureau_send_message", { roomId: reportRoom, kind: "report", content: "finished" })
  await eventually(async () => (await ft("seen")).find(e => e.id === owner && e.text.includes(reportRoom)), "Report did not wake its owner")
  assert((await unread(owner, reportRoom)).includes("finished"))
  await call(owner, "bureau_progress", { roomId: reportRoom, steps: [{ title: "Assignment", status: "done" }] })
  assert.equal((await api(`rooms?id=${reportRoom}`)).progress.steps[0].status, "done")
  await idle(owner)
  await api("rooms", { action: "send", roomId: reportRoom, content: "Thanks" }, 201)
  await eventually(async () => (await ft("seen")).filter(e => e.id === owner).length === 2, "User no-mention did not wake owner")
  console.log("PASS E2E-2 Host: separate task workspace, assignment → report → owner wake → progress card → unmentioned user wake")
  await api("directory", { action: "employee.delete", id: deletedId, confirmed: true })
  assert.equal((await api(`rooms?id=${reportRoom}&view=messages`)).messages.find(m => m.content === "finished").senderDeleted, true)
  await api("direct", { employeeId: deletedId }, 404)
  for (const id of [deletedDirect, reporter.id])
    assert((await ft("call", { id, name: "ask_user_question", args: {} })).isError)
  assert((await ft("call", { id: reporter.id, name: "bureau_read_room", args: { roomId: reportRoom } })).isError)
  console.log("PASS E2E-1 Host: nine departments, edit and multi-department membership, disable, deletion retained author history")
  for (const text of ["pending A", "pending B", "pending C"]) await ping(text)
  assert.equal(await ft("status", { id }), "running")
  const confirmed = await receipts(id); assert.equal(confirmed.length, 3)
  await writeFile(stateFile, JSON.stringify({ id, roomId, confirmed, deletedDirect, deletedTask: reporter.id, reportRoom }))
  console.log("PASS prepared hard restart with three pending messages and three confirmed native receipts")
} else {
  const { id, roomId, confirmed, deletedDirect, deletedTask, reportRoom } = JSON.parse(await readFile(stateFile, "utf8"))
  if (process.env.PHASE === "recovered") {
    const seen = await eventually(async () => (await ft("seen")).find(entry => entry.id === id), "No automatic cold resume and followup")
    assert(seen.text.includes(roomId) && seen.text.includes("bureau_read_room"), JSON.stringify(seen))
    await idle(id)
    assert.deepEqual(await unread(id, roomId), ["pending A", "pending B", "pending C"])
    const actual = await receipts(id)
    assert.deepEqual(actual.slice(0, -1), confirmed); assert.equal(actual.length, 4); assert.equal(new Set(actual).size, 4)
    assert.equal((await ft("seen")).filter(entry => entry.id === id).length, 1)
    for (const former of [deletedDirect, deletedTask])
      assert((await ft("call", { id: former, name: "ask_user_question", args: {} })).isError)
    assert((await ft("call", { id: deletedTask, name: "bureau_read_room", args: { roomId: reportRoom } })).isError)
    console.log("PASS deleted sessions: preserved native direct and task sessions, retained card denial after reopen, removed task tools")
    console.log("PASS crash recovery: same task session, one followup, retained cursor, all pending messages")
  } else {
    assert.deepEqual(await unread(id, roomId), [])
    assert.equal((await receipts(id)).length, 4)
    await sleep(400)
    assert.equal((await receipts(id)).length, 4)
    assert.equal((await ft("seen")).filter(entry => entry.id === id).length, 0)
    console.log("PASS second restart: four confirmed receipts remained four, no duplicate turn")
  }
}
