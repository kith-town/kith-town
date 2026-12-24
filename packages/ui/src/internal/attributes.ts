// How a wrapper hands values to an element so they survive server rendering:
// strings, numbers and `true` go in the element's props under their
// attribute name (kebab-case), `false` is left out, and everything else is
// set as a property once the element exists. React 19 sets a prop the
// element has as a property and anything else as an attribute, so one-word
// names arrive typed and kebab names go through Lit's attribute converters.
// Not a public entry.

/** `signInHref` → `sign-in-href`. */
export const kebab = (name: string): string =>
  name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)

/** Splits values into attributes and the properties that cannot be attributes. */
export function split(values: Readonly<Record<string, unknown>>): {
  readonly attributes: Record<string, string | number | true>
  readonly properties: Record<string, unknown>
} {
  const attributes: Record<string, string | number | true> = {}
  const properties: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === false) continue
    if (value === true || typeof value === 'string' || typeof value === 'number')
      attributes[kebab(name)] = value
    else properties[name] = value
  }
  return { attributes, properties }
}
