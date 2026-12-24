/**
 * The dataset API: every collection of an SRD site as static JSON files at a
 * versioned address, `/api/v<N>/`, with a written promise that within a
 * version a change only ever adds. Four kinds of file:
 *
 *   - `index.json`: the manifest, every collection with its URLs, item count
 *     and a SHA-256 of its data, so a consumer sees what changed without
 *     downloading it.
 *   - `<collection>.json`: every entity of a collection.
 *   - `<collection>.schema.json`: its JSON Schema, with `$id` naming this URL.
 *   - `<collection>/<slug>.json`: one entity (not for a data-only collection).
 *
 * Everything here builds file bodies; the site's framework serves them.
 */

import { isSlug } from '@kithtown/core'

/** The tree's root path for a major version: `/api/v1`. */
export function datasetPath(version: number): string {
  if (!Number.isInteger(version) || version < 1) throw new RangeError(`API version ${version}`)
  return `/api/v${version}`
}

export interface DatasetUrls {
  root: string
  index: string
  data(collection: string): string
  schema(collection: string): string
  item(collection: string, slug: string): string
}

function checkedSlug(kind: string, value: string): string {
  if (!isSlug(value)) throw new TypeError(`${kind} "${value}" is not a slug`)
  return value
}

/**
 * Absolute URLs under a site's tree, or root-relative ones for a `site` of
 * `''`; with `edition` (`2.0a`), under that
 * edition's folder, `/api/v1/2.0a/`, for a site that serves each edition.
 */
export function datasetUrls(site: string, version: number, edition?: string): DatasetUrls {
  if (edition !== undefined && !/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(edition))
    throw new TypeError(`Edition "${edition}" cannot name a folder`)
  const root = `${site.replace(/\/$/, '')}${datasetPath(version)}${edition ? `/${edition}` : ''}`
  return {
    root,
    index: `${root}/index.json`,
    data: collection => `${root}/${checkedSlug('Collection', collection)}.json`,
    schema: collection => `${root}/${checkedSlug('Collection', collection)}.schema.json`,
    item: (collection, slug) =>
      `${root}/${checkedSlug('Collection', collection)}/${slug === '{slug}' ? slug : checkedSlug('Slug', slug)}.json`
  }
}

export interface DatasetCollection {
  /** Its id in URLs: `spells`. */
  id: string
  name: string
  description: string
  itemCount: number
  /** The collection's data file, exactly as served. */
  data: string
  /** Served whole only: its rows are named by entities that use them. */
  dataOnly?: boolean | undefined
}

export interface DatasetManifestInput {
  site: string
  version: number
  /** For a site that serves each edition in its own folder. */
  edition?: string | undefined
  /** The API's name. */
  name: string
  /** The page that documents it. */
  docs: string
  licence: { name: string; url: string; note?: string | undefined }
  /** The stability promise, in the site's words. */
  stability: string
  collections: readonly DatasetCollection[]
}

export interface DatasetManifest {
  api: string
  version: number
  docs: string
  licence: { name: string; url: string; note?: string }
  stability: string
  collections: {
    id: string
    name: string
    description: string
    itemCount: number
    sha256: string
    data: string
    schema: string
    item?: string
  }[]
}

function checkCollections(input: DatasetManifestInput): void {
  const ids = new Set<string>()
  for (const c of input.collections) {
    if (ids.has(c.id)) throw new TypeError(`Collection "${c.id}" is listed twice`)
    ids.add(c.id)
  }
}

/**
 * The manifest built in one pass with the caller's `sha256`, for a build that
 * cannot wait: `sha256HexSync` from `@kithtown/api/node`.
 */
export function datasetManifestWith(
  input: DatasetManifestInput,
  sha256: (text: string) => string
): DatasetManifest {
  const urls = datasetUrls(input.site, input.version, input.edition)
  checkCollections(input)
  const licence: DatasetManifest['licence'] = { name: input.licence.name, url: input.licence.url }
  if (input.licence.note !== undefined) licence.note = input.licence.note
  return {
    api: input.name,
    version: input.version,
    docs: input.docs,
    licence,
    stability: input.stability,
    collections: input.collections.map(c => ({
      id: c.id,
      name: c.name,
      description: c.description,
      itemCount: c.itemCount,
      sha256: sha256(c.data),
      data: urls.data(c.id),
      schema: urls.schema(c.id),
      ...(c.dataOnly ? {} : { item: urls.item(c.id, '{slug}') })
    }))
  }
}

/**
 * A generated JSON Schema with its top `$id` naming `url`: a text edit of
 * that one value, so the file stays byte for byte what the generator wrote.
 * Throws when there is no `$id` to point.
 */
export function withSchemaId(schema: string, url: string): string {
  const at = rootIdAt(schema)
  if (at === null) throw new Error(`The schema has no top-level $id to point at ${url}`)
  const value = /^("\$id"\s*:\s*)"(?:[^"\\]|\\.)*"/.exec(schema.slice(at))
  if (value === null) throw new Error(`The schema's top-level $id is not a string`)
  const [whole, key] = value
  return `${schema.slice(0, at)}${key}${JSON.stringify(url)}${schema.slice(at + whole.length)}`
}

/** Where the root object's `"$id"` key starts, or `null`: nested `$id`s are passed over. */
function rootIdAt(text: string): number | null {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i++
      else if (char === '"') inString = false
      continue
    }
    if (char === '{' || char === '[') depth++
    else if (char === '}' || char === ']') depth--
    else if (char === '"') {
      if (depth === 1 && text.startsWith('"$id"', i) && /^"\$id"\s*:/.test(text.slice(i, i + 40)))
        return i
      inString = true
    }
  }
  return null
}

export interface JsonFileOptions {
  /** Spaces per level, 0 to 10; `0` writes one line. Default `2`. */
  indent?: number | undefined
  /** End with a newline. Default `true`. */
  newline?: boolean | undefined
}

/**
 * A JSON file's text: by default as every dataset file is served, two-space
 * indent and a closing newline. A site whose published files differ says so,
 * so its bytes do not move.
 */
export function jsonFile(body: unknown, options: JsonFileOptions = {}): string {
  const { indent = 2, newline = true } = options
  if (!Number.isInteger(indent) || indent < 0 || indent > 10)
    throw new RangeError(`JSON indent ${indent}: a whole number from 0 to 10`)
  const text: string | undefined =
    indent > 0 ? JSON.stringify(body, null, indent) : JSON.stringify(body)
  if (text === undefined) throw new TypeError(`${typeof body} is not JSON`)
  return newline ? `${text}\n` : text
}

/**
 * A JSON file as a prerendered endpoint answers it: {@link jsonFile}, CORS-open.
 * A plain GET body; a route answered at request time wants its own method
 * handling and caching.
 */
export function jsonResponse(body: unknown, options?: JsonFileOptions): Response {
  return new Response(jsonFile(body, options), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*'
    }
  })
}
