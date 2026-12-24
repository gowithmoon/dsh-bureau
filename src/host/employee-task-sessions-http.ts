import type { IncomingMessage, ServerResponse } from "node:http"
import type { createBureau } from "./bureau.js"
import { RoomError } from "./rooms.js"

export function employeeTaskSessionsHandler(read: ReturnType<typeof createBureau>["employeeTaskSessions"]) {
  return async (req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }) => {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
      res.end(JSON.stringify(value))
    }
    if (peer?.principal.kind !== "owner" || req.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "forbidden" })
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(405, { code: "invalid_input" }) }
    const employeeId = new URL(req.url ?? "", "http://localhost").searchParams.get("employeeId")
    if (!employeeId?.trim()) return send(400, { code: "invalid_input" })
    try { return send(200, await read(employeeId)) }
    catch (error) {
      if (error instanceof RoomError && error.code === "unknown_employee") return send(404, { code: error.code })
      console.error("Bureau employee task sessions request failed", error)
      return send(503, { code: "operation_failed" })
    }
  }
}
