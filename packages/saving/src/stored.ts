export const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw)

/** A JSON value in localStorage, and in memory alone while the browser won't take it. */
export function stored<T>(
  key: string,
  valid: (raw: unknown) => raw is T,
  empty: T
): { get(): T; set(value: T | null): void } {
  let unwritten: { value: T } | null = null
  return {
    get(): T {
      if (unwritten) return unwritten.value
      try {
        const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
        return valid(raw) ? raw : empty
      } catch {
        return empty
      }
    },
    /** `null` removes it. */
    set(value: T | null) {
      unwritten = null
      try {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify(value))
      } catch {
        unwritten = { value: value ?? empty }
      }
    }
  }
}
