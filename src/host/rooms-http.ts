import type { IncomingMessage, ServerResponse } from "node:http"
import type { createBureau } from "./bureau.js"
import { RoomError } from "./rooms.js"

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
        return send(200, id === null ? await rooms.list({ includeArchived: query.get("includeArchived") === "true" }) : await rooms.details(id))
      }
      if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return send(405, { code: "invalid_input" }) }
      if (req.headers["x-bureau-request"] !== "1" || req.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "forbidden" })
      if (req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return send(415, { code: "invalid_input" })
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        // JSON escaping can expand each input character to six bytes.
        if (size > 200_000) { req.resume(); return send(413, { code: "invalid_input" }) }
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
      if (body?.action === "send") return send(201, await rooms.queueUserMessage(body.roomId, { content: body.content, mentions: body.mentions }))
      if (body?.action !== "rename") return send(400, { code: "invalid_input" })
      return send(200, await rooms.rename(body.roomId, body.title))
    } catch (error) {
      if (error instanceof SyntaxError) return send(400, { code: "invalid_input" })
      if (error instanceof RoomError) return send(error.code === "unknown_room" ? 404 : 422, { code: error.code })
      console.error("Bureau room request failed", error)
      return send(503, { code: "operation_failed" })
    }
  }
}
