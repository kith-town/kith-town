/**
 * TypeScript types for an OpenAPI 3.1 document, as text: `paths`, `webhooks` and `components`,
 * in the shape `openapi-typescript` gave them. That tool needs TypeScript 5's compiler API and
 * is no longer updated. This writes only what Kith's own document uses and throws on the rest,
 * so a type is never quietly wrong.
 */

interface Schema {
  readonly $ref?: string
  readonly type?: string | readonly string[]
  readonly enum?: readonly unknown[]
  readonly properties?: Readonly<Record<string, Schema>>
  readonly required?: readonly string[]
  readonly additionalProperties?: boolean | Schema
  readonly items?: Schema
  readonly allOf?: readonly Schema[]
  readonly anyOf?: readonly Schema[]
  readonly oneOf?: readonly Schema[]
}
type Content = Readonly<Record<string, { readonly schema?: Schema }>>
interface Parameter {
  readonly $ref?: string
  readonly name: string
  readonly in: string
  readonly required?: boolean
  readonly schema?: Schema
}
interface Operation {
  readonly operationId?: string
  readonly parameters?: readonly Parameter[]
  readonly requestBody?: { readonly required?: boolean; readonly content?: Content }
  readonly responses?: Readonly<
    Record<string, { readonly headers?: unknown; readonly content?: Content }>
  >
}
type PathItem = Readonly<Record<string, Operation>>
export interface OpenApiDocument {
  readonly paths?: Readonly<Record<string, PathItem>>
  readonly webhooks?: Readonly<Record<string, PathItem>>
  readonly components?: Readonly<Record<string, Readonly<Record<string, Schema>>>>
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']
const PLACES = ['query', 'header', 'path', 'cookie']
const COMPONENTS = ['schemas', 'responses', 'parameters', 'requestBodies', 'headers', 'pathItems']

/** What a schema may say: the keywords typed here, and those that only narrow a value. */
const KEYWORDS: ReadonlySet<string> = new Set(
  (
    '$ref type enum properties required additionalProperties items allOf anyOf oneOf ' +
    'discriminator title description deprecated example examples format pattern ' +
    'minLength maxLength minimum maximum exclusiveMinimum exclusiveMaximum multipleOf ' +
    'minItems maxItems uniqueItems'
  ).split(' ')
)
const PRIMITIVES: Readonly<Record<string, string>> = {
  string: 'string',
  number: 'number',
  integer: 'number',
  boolean: 'boolean',
  null: 'null'
}
const EMPTY = 'Record<string, never>'

const quoted = (value: unknown): string => JSON.stringify(value)
const key = (name: string): string =>
  /^[A-Za-z_$][\w$]*$/.test(name) || /^(0|[1-9]\d*)$/.test(name) ? name : quoted(name)

/** A JSDoc comment of what the document says about a member, or nothing. */
function comment(about: object): string {
  const { title, summary, format, deprecated, description, example, examples, type, ...rest } =
    about as Readonly<Record<string, unknown>>
  const text = (value: unknown) =>
    (typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value))
      .trim()
      .replace(/\r?\n/g, '\n *     ')
  const lines = [
    ...(title ? [text(title)] : []),
    ...(summary ? [text(summary)] : []),
    ...(format ? [`Format: ${format}`] : []),
    ...(deprecated ? ['@deprecated'] : []),
    ...(description ? [`@description ${text(description)}`] : []),
    ...(example === undefined ? [] : [`@example ${text(example)}`]),
    ...(Array.isArray(examples) ? examples.map(one => `@example ${text(one)}`) : []),
    ...(rest.enum ? [`@enum {${Array.isArray(type) ? type.join('|') : (type ?? 'unknown')}}`] : [])
  ]
  const [only] = lines
  if (only === undefined) return ''
  const body =
    lines.length === 1 && !only.includes('\n') ? `* ${only} ` : `*\n * ${lines.join('\n * ')}\n `
  return `/*${body.replaceAll('*/', '*\\/')}*/\n`
}

const member = (name: string, type: string, optional = false, about: object = {}): string =>
  `${comment(about)}${key(name)}${optional ? '?' : ''}: ${type};`
const literal = (members: readonly string[]): string =>
  `{\n${members.join('\n').replace(/^/gm, '    ')}\n}`

/** A type, and what joins its parts, for the brackets it needs inside another. */
interface Type {
  readonly text: string
  readonly join?: '|' | '&'
}

function joined(join: '|' | '&', types: readonly Type[]): Type {
  const [first] = types
  if (!first) throw new Error('a union or an intersection of nothing')
  if (types.length === 1) return first
  const texts = types.map(type =>
    join === '&' && type.join === '|' ? `(${type.text})` : type.text
  )
  return { text: [...new Set(texts)].join(` ${join} `), join }
}

function reference(ref: string): Type {
  const parts = /^#\/components\/schemas\/([^/~%]+)$/.exec(ref)
  if (!parts) throw new Error(`a reference to something other than a schema: ${ref}`)
  return { text: `components["schemas"][${quoted(parts[1])}]` }
}

function objectType(schema: Schema): Type | undefined {
  const { properties = {}, required = [], additionalProperties: extra } = schema
  const members = Object.entries(properties).map(([name, property]) =>
    member(name, schemaType(property).text, !required.includes(name), property)
  )
  const parts: Type[] = members.length ? [{ text: literal(members) }] : []
  if (extra) {
    const of = extra === true || !Object.keys(extra).length ? 'unknown' : schemaType(extra).text
    parts.push({ text: literal([`[key: string]: ${of};`]) })
  }
  return parts.length ? joined('&', parts) : undefined
}

