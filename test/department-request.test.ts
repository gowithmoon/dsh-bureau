import { afterEach, expect, it, vi } from "vitest"
import { directoryRequest } from "../src/client/directory-request.js"

const signal = new AbortController().signal

afterEach(() => vi.unstubAllGlobals())

it("reads departments with the selected locale from the same origin", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/plugins/" })
  const snapshot = { employees: [], departments: [], capabilities: { skills: [], mcp: [], warnings: [] } }
  const fetch = vi.fn(async () => Response.json(snapshot))
  vi.stubGlobal("fetch", fetch)

  await expect(directoryRequest("en", signal)).resolves.toEqual(snapshot)

  expect(fetch).toHaveBeenCalledWith(new URL("https://bureau.test/plugins/api/bureau/directory?lang=en"),
    expect.objectContaining({ credentials: "same-origin", cache: "no-store", signal }))
})

it("sends department writes with the locale and request marker", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  const fetch = vi.fn(async () => Response.json({ employees: [], departments: [], capabilities: { skills: [], mcp: [], warnings: [] } }))
  vi.stubGlobal("fetch", fetch)
  const command = { action: "department.copy", id: "engineering" } as const

  await directoryRequest("zh", signal, command)

  expect(fetch).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ method: "POST",
    headers: { "Content-Type": "application/json", "x-bureau-request": "1" },
    body: JSON.stringify({ ...command, lang: "zh" }) }))
})

it("rejects failed responses with the directory error code", async () => {
  vi.stubGlobal("document", { baseURI: "https://bureau.test/" })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "directory_unavailable" }, { status: 503 })))

  await expect(directoryRequest("en", signal)).rejects.toMatchObject({ message: "directory_unavailable" })
})
