import { directoryPath } from "../shared/directory.js"
import type { DirectoryCommand, DirectorySnapshot, Language } from "../shared/directory.js"

export class DirectoryRequestError extends Error {}

export async function directoryRequest(lang: Language, signal: AbortSignal, command?: DirectoryCommand): Promise<DirectorySnapshot> {
  const url = new URL(`api/${directoryPath}`, document.baseURI)
  url.searchParams.set("lang", lang)
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal,
    ...(command && { method: "POST", headers: { "Content-Type": "application/json", "x-bureau-request": "1" },
      body: JSON.stringify({ ...command, lang }) }),
  })
  const body = await response.json()
  if (!response.ok || body?.code) throw new DirectoryRequestError(body?.code)
  if (!Array.isArray(body?.employees) || !Array.isArray(body?.departments) ||
    !Array.isArray(body?.capabilities?.skills) || !Array.isArray(body?.capabilities?.mcp) ||
    !Array.isArray(body?.capabilities?.warnings)) throw new DirectoryRequestError()
  return body
}
