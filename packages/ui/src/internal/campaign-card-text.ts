/** A web address (https, http or relative) as it is, or none: never `javascript:` or the like. */
export function safeUrl(url: string | null): string | undefined {
  if (!url) return undefined
  // A browser drops control characters from an address, so `java\tscript:` is a scheme to it.
  const read = [...url].filter(ch => ch > ' ').join('')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(read)?.[1]?.toLowerCase()
  return scheme === undefined || scheme === 'https' || scheme === 'http' ? url : undefined
}

/** A URL as it is, with only what could end the CSS string it sits in escaped. */
export function cssString(url: string): string {
  return url.replace(/[\\"\n\r\f]/g, ch => `\\${ch.charCodeAt(0).toString(16)} `)
}

/** The first letter of the name, past any "The" or "A", for a campaign with no logo. */
export function initial(name: string): string {
  const words = name.trim()
  return [...words.replace(/^(the|an?)\s+/i, '')][0]?.toUpperCase() ?? ''
}

/** Up to two letters for a person's dot: "Ada Grey" is AG, "rook" is R. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return letters.map(word => [...(word ?? '')][0]?.toUpperCase() ?? '').join('')
}
