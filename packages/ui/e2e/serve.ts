/**
 * Serves the specimen page (`e2e/page.ts`): every element, bundled from `src/`,
 * and the kit's stylesheets.
 *
 *   bun e2e/serve.ts 4421   # then window.specimens in the browser's console
 */
import { file } from 'bun'
import { basename, join } from 'node:path'
import elements from '../elements.json'

const root = join(import.meta.dir, '..')
const port = Number(process.argv[2] ?? 4421)

const built = await Bun.build({
  entrypoints: [
    ...elements.map(({ module }) => join(root, 'src', `${module}.ts`)),
    join(root, 'e2e/page.ts')
  ],
  target: 'browser',
  splitting: true,
  naming: '[name]-[hash].[ext]'
})
const scripts = new Map(built.outputs.map(output => [`/js/${basename(output.path)}`, output]))
const entries = [...scripts].filter(([, output]) => output.kind === 'entry-point')

/** The kit's looks a site links itself: what `native` elements and the sign-in wear. */
const SHEETS = ['button', 'choice', 'field', 'page', 'sign-in']

/** In the page, not linked: a `<style>` turns on at once, where a link would load again. */
const themes = await Promise.all(
  ['sage', 'lantern'].map(
    async name =>
      `<style data-theme="${name}">${await file(join(root, 'themes', `${name}.css`)).text()}</style>`
  )
)

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Kit elements</title>
    <link rel="icon" href="data:," />
    ${SHEETS.map(name => `<link rel="stylesheet" href="/css/${name}.css" />`).join('\n    ')}
    ${themes.join('\n    ')}
    <style>
      /* A theme's texture is a gradient, and axe cannot judge contrast over an
         image: it would pass over the text instead of testing it. */
      :root, [data-st-mode] { --st-texture: none !important; }
      body {
        margin: 0;
        background: var(--st-ground, #fbfbf8);
        color: var(--st-ink, #1b1f1a);
        font-family: system-ui, sans-serif;
      }
    </style>
  </head>
  <body>
    ${entries.map(([path]) => `<script type="module" src="${path}"></script>`).join('\n    ')}
  </body>
</html>`

Bun.serve({
  port,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname === '/')
      return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    const script = scripts.get(pathname)
    if (script !== undefined)
      return new Response(script, { headers: { 'content-type': 'text/javascript' } })
    if (/^\/css\/(?:[\w-]+\.css|fonts\/[\w-]+\.woff2)$/.test(pathname)) {
      const sheet = file(join(root, pathname))
      if (await sheet.exists()) return new Response(sheet)
    }
    return new Response('Not found', { status: 404 })
  }
})
