import { describe, expect, it } from 'vitest'
import { openApiTypes } from '../scripts/openapi-types.ts'

/** One schema's type, as the generator writes it. */
function typeOf(schema: object): string {
  const [, type] =
    /schemas: \{\n {8}One: ([\s\S]*);\n {4}\};\n {4}responses/.exec(
      openApiTypes({ components: { schemas: { One: schema } } })
    ) ?? []
  if (!type) throw new Error('no type')
  return type
}

const text = { type: 'string' }
const id = { type: 'object', properties: { id: text }, required: ['id'] }

describe('openApiTypes', () => {
  it('puts a union in brackets inside an array and an intersection', () => {
    expect(typeOf({ type: 'array', items: { type: ['string', 'null'] } })).toBe('(string | null)[]')
    expect(
      typeOf({ allOf: [{ anyOf: [text, { type: 'null' }] }, { $ref: '#/components/schemas/One' }] })
    ).toBe('(string | null) & components["schemas"]["One"]')
  })

  it('keeps an object nullable and marks what may be left out', () => {
    const type = typeOf({ ...id, type: ['object', 'null'], properties: { id: text, 'a-b': text } })
    expect(type).toMatch(/^\{\s+id: string;\s+"a-b"\?: string;\s+\} \| null$/)
  })

  it('refuses what it has no type for, rather than guess', () => {
    expect(() => typeOf({ const: 'a' })).toThrow('const')
    expect(() => typeOf({ ...id, anyOf: [id] })).toThrow('anyOf')
    expect(() => typeOf({ type: 'file' })).toThrow('file')
  })
})
