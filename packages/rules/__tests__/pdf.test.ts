import { describe, expect, test } from 'bun:test'
import * as mupdf from 'mupdf'
import { joinLines, type PdfRun, readPdf, runsMarkdown } from '../src/pdf'

/** An invented game's page as a PDF, laid out by MuPDF from HTML. */
function pdfOf(html: string): Uint8Array {
  const doc = mupdf.Document.openDocument(new TextEncoder().encode(html), 'text/html')
  const out = new mupdf.Buffer()
  const writer = new mupdf.DocumentWriter(out, 'pdf', '')
  for (let n = 0; n < doc.countPages(); n++) {
    const page = doc.loadPage(n)
    const device = writer.beginPage(page.getBounds())
    page.run(device, mupdf.Matrix.identity)
    writer.endPage()
  }
  writer.close()
  // a copy: asUint8Array is a view of MuPDF's memory, which goes stale once the buffer is
  // freed or the heap grows, and later reads then see a broken PDF
  return out.asUint8Array().slice()
}

const PAGE = pdfOf(
  '<html><body style="font-family:serif">' +
    '<h1 style="font-family:sans-serif">Ember Trail</h1>' +
    '<p>The <b>fire</b> burns <i>brightly</i>. <b><i>Kindle:</i></b> spend one spark.</p>' +
    '<p>Turn oﬀ the lamp, then oﬀ the stove, then turn it oﬀ.</p>' +
    '<p>Check the Diﬃ culty → twice. The Diﬃ culty holds.</p>' +
    '<p>Page 7</p>' +
    '</body></html>'
)

const run = (text: string, bold = false, italic = false): PdfRun => ({
  text,
  font: 'Invented',
  size: 10,
  bold,
  italic
})

/** A line's text, its runs joined. */
const lineText = (line: { readonly runs: readonly PdfRun[] }): string =>
  line.runs.map(run => run.text).join('')

describe('readPdf', () => {
  const [lines = []] = readPdf(PAGE)

  test('reads each line with its page, box and styled runs', () => {
    const head = lines[0]
    expect(head && lineText(head)).toBe('Ember Trail')
    expect(head?.page).toBe(1)
    expect(head?.runs[0]).toMatchObject({ bold: true, italic: false, size: 22 })
    expect((head?.y0 ?? 0) < (lines[1]?.y0 ?? 0)).toBe(true)
    const body = lines[1]?.runs.map(r => [r.text, r.bold, r.italic])
    expect(body).toContainEqual(['fire', true, false])
    expect(body).toContainEqual(['brightly', false, true])
    expect(body).toContainEqual(['Kindle:', true, true])
  })

  test('spells ligatures out, joining a word a ligature broke but not two words', () => {
    const text = lines.map(lineText)
    expect(text).toContain('Turn off the lamp, then off the stove, then turn it off.')
    expect(text).toContain('Check the Difficulty → twice. The Difficulty holds.')
  })

  test('swaps glyphs it is given and leaves out lines it is told to', () => {
    const [read = []] = readPdf(PAGE, {
      chars: { 8594: '->' },
      skip: l => /^Page \d+$/.test(lineText(l))
    })
    const text = read.map(lineText)
    expect(text).toContain('Check the Difficulty -> twice. The Difficulty holds.')
    expect(text).not.toContain('Page 7')
    expect(lines.map(lineText)).toContain('Page 7')
  })

  test('takes a site’s own reading of weight and slant', () => {
    const [read = []] = readPdf(PAGE, { bold: () => false, italic: f => f.includes('Bold') })
    expect(read[0]?.runs[0]).toMatchObject({ bold: false, italic: true })
  })

  test('the runs make Markdown', () => {
    const para = lines[1]
    expect(para && runsMarkdown(para.runs)).toBe(
      'The **fire** burns *brightly*. ***Kindle:*** spend one spark.'
    )
  })
})

describe('joinLines', () => {
  const line = (runs: PdfRun[]) => ({ page: 1, x0: 0, y0: 0, x1: 1, y1: 1, runs })

  test('joins lines with a space, or none after a hyphen or dash', () => {
    const runs = joinLines([line([run('a long')]), line([run('trail, half-')]), line([run('way')])])
    expect(runs.map(r => r.text).join('')).toBe('a long trail, half-way')
  })

  test('keeps the space after a dash set with spaces', () => {
    const runs = joinLines([line([run('the fire burns – ')]), line([run('then it dies')])])
    expect(runs.map(r => r.text).join('')).toBe('the fire burns – then it dies')
  })

  test('leaves the lines it read untouched', () => {
    const first = line([run('one')])
    joinLines([first, line([run('two')])])
    expect(first.runs[0]?.text).toBe('one')
  })
})

describe('runsMarkdown', () => {
  test('merges neighbours of one style and nests a shared outer style', () => {
    expect(
      runsMarkdown([run('a ', false, true), run('b', true, true), run(' c', false, true)])
    ).toBe('*a **b** c*')
    expect(runsMarkdown([run('one', true), run(' '), run('two', true)])).toBe('**one two**')
  })

  test('keeps marks off bare punctuation and spaces a styled sentence from the next', () => {
    expect(runsMarkdown([run('Spend a spark'), run('.', true)])).toBe('Spend a spark.')
    expect(runsMarkdown([run('Ember.', true), run('Then rest.')])).toBe('**Ember.** Then rest.')
  })

  test('keeps outer whitespace outside the marks and folds runs of spaces', () => {
    expect(runsMarkdown([run('a'), run('  bold  ', true), run('b')])).toBe('a **bold** b')
  })
})

describe('runsMarkdown on awkward text', () => {
  test('leaves edge punctuation outside a mark that a word stands beside', () => {
    expect(runsMarkdown([run('see'), run('(Fire)', true), run('now')])).toBe('see(**Fire**)now')
    expect(runsMarkdown([run('see '), run('(Fire)', true), run(' now')])).toBe('see **(Fire)** now')
  })

  test('escapes the text’s own Markdown characters', () => {
    expect(
      runsMarkdown([run('Damage* applies to '), run('Fire', true), run(' and snake_case')])
    ).toBe('Damage\\* applies to **Fire** and snake\\_case')
  })
})

describe('runsMarkdown where styles meet', () => {
  test('nests a bold-italic run inside the bold one after it', () => {
    expect(runsMarkdown([run('Fire', true, true), run('brand', true)])).toBe('***Fire*brand**')
  })
})
