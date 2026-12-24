import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LANTERN, lanternCss } from '../src/internal/lantern-roles'

test('themes/lantern.css is written from src/internal/lantern-roles.ts (bun scripts/lantern-css.ts)', () => {
  const committed = readFileSync(join(import.meta.dir, '../themes/lantern.css'), 'utf8')
  expect(committed).toBe(lanternCss())
})

test('dark and light set the same roles', () => {
  expect(Object.keys(LANTERN.light).sort()).toEqual(Object.keys(LANTERN.dark).sort())
})

test('the css sets every kit colour role in each mode', () => {
  const css = lanternCss()
  for (const role of ['--st-ground', '--st-brand', '--st-ink-muted', '--st-on-danger'])
    expect(css.split(`${role}:`).length - 1).toBe(3)
})