function arrayType(items: Schema | undefined): Type {
  const of = items ? schemaType(items) : { text: 'unknown' }
  return { text: `${of.join ? `(${of.text})` : of.text}[]` }
}

function schemaType(schema: Schema): Type {
  const unknown = Object.keys(schema).find(keyword => !KEYWORDS.has(keyword))
  if (unknown) throw new Error(`a schema keyword this doesn't type yet: ${unknown}`)
  if (schema.$ref) return reference(schema.$ref)
  const { type, allOf, anyOf, oneOf } = schema
  if (schema.enum) {
    const values = schema.enum.map(value => ({ text: quoted(value) }))
    return joined('|', type?.includes('null') ? [...values, { text: 'null' }] : values)
  }
  if (allOf && schema.required)
    throw new Error("a `required` beside an `allOf` this doesn't type yet")

  let own: Type | undefined
  if (typeof type === 'object') {
    // Each type takes the keywords that are about it; the compositions apply once, below.
    const { allOf: _all, anyOf: _any, oneOf: _one, ...plain } = schema
    own = joined(
      '|',
      type.map(one => schemaType({ ...plain, type: one }))
    )
  } else if (type === 'array') own = arrayType(schema.items)
  else if (type && type !== 'object') {
    const primitive = PRIMITIVES[type]
    if (!primitive) throw new Error(`a type this doesn't know: ${type}`)
    own = { text: primitive }
  } else own = objectType(schema)

  const parts = [...(own ? [own] : []), ...(allOf ?? []).map(schemaType)]
  for (const choice of [anyOf, oneOf])
    if (choice) {
      if (own) throw new Error("an `anyOf` or `oneOf` beside a type this doesn't type yet")
      parts.push(joined('|', choice.map(schemaType)))
    }
  if (parts.length) return joined('&', parts)
  return { text: type ? EMPTY : 'unknown' }
}

const contentType = (content: Content): string =>
  literal(
    Object.entries(content).map(([kind, { schema }]) =>
      member(kind, schema ? schemaType(schema).text : 'unknown')
    )
  )

function parametersType(parameters: readonly Parameter[]): string {
  return literal(
    PLACES.map(place => {
      const here = parameters.filter(parameter => parameter.in === place)
      if (!here.length) return member(place, 'never', true)
      const optional = (one: Parameter) => place !== 'path' && !one.required
      const members = here.map(one =>
        member(one.name, one.schema ? schemaType(one.schema).text : 'unknown', optional(one), one)
      )
      return member(place, literal(members), here.every(optional))
    })
  )
}

function operationType({ operationId, parameters = [], requestBody, responses = {} }: Operation) {
  if (operationId) throw new Error(`an operationId this doesn't type yet: ${operationId}`)
  if (parameters.some(parameter => parameter.$ref))
    throw new Error("a shared parameter this doesn't type yet")
  const answers = Object.entries(responses).map(([status, response]) => {
    if (response.headers) throw new Error("response headers this doesn't type yet")
    const { content } = response
    const type = literal([
      member('headers', literal(['[name: string]: unknown;'])),
      content ? member('content', contentType(content)) : member('content', 'never', true)
    ])
    return member(status, type, false, response)
  })
  return literal([
    member('parameters', parametersType(parameters)),
    requestBody
      ? member(
          'requestBody',
          literal([member('content', contentType(requestBody.content ?? {}))]),
          !requestBody.required,
          requestBody
        )
      : member('requestBody', 'never', true),
    member('responses', literal(answers))
  ])
}

function pathsType(paths: Readonly<Record<string, PathItem>>): string {
  return literal(
    Object.entries(paths).map(([path, item]) => {
      const other = Object.keys(item).find(name => !METHODS.includes(name))
      if (other) throw new Error(`${path}: a path item's ${other}, which this doesn't type yet`)
      return member(
        path,
        literal([
          member('parameters', parametersType([])),
          ...METHODS.map(method => {
            const operation = item[method]
            if (!operation) return member(method, 'never', true)
            return member(method, operationType(operation), false, operation)
          })
        ])
      )
    })
  )
}

function componentsType(components: NonNullable<OpenApiDocument['components']>): string {
  return literal(
    COMPONENTS.map(kind => {
      const entries = Object.entries(components[kind] ?? {})
      if (!entries.length) return member(kind, 'never')
      if (kind !== 'schemas') throw new Error(`shared ${kind}, which this doesn't type yet`)
      return member(
        kind,
        literal(
          entries.map(([name, schema]) => member(name, schemaType(schema).text, false, schema))
        )
      )
    })
  )
}

/** The document's types, one `export type` each for its paths, webhooks and components. */
export function openApiTypes({
  paths = {},
  webhooks = {},
  components = {}
}: OpenApiDocument): string {
  const roots = {
    paths: Object.keys(paths).length ? pathsType(paths) : EMPTY,
    webhooks: Object.keys(webhooks).length ? pathsType(webhooks) : EMPTY,
    components: componentsType(components),
    $defs: EMPTY,
    operations: EMPTY
  }
  return Object.entries(roots)
    .map(([name, type]) => `export type ${name} = ${type};\n`)
    .join('')
}
