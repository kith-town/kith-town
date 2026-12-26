/** A name as an id or an address: lower case, with a dash for whatever isn't a letter or a digit. */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug) throw new Error(`cannot make an id out of ${JSON.stringify(name)}`)
  return slug
}
