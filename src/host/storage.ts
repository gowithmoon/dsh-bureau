export class StorageError extends Error {
  constructor(readonly code: "storage_incompatible" | "storage_invalid") { super(code) }
}
export interface VersionedState {
  get(): unknown | Promise<unknown>
  set(value: unknown): Promise<void>
  delete?(): Promise<void>
}
interface VersionOptions<T> {
  version: number
  initial(): T
  decode(value: unknown): T
  migrations?: Readonly<Record<number, (value: unknown) => unknown>>
}
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task)
    tail = result.catch(() => undefined)
    return result
  }
}
export function createVersionedStore<T>(state: VersionedState, options: VersionOptions<T>) {
  const run = serialQueue()
  const envelope = (value: T) => ({ version: options.version, value: structuredClone(value) })
  async function load(): Promise<T> {
    const raw = await state.get()
    if (raw === undefined) return options.decode(options.initial())
    if (typeof raw !== "object" || raw === null || !("version" in raw) || !("value" in raw)) throw new StorageError("storage_invalid")
    const version = raw.version
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) throw new StorageError("storage_invalid")
    if (version > options.version) throw new StorageError("storage_incompatible")
    let value = structuredClone(raw.value)
    for (let n = version; n < options.version; n++) {
      const migrate = options.migrations?.[n]
      if (!migrate) throw new StorageError("storage_incompatible")
      value = migrate(value)
    }
    return options.decode(value)
  }
  return {
    read: () => run(load),
    update: (transform: (current: T) => T) => run(async () => {
      const next = options.decode(transform(await load()))
      await state.set(envelope(next))
      return next
    }),
    clear: () => run(async () => {
      if (!state.delete) throw new Error("State cannot be cleared")
      await load()
      await state.delete()
    }),
  }
}
