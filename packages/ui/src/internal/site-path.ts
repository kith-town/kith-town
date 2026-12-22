// Paths a sign-in may lead to. Not a public entry.

/**
 * A path on this site, or `null`: read as a browser reads it, so never another
 * origin, and never a path a browser takes for `//host` (`/.//host`,
 * `/\\host`, a tab or newline dropped).
 */
export function sitePathOf(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null
  for (const char of raw) if (char.charCodeAt(0) < 0x20 || char === '\x7f') return null
  const base = 'https://site.invalid'
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return null
  }
  if (url.origin !== base || /^\/[/\\]/.test(url.pathname) || /^\/[/\\]/.test(raw)) return null
  return `${url.pathname}${url.search}${url.hash}`
}

/** The path with `to` added to its query, joined by `?` or `&` as it needs. */
export function withTo(path: string, to: string | null): string {
  if (to === null) return path
  return `${path}${path.includes('?') ? '&' : '?'}to=${encodeURIComponent(to)}`
}
