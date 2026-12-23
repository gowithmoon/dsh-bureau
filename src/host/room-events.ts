import type { IncomingMessage, ServerResponse } from "node:http"

export function createRoomEvents() {
  const peers = new Set<ServerResponse>()
  let closed = false
  return {
    publish(id: string) {
      for (const res of peers) {
        if (!res.write(`event: room
data: ${JSON.stringify(id)}

`)) res.destroy()
      }
    },
    close() {
      closed = true
      for (const res of peers) res.end()
      peers.clear()
    },
    async handler(req: IncomingMessage, res: ServerResponse, peer?: { principal: { kind: string } }) {
      if (peer?.principal.kind !== "owner" || req.headers["sec-fetch-site"] === "cross-site") {
        res.writeHead(403).end(); return
      }
      if (req.method !== "GET") { res.writeHead(405, { Allow: "GET" }).end(); return }
      if (closed || peers.size >= 100) { res.writeHead(503).end(); return }
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" })
      peers.add(res)
      await new Promise<void>(resolve => {
        const heartbeat = setInterval(() => { if (!res.write(": heartbeat\n\n")) res.destroy() }, 15_000)
        const cleanup = () => {
          clearInterval(heartbeat)
          peers.delete(res)
          res.off("finish", cleanup); res.off("close", cleanup)
          resolve()
        }
        res.once("finish", cleanup); res.once("close", cleanup)
        if (!res.write("event: ready\ndata: {}\n\n")) res.destroy()
      })
    },
  }
}
