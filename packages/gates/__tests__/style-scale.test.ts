import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { styleScale } from '../src/index'
import type { StyleScaleOptions } from '../src/index'
import { scaleProblems } from '../src/style-scale'

const TEXT = { tokens: ['--fs-note', '--fs-text'] }

/** The lines `css` breaks `scale` on. */
const lines = (
  css: string,
  scale: Pick<StyleScaleOptions, 'text' | 'spacing' | 'corners'>,
  path = 'a.css'
): number[] =>
  scaleProblems(new Map([[path, css]]), scale).map(problem => Number(problem.split(':')[1]))

describe('text', () => {
  test('a token of the scale passes, in font-size and in the shorthand', () => {
    const css = `a { font-size: var(--fs-note); }
b { font: 700 var(--fs-text) / 1.2 var(--font-body); }
c { font: 700 var(--fs-text, 1rem)/1.2 'A Face', serif !important; }
d { font: inherit; font-size: inherit }
e { font: 600 var(--fs-note) var(--font-body) }`
    expect(lines(css, { text: TEXT })).toEqual([])
  })

  test('a size of its own is named with its line, and so is a token that is not a step', () => {
    const css = `/* font-size: 9px; */
a { color: red;
  font-size: 0.8rem; }
@media (max-width: 40rem) { b { font: 700 13px / 1 x; } }
c { font-size: clamp(1rem, 2vw, 2rem) }
d { font: 700 var(--fs-txt) / 1.2 var(--font-body) }
e { font: bold small serif }
f { background: url(data:image/svg+xml;font-size:9px); font-size: var(--fs-note) }
g { font-size: 1em }
h { font: 700 var(--huge) serif }
i { font: var(--whole) }`
    expect(lines(css, { text: TEXT })).toEqual([3, 4, 5, 6, 7, 9, 10])
  })

  test('print has sizes of its own, and a size allowed by value passes', () => {
    const css = `@media print { a { font-size: 7pt; } }
@media not print { a { font-size: 7pt; } }
b { font-size: max(16px, var(--fs-text)) }`
    const text = { ...TEXT, values: ['max(16px, var(--fs-text))'] }
    expect(lines(css, { text })).toEqual([2])
  })
})

test('spacing is held in pixels, either side of zero; what is measured off the text or window is not', () => {
  const css = `a { gap: 8px 0; margin: -0.5rem auto 0 5% }
b { padding-inline: 7px }
c { margin: var(--room) 2em 3vw; row-gap: 1rem }
d { padding: calc(var(--room) - 28px); scroll-margin: 5px }`
  expect(lines(css, { spacing: { values: ['8px', '1rem'] } })).toEqual([2, 4])
})

test('every corner is a step, and a shorthand is read whole', () => {
  const css = `a { border-radius: var(--r) var(--r) 0 0 }
b { border-radius: var(--r) 5px }
c { border-start-start-radius: 9px }
d { border-radius: 50% / var(--r) }`
  expect(lines(css, { corners: { tokens: ['--r'], values: ['50%'] } })).toEqual([2, 3])
})

test('a component is read by its style blocks, and by the sizes written out in style={{ }}', () => {
  const astro = `---
const css = 'a { font-size: 9px }'
---
<p style={{ fontSize: '9px' }}>font-size: 9px;</p>
<style>
  a { font-size: 9px }
</style>`
  expect(lines(astro, { text: TEXT }, 'a.astro').toSorted()).toEqual([4, 6])
  const tsx = `const a = <p style={{ color: 'red', fontSize: 12 }} />
const b = <p style={{ fontSize: 'var(--fs-note)', fontWeight: 600 }} />
const c = <p style={{ ...more, fontSize: size, marginTop: 7 }} />
const d = <p style={{
  marginTop: 0,
  gap: '7px'
}} />`
  expect(lines(tsx, { text: TEXT, spacing: { values: ['8px'] } }, 'a.tsx')).toEqual([1, 3, 6])
})

test('a zero is a step however it is written', () => {
  const scale = { corners: { tokens: ['--r'] }, text: TEXT }
  expect(lines('a { border-radius: 0px }', scale)).toEqual([])
  expect(lines('<p style={{ borderRadius: 0, fontSize: 0 }} />', scale, 'a.tsx')).toEqual([])
})

test('an exception covers its rule and what is in it, and fails once it excuses nothing', () => {
  const files = new Map([
    ['a.css', '.seal { text { font-size: 15px } } .b\n  .c { font-size: 1px }']
  ])
  const except = [
    { selector: /^\.seal\b/, why: 'in the drawing’s own units' },
    { selector: '.b .c', why: 'a dot' }
  ]
  expect(scaleProblems(files, { text: { ...TEXT, except } })).toEqual([])
  const idle = [...except, { selector: '.gone', why: 'it left' }]
  expect(scaleProblems(files, { text: { ...TEXT, except: idle } })).toEqual([
    'the text exception .gone excuses nothing now: delete it'
  ])
})

test('the gate fails on a stray size, and when it scanned too little', async () => {
  const root = mkdtempSync(join(tmpdir(), 'style-scale-'))
  writeFileSync(join(root, 'a.css'), 'a { font-size: 9px }')
  const out: string[] = []
  const context = { root, log: (l: string) => out.push(l), error: (l: string) => out.push(l) }
  const gate = (floor: number) =>
    styleScale({ text: TEXT, floor, profiles: ['full'], paths: () => ['a.css'] })
  expect(await gate(1).run?.(context)).toBe(1)
  expect(out.join('\n')).toContain('a.css:1: font-size: 9px is not on the text scale')
  expect(() => gate(2).run?.(context)).toThrow('expected at least 2')
})
