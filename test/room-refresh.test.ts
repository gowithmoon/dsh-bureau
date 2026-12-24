import { afterEach, expect, it, vi } from "vitest"
import { createRoomRefresh, requestRoom } from "../src/client/room-request.js"
import type { Room, RoomDetails, RoomListItem } from "../src/shared/rooms.js"

afterEach(() => vi.unstubAllGlobals())

it.each(["archive", "restore"] as const)("does not let delayed list or detail reads undo %s", async action => {
  const room: Room = { id: "room-1", title: "Release", archived: action === "restore", participantIds: [],
    workspacePath: "/work", ownerSessionId: "owner", createdAt: 1, updatedAt: 1 }
  const list = (room: Room): RoomListItem[] => [{ ...room, progressSummary: null }]
  const detail = (room: Room): RoomDetails => ({ room, progress: null, participants: [] })
  const updated = { ...room, archived: !room.archived, updatedAt: 2 }
  vi.stubGlobal("document", { baseURI: "http://bureau.test/" })
  let finishList!: (response: Response) => void
  let finishDetail!: (response: Response) => void
  vi.stubGlobal("fetch", vi.fn<typeof fetch>()
    .mockReturnValueOnce(new Promise(resolve => { finishList = resolve }))
    .mockReturnValueOnce(new Promise(resolve => { finishDetail = resolve }))
    .mockResolvedValueOnce(Response.json(updated))
    .mockResolvedValueOnce(Response.json(list(updated)))
    .mockResolvedValueOnce(Response.json(detail(updated))))

  const listRefresh = createRoomRefresh()
  const detailRefresh = createRoomRefresh()
  const acceptList = vi.fn<(value: RoomListItem[]) => void>()
  const acceptDetail = vi.fn<(value: RoomDetails) => void>()
  const fail = vi.fn()
  const readList = () => listRefresh.read(signal => requestRoom<RoomListItem[]>(signal, { includeArchived: true }), acceptList, fail)
  const readDetail = () => detailRefresh.read(signal => requestRoom<RoomDetails>(signal, { id: room.id }), acceptDetail, fail)
  const stale = [readList(), readDetail()]

  const saved = await requestRoom<Room>(new AbortController().signal, { action: { action, roomId: room.id } })
  listRefresh.cancel(); detailRefresh.cancel()
  acceptList(list(saved)); acceptDetail(detail(saved))
  finishList(Response.json(list(room))); finishDetail(Response.json(detail(room)))
  await Promise.all(stale.map(read => read.done))
  expect(acceptList.mock.calls).toEqual([[list(updated)]])
  expect(acceptDetail.mock.calls).toEqual([[detail(updated)]])
  expect(fail).not.toHaveBeenCalled()

  await Promise.all([readList().done, readDetail().done])
  expect(acceptList).toHaveBeenLastCalledWith(list(updated))
  expect(acceptDetail).toHaveBeenLastCalledWith(detail(updated))
})
