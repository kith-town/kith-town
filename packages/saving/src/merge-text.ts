/**
 * Two edits of the same notes as one, line by line: a line either side changed,
 * added or removed is so in the result, and where both changed the same lines
 * mine come first and the other's own follow.
 */
export function mergeText(base: string, mine: string, theirs: string): string {
  const [b, m, t] = [base.split('\n'), mine.split('\n'), theirs.split('\n')]
  const [inMine, inTheirs] = [kept(b, m), kept(b, t)]
  const out: string[] = []
  let [i, j, k] = [0, 0, 0]
  for (let p = 0; p <= b.length; p++) {
    const toMine = p === b.length ? m.length : inMine.get(p)
    const toTheirs = p === b.length ? t.length : inTheirs.get(p)
    if (toMine === undefined || toTheirs === undefined) continue
    out.push(...stretch(b.slice(i, p), m.slice(j, toMine), t.slice(k, toTheirs)))
    if (p < b.length) out.push(b[p] as string)
    ;[i, j, k] = [p + 1, toMine + 1, toTheirs + 1]
  }
  return out.join('\n')
}

const equal = (a: string[], b: string[]) =>
  a.length === b.length && a.every((line, n) => line === b[n])

/** The lines between two that both sides kept. */
function stretch(base: string[], mine: string[], theirs: string[]): string[] {
  if (equal(mine, base)) return theirs
  if (equal(theirs, base)) return mine
  // As many lines on every side: they were changed in place, so each is looked at alone.
  if (base.length > 1 && mine.length === base.length && theirs.length === base.length)
    return base.flatMap((line, n) => stretch([line], mine.slice(n, n + 1), theirs.slice(n, n + 1)))
  const known = new Set([...base, ...mine])
  return [...mine, ...theirs.filter(line => line.trim() !== '' && !known.has(line))]
}

/** Past this many pairs of changed lines, the changed part counts as one stretch. */
const MOST = 4_000_000

/** Which lines of `base` are still in `next`, and where: the longest common run of lines. */
function kept(base: string[], next: string[]): Map<number, number> {
  const at = new Map<number, number>()
  let from = 0
  const most = Math.min(base.length, next.length)
  while (from < most && base[from] === next[from]) at.set(from, from++)
  let end = 0
  while (end < most - from && base.at(-1 - end) === next.at(-1 - end)) end++
  const [rows, cols] = [base.length - end - from, next.length - end - from]
  if (rows * cols <= MOST) {
    // longest[r][c]: the most lines in common from line r of base and c of next on.
    const longest = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1))
    const get = (r: number, c: number) => longest[r]?.[c] ?? 0
    for (let r = rows - 1; r >= 0; r--)
      for (let c = cols - 1; c >= 0; c--)
        (longest[r] as Uint32Array)[c] =
          base[from + r] === next[from + c]
            ? get(r + 1, c + 1) + 1
            : Math.max(get(r + 1, c), get(r, c + 1))
    for (let r = 0, c = 0; r < rows && c < cols; ) {
      if (base[from + r] === next[from + c]) at.set(from + r++, from + c++)
      else if (get(r + 1, c) >= get(r, c + 1)) r++
      else c++
    }
  }
  for (let n = end; n > 0; n--) at.set(base.length - n, next.length - n)
  return at
}
