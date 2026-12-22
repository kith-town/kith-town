/** D1 refuses a statement with more than 100 bound parameters; 90 leaves room for the rest. */
export function chunks<T>(items: T[], size = 90): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
