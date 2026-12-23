import { StorageError, type VersionedState } from "./storage.js"

const tables = ["employees", "departments", "state"] as const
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
const valueSchema = { safeParse(value: unknown) {
  try { checkEnvelope(value); return { success: true as const, data: value } }
  catch (error) { return { success: false as const, error } }
} }
const spec = { name: "bureau", version: 1, layout: "per-record", tables: {
  employees: { valueSchema }, departments: { valueSchema }, state: { valueSchema },
} } as const
export interface BureauStorageDomain { open(declaration: typeof spec): Promise<Domain> }

function storageFrom(rawTable: (name: TableName) => RawTable) {
  return {
    state(key: string): VersionedState {
      const table = rawTable("state")
      return { get: () => table.get(key), set: value => { checkEnvelope(value); return table.put(key, structuredClone(value)) } }
    },
    table<T>(name: Exclude<TableName, "state">, decode: (value: unknown) => T) {
      const table = rawTable(name)
      return {
        entries() {
          return Array.from(table.entries(), ([key, raw]): [string, T] => {
            const record = checkEnvelope(raw)
            if (record.version !== 1) throw new StorageError("storage_incompatible")
            return [key, decode(structuredClone(record.value))]
          })
        },
        put(key: string, value: T) { return table.put(key, { version: 1, value: structuredClone(decode(value)) }) },
        delete(key: string) { return table.delete(key) },
      }
    },
  }
}
export type BureauStorage = ReturnType<typeof storageFrom>
export async function openBureauStorage(facility: BureauStorageDomain) {
  const domain = await facility.open(spec)
  return { ...storageFrom(name => domain.table(name)), close: () => domain.close() }
}
export function memoryBureauStorage(): BureauStorage {
  const maps = Object.fromEntries(tables.map(name => [name, new Map<string, unknown>()])) as Record<TableName, Map<string, unknown>>
  return storageFrom(name => ({
    entries: () => maps[name].entries(), get: key => maps[name].get(key),
    async put(key, value) { maps[name].set(key, value) }, async delete(key) { return maps[name].delete(key) },
  }))
}
