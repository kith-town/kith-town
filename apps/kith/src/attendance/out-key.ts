/**
 * A short mark for exactly who is holding a session up. The GM's "Play without
 * them" carries the one they were shown, so it never excuses somebody who
 * dropped out since and whom they haven't heard about.
 */
export function outKey(vetoes: readonly string[]): string {
  // FNV-1a: it only has to differ when the people do.
  let hash = 0x811c9dc5
  for (const char of [...vetoes].sort().join(' '))
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0
  // Five characters: it rides in a Discord button's id, which has little room.
  return (hash % 36 ** 5).toString(36)
}
