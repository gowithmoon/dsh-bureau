import { expect, it } from "vitest"
import { createBureau } from "../src/host/bureau.js"
import { memoryBureauStorage } from "../src/host/bureau-storage.js"
import { createDirectory } from "../src/host/directory.js"
import { createRooms } from "../src/host/rooms.js"

function fixture() {
  const storage = memoryBureauStorage()
  const open = () => {
    const directory = createDirectory({ storage, skills: { list: async () => [] }, mcp: { list: async () => [] },
      onEmployeeDelete: id => rooms.removeEmployee(id) })
    const rooms = createRooms({ storage, directory,
      isCoordinator: async id => id === "coordinator-a" || id === "coordinator-b",
      workspaces: async () => [{ path: "/registered", name: "Registered" }],
    })
    return createBureau({ storage: { ready: async () => true } }, {
      storage: async () => storage, directory: async () => directory, rooms: async () => rooms,
    })
  }
  return { open }
}

it("binds a coordinator-created room to a registered workspace and restores it through the room list", async () => {
  const { open } = fixture()
  const rooms = await open().rooms()
  const room = await rooms.create("coordinator-a", { title: "  Release  ", workspacePath: "/registered" })
  const restarted = await open().rooms()
  expect(await restarted.list()).toEqual([expect.objectContaining({ id: room.id, title: "Release",
    ownerSessionId: "coordinator-a", workspacePath: "/registered", archived: false, participantIds: [] })])
})

it("rejects unauthorized callers, unregistered workspaces and ineligible participants without changing the room", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  const create = (caller: unknown, workspacePath: string, participantIds: string[] = []) =>
    rooms.create(caller, { title: "Release", workspacePath, participantIds })
  const disabled = (await directory.execute({ action: "employee.create", input: { name: "Off duty", disabled: true } })).employees[0]!
  await expect(create(undefined, "/registered")).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(create("ordinary", "/registered")).rejects.toMatchObject({ code: "unknown_caller" })
  await expect(create("coordinator-a", "/outside")).rejects.toMatchObject({ code: "invalid_workspace" })
  await expect(create("coordinator-a", "/registered", ["missing"])).rejects.toMatchObject({ code: "unknown_employee" })
  await expect(create("coordinator-a", "/registered", [disabled.id])).rejects.toMatchObject({ code: "disabled_employee" })
  expect(await rooms.list()).toEqual([])
  const room = await create("coordinator-a", "/registered")
  await expect(rooms.addParticipants("coordinator-b", room.id, [])).rejects.toMatchObject({ code: "forbidden" })
  await expect(rooms.addParticipants("coordinator-a", room.id, [disabled.id])).rejects.toMatchObject({ code: "disabled_employee" })
  expect((await rooms.details(room.id)).room.participantIds).toEqual([])
})

it("recruits through the shared directory, selects existing members and removes deleted participants", async () => {
  const bureau = fixture().open()
  const directory = await bureau.directory()
  const rooms = await bureau.rooms()
  const { changedEmployees: [lin, sam] } = await directory.setEmployees([
    { name: "Lin", title: "Lead", departmentIds: ["product"] }, { name: "Sam" },
  ])
  await expect(directory.setEmployees([{ name: "Missing skill", skills: ["missing"] }]))
    .rejects.toMatchObject({ code: "unknown_skill" })
  const room = await rooms.create("coordinator-a", { title: "Release", workspacePath: "/registered", participantIds: [lin!.id, lin!.id] })
  await rooms.addParticipants("coordinator-a", room.id, [lin!.id, sam!.id])
  expect((await rooms.details(room.id)).participants).toEqual([
    { id: lin!.id, name: "Lin", title: "Lead", departments: ["Product"] },
    { id: sam!.id, name: "Sam", title: "", departments: [] },
  ])
  await directory.execute({ action: "employee.delete", id: lin!.id, confirmed: true })
  expect((await rooms.details(room.id)).room.participantIds).toEqual([sam!.id])
})
