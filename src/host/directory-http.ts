import type { IncomingMessage, ServerResponse } from "node:http"
import { DirectoryError } from "./directory-validation.js"
import type { createDirectory } from "./directory.js"
import { StorageError } from "./storage.js"
import { BodyTooLarge, readJson } from "./request-json.js"

const maxBody = 256 * 1024
export function directoryHandler(directory: () => Promise<ReturnType<typeof createDirectory>>) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
      res.end(JSON.stringify(data))
    }
    try {
      if (req.method === "GET") {
        const lang = new URL(req.url ?? "", "http://localhost").searchParams.get("lang")
        send(200, await (await directory()).read(lang === "zh" ? "zh" : "en"))
      } else if (req.method === "POST") {
        if (req.headers["x-bureau-request"] !== "1" || req.headers["sec-fetch-site"] === "cross-site") {
          send(403, { code: "invalid_input" }); return
        }
        if (req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
          send(415, { code: "invalid_input" }); return
        }
        const input = await readJson(req, maxBody)
        send(200, await (await directory()).execute(input))
      } else {
        res.setHeader("Allow", "GET, POST")
        send(405, { code: "invalid_input" })
      }
    } catch (error) {
      if (error instanceof BodyTooLarge) send(413, { code: "invalid_input" })
      else if (error instanceof SyntaxError) send(400, { code: "invalid_input" })
      else if (error instanceof DirectoryError) send(400, { code: error.code })
      else if (error instanceof StorageError) send(503, { code: error.code })
      else if ((error as { code?: unknown } | null)?.code === "version-mismatch") send(503, { code: "storage_incompatible" })
      else if ((error as { code?: unknown } | null)?.code === "invalid-record") send(503, { code: "storage_invalid" })
      else send(503, { code: "directory_unavailable" })
    }
  }
}
