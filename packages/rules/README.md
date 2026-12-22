# @kithtown/rules

One package for a game's rules text: extract a private repo's PDFs, find a rule with its page, and check a site's data against the books. It holds no rules text: each site points it at its own private rules repo.

- `extractAll`, `extractPdf`: write `extracted/<book>.txt` (poppler's reading order) and `extracted/raw/<book>.txt` (content-stream order) from the PDFs, with a `<!-- page N -->` marker before each page. Needs `pdftotext`.
- `extractRules`, `manifestTargets`, `unlistedTarget`, `extractTargets`: extract as a rules repo's `manifest.json` lists its PDFs (each entry's `text` and `raw` paths; a PDF on disk it doesn't list yet goes beside its listed neighbours). It writes only those files and deletes nothing, so a transcribed errata beside them stays; a listed PDF that isn't pulled is skipped. `kithtown-rules extract --manifest` uses it; without the flag, `extractAll`.
- `buildManifest`, `manifestProblems`, `writeManifest`, `readManifestConfig`: a private rules repo's `manifest.json` and per-book contents pages (`extracted/toc/<book>.md`, the PDF's outline with pages), from the repo's `manifest.config.json`: its areas (a folder each, with a kind, whether it is current, its text and raw layer folders, whether to write contents pages, which layers it requires), hand transcripts, an edition pattern and a sources file whose fields (a `url`, a `kind`) join the entry of the same path. A binary kept outside git keeps its committed entry, so the check runs without the PDFs; one gone for good is listed under `removed`, and one moved drops its old entry once it is on disk at its new path. List a layer the extractor must write under the area's `requires`: the manifest then names its path before it exists, and `extract --manifest` writes it. `kithtown-rules manifest [repo] [--check]` runs them; `--check` names a stale manifest or contents page, a missing layer, page markers that don't match the PDF's pages, and a text with no PDF behind it. Needs `pdfinfo` and `pdftohtml` for a PDF on disk.
- `findExtractDir`: finds the extract (`$RULES_EXTRACT_DIR`, `rules/extracted`, the main checkout's, or a sibling rules repo's).
- `splitPages`, `readPages`: page number to text.
- `fold`, `joinWraps`: typography folded and line wraps joined, so a term matches across a line break.
- `findHits`, `formatHit`, `termPattern`, `snippets`: term search that cites `Book p.N`.
- `pickLatest`: which extract file is which book, latest edition first.

## The fidelity check (`@kithtown/rules/fidelity`)

A site that copies rules text word for word holds every string to the books, and records a verdict for each in a lock that holds no book text, so CI can check it without the books.

- `collectProse`: every string in the dataset, keyed `file#entity.path`, with the citations of the nearest record that has them.
- `loadLibrary`: both layers of each book's latest extract, matched to the citations it answers for.
- `verifyProse`: a verdict per string. An exact match near the cited page is `verbatim` (`elsewhere`, `other-book` when it is not where cited); a near-miss is aligned and filed as layout noise (`verbatim artefact`), one of the site's named deviations, or drift (`typo`, `spelling`, `omission`, `added-text`, `paraphrase`, `split-merged`, `no-match`). Sites add `rewrites`, `ruling`, `deviation` and `normalizeSpelling`.
- `lockFromResults`, `serializeLock`: the lock. Each entry is `"<hash> <stamp> <verdict>[ <reason>]"`; the stamp hashes the book passage, so only the books can produce it.
- `lockMismatches`: the books-side check. Re-verify, then compare: an entry whose verdict, reason or stamp differs was not written from these books.
- `runLockGate`: the CI gate. It fails on a string with no verdict for its current text, a stale or malformed entry, or a drift count off its baseline.

```ts
import { collectProse, loadLibrary, verifyProse } from '@kithtown/rules/fidelity'
```

## A PDF SRD read for its layout (`@kithtown/rules/pdf`)

`kithtown-rules extract` gives a PDF's plain text. A site whose importer needs the layout too (which words are bold, where a line sits, how big a heading is) reads the PDF with `readPdf` instead. Install the optional peer `mupdf` first: it is AGPL-3.0, the MuPDF engine PyMuPDF wraps, so its lines and boxes match a PyMuPDF script's.

- `readPdf`: each page's lines, each with its box and its runs of one font, size, weight and slant. Ligatures are spelled out, and a word a ligature broke ("Diffi culty") is joined again unless the document uses the part before the gap as a word of its own; soft hyphens are dropped. `chars` swaps a font's private-use glyphs, `skip` leaves out lines such as a running footer, and `bold`/`italic` read a font's name when its own words do not say.
- `joinLines`: one paragraph's lines to one run list, joined with a space or, after a hyphen or dash, none.
- `runsMarkdown`: runs to Markdown with `**bold**` and `*italic*`, merging neighbours of one style, nesting a shared outer style and escaping the text's own `*` and `_`.

```ts
import { joinLines, readPdf, runsMarkdown } from '@kithtown/rules/pdf'

const pages = readPdf(readFileSync('rules/srd/SRD.pdf'), {
  skip: line => line.y0 > 745
})
const markdown = runsMarkdown(joinLines(pages[0] ?? []))
```

## CLI

Once the package is a dependency of the site:

```bash
bunx kithtown-rules find ember die --dir=../example-rules/extracted
bunx kithtown-rules find ember die --rules-repo=example-rules --only=2.0,errata  # the current books
bunx kithtown-rules find ember die --rules-repo=example-rules --only=2.0 --all  # every text
bunx kithtown-rules extract rules
bunx kithtown-rules manifest --check   # in a rules repo
```

`find` prints one line per passage, `Book p.N: …snippet…`, the book being the text's path in the extract. `--only=<words>` keeps the texts whose path holds one of its comma-separated words (any case); `--all` lifts it, so a site's script narrows by default and a reader widens with one flag. `--raw` reads each text's raw (content-stream) layer where it has one, and a text with none (a transcript) as it is. A word split by a hyphen across a column break is rejoined, and text before a file's first page marker, which no reader can cite, is skipped. `--limit=N` (40; `0` for all).

```ts
import { findHits, formatHit } from '@kithtown/rules'
```

MIT. Part of [the Kith Framework](https://dev.kith.town).
