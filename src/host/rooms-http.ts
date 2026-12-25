import type { IncomingMessage, ServerResponse } from "node:http"
import type { RoomMemberSummary, WebRoomDetails, WebRoomListItem } from "../shared/rooms.js"
import type { createBureau } from "./bureau.js"
import { RoomError } from "./rooms.js"
import { BodyTooLarge, readJson } from "./request-json.js"

export function roomsHandler(bureau: ReturnType<typeof createBureau>) {
  return async (req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
      res.end(JSON.stringify(data))
    }
    if (peer?.principal.kind !== "owner") return send(403, { code: "forbidden" })
    try {
      const rooms = await bureau.rooms()
      if (req.method === "GET") {
        const query = new URL(req.url ?? "", "http://localhost").searchParams
        const id = query.get("id")
        if (query.get("view") === "messages" && id !== null) {
          const number = (key: string) => {
            const raw = query.get(key)
            return raw === null ? undefined : /^\d+$/.test(raw) ? Number(raw) : NaN
          }
          return send(200, await rooms.readMessages(id, { beforeSeq: number("beforeSeq"), afterSeq: number("afterSeq"), limit: number("limit") }))
        }
        if (id === null) {
          const list = await rooms.list({ includeArchived: query.get("includeArchived") === "true" })
          const items: WebRoomListItem[] = await Promise.all(list.map(async room => ({ ...room,
            hasPendingApproval: (await rooms.readMemberStatus(room.id, undefined, false)).members.some(member => member.state === "awaiting_approval"),
          })))
          return send(200, items)
        }
        const detail = await rooms.details(id)
        const { members } = await rooms.readMemberStatus(id, undefined, false)
        const memberStatus = members.map(({ employeeId, sessionId, disabled, state, queuedWakes, turn, pendingApproval }): RoomMemberSummary => ({
          employeeId, sessionId, disabled, state, queuedWakes, startedAt: turn?.startedAt, pendingApprovalToolName: pendingApproval?.toolName,
          pendingApprovalAskedAt: pendingApproval?.askedAt,
        }))
        return send(200, { ...detail, memberStatus } satisfies WebRoomDetails)
      }
      if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return send(405, { code: "invalid_input" }) }
      if (req.headers["x-bureau-request"] !== "1" || req.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "forbidden" })
      if (req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return send(415, { code: "invalid_input" })
      // JSON escaping can expand each input character to six bytes.
      const body = await readJson(req, 200_000) as { action?: unknown; roomId?: unknown; title?: unknown; content?: unknown; mentions?: unknown } | null
      if (body?.action === "send") return send(201, await rooms.queueUserMessage(body.roomId, { content: body.content, mentions: body.mentions }))
      if (body?.action === "archive") return send(200, await rooms.archive(body.roomId))
      if (body?.action === "restore") return send(200, await rooms.restore(body.roomId))
      if (body?.action !== "rename") return send(400, { code: "invalid_input" })
      return send(200, await rooms.rename(body.roomId, body.title))
    } catch (error) {
      if (error instanceof BodyTooLarge) return send(413, { code: "invalid_input" })
      if (error instanceof SyntaxError) return send(400, { code: "invalid_input" })
      if (error instanceof RoomError) return send(error.code === "unknown_room" ? 404 : 422, { code: error.code })
      console.error("Bureau room request failed", error)
      return send(503, { code: "operation_failed" })
    }
  }
}
