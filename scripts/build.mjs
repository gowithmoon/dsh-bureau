import { rolldown } from "rolldown"
import { readFile } from "node:fs/promises"

const { name } = JSON.parse(await readFile(new URL("../package.json", import.meta.url)))

async function build(input, options) {
  const bundle = await rolldown({ input, platform: options.platform ?? "browser", external: ["react"] })
  try {
    const { platform: _, ...output } = options
    await bundle.write(output)
  } finally {
    await bundle.close()
  }
}

await build("src/host/index.ts", { file: "dist/host.js", format: "esm", platform: "node" })
await build("src/client/index.ts", {
  file: "dist/client.js",
  format: "cjs",
  // Resolve React through the DSH browser module table, not npm.
  banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(name)}, factory(require) { const module = { exports: {} }; const exports = module.exports;`,
  footer: "return module.exports; } });",
})
