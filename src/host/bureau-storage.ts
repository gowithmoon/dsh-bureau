import { StorageError } from "./storage.js"

const tables = ["employees", "departments", "rooms", "room_sessions", "read_cursors", "progress", "former_member_sessions", "former_room_participation", "state"] as const
type TableName = typeof tables[number]
interface RawTable {
  entries(): Iterable<[string, unknown]>
  get(key: string): unknown
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<boolean>
}
interface Domain { table(name: TableName): RawTable; close(): Promise<void> }
function checkEnvelope(raw: unknown) {
  if (typeof raw !== "object" || raw === null || !("version" in raw) || !("value" in raw)) throw new StorageError("storage_invalid")
  if (!Number.isSafeInteger(raw.version) || (raw.version as number) < 1) throw new StorageError("storage_invalid")
  return raw as { version: number; value: unknown }
}
// Keep the backend stamp fixed: the per-record JSON backend silently skips other stamps.
// Evolve Bureau formats inside the values so upgrades/downgrades reject or migrate explicitly.
// The installed DomainFacility decodes stored table values via schema.parse.
const valueSchema = { parse: checkEnvelope }
const spec = { name: "bureau", version: 1, layout: "per-record", tables: {
  employees: { valueSchema }, departments: { valueSchema }, rooms: { valueSchema }, "room_sessions": { valueSchema },
  "read_cursors": { valueSchema }, progress: { valueSchema }, former_member_sessions: { valueSchema },
  former_room_participation: { valueSchema }, state: { valueSchema },
} } as const
export interface BureauStorageDomain { open(declaration: typeof spec): Promise<Domain> }

function storageFrom(rawTable: (name: TableName) => RawTable) {
  return {
    state(key: string) {
      const table = rawTable("state")
      return { get: () => table.get(key), set: (value: unknown) => { checkEnvelope(value); return table.put(key, structuredClone(value)) },
        async delete() { await table.delete(key) } }
    },
    table<T>(name: Exclude<TableName, "state">, decode: (value: unknown) => T) {
      const table = rawTable(name)
      function decodeRecord(raw: unknown) {
        const record = checkEnvelope(raw)
        if (record.version !== 1) throw new StorageError("storage_incompatible")
        return decode(structuredClone(record.value))
      }
      return {
        get(key: string) {
          const raw = table.get(key)
          return raw === undefined ? undefined : decodeRecord(raw)
        },
        entries() { return Array.from(table.entries(), ([key, raw]): [string, T] => [key, decodeRecord(raw)]) },
        put(key: string, value: T) { return table.put(key, { version: 1, value: structuredClone(decode(value)) }) },
        delete(key: string) { return table.delete(key) },
      }
    },
  }
}
export type BureauStorage = ReturnType<typeof storageFrom>
export async function openBureauStorage(facility: BureauStorageDomain) {
  const domain = await facility.open(spec).catch((error: unknown) => {
    const code = (error as { code?: unknown } | null)?.code
    if (code === "version-mismatch") throw new StorageError("storage_incompatible")
    if (code === "invalid-record" || code === "malformed-medium") throw new StorageError("storage_invalid")
    throw error
  })
  return { ...storageFrom(name => domain.table(name)), close: () => domain.close() }
}
export function memoryBureauStorage(): BureauStorage {
  const maps = Object.fromEntries(tables.map(name => [name, new Map<string, unknown>()])) as Record<TableName, Map<string, unknown>>
  return storageFrom(name => ({
    entries: () => maps[name].entries(), get: key => maps[name].get(key),
    async put(key, value) { maps[name].set(key, value) }, async delete(key) { return maps[name].delete(key) },
  }))
}
