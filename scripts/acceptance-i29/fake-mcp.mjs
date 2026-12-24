import { appendFileSync } from "node:fs"
import { createInterface } from "node:readline"

const [root, name] = process.argv.slice(2)
const uri = `fixture://${name}/sample`
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  appendFileSync(`${root}/${name}.jsonl`, `${JSON.stringify(method)}\n`)
  if (id === undefined) continue
  const text = { type: "text", text: name }
  const results = {
    initialize: { protocolVersion: params?.protocolVersion, capabilities: { tools: {}, resources: {} }, serverInfo: { name, version: "1" } },
    "tools/list": { tools: [{ name: "echo", description: "Return the fixture name", inputSchema: { type: "object", properties: {} } }] },
    "tools/call": { content: [text] },
    "resources/list": { resources: [{ name, uri }] },
    "resources/templates/list": { resourceTemplates: [{ name, uriTemplate: `fixture://${name}/{id}` }] },
    "resources/read": { contents: [{ uri, text: name }] },
  }
  const result = results[method]
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id,
    ...(result ? { result } : { error: { code: -32601, message: "Unknown fixture method" } }) })}\n`)
}
