/** Both editors send only changed fields; a reordered list is a change. */
export function changedDirectoryFields<T extends object>(base: T, draft: T): Partial<T> {
  const input: Partial<T> = {}
  for (const key of Object.keys(draft) as (keyof T)[]) {
    const a = base[key], b = draft[key]
    if (Array.isArray(a) && Array.isArray(b) ? a.length !== b.length || a.some((value, index) => value !== b[index]) : a !== b) {
      input[key] = b
    }
  }
  return input
}
