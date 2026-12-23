import { expect, test } from "vitest"
import { createBureau } from "../src/host/bureau.js"
import { memoryCapabilities } from "./memory-capabilities.js"

test("Bureau reports whether its domain storage is ready", async () => {
  const bureau = createBureau(memoryCapabilities())
  await expect(bureau.status()).resolves.toEqual({ ready: true })
  const unavailable = createBureau(memoryCapabilities({ storageReady: false }))
  await expect(unavailable.status()).resolves.toEqual({ ready: false })
})
