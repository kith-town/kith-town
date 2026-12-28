# kithtown/astro

The Astro integration for an SRD site. One line in `astro.config` wires what every SRD site otherwise writes by hand, from the site's own game config, data and drawer. No game text lives here.

```ts
// astro.config.ts
import kithtown from 'kithtown/astro'
import { defineConfig } from 'astro/config'
import { game } from './src/game' // defineGame() from kithtown

export default defineConfig({
  integrations: [
    kithtown({
      game,
      info: { api: { version: 1, path: '/api/v1' } },
      llms: { title: 'Lantern Hollow', summary: 'An invented game.', sections: [] },
      files: () => apiFiles(), // [path, body] pairs: the dataset API, say
      previews: { list: () => previews(), render: preview => drawPng(preview) },
      redirects: { '/old-spells/': '/spells/' },
      sitemap: { exclude: ['/search', '/embed/*'] },
      refuse: { head: { require: ['title', 'description', 'canonical', 'og:image'] } }
    })
  ]
})
```

A site that serves no `/api/info.json` (`info: false`) may pass `game: { name, site }` in place of the whole config.

What it does:

- **Files beside the pages.** `/api/info.json` (from the game config, through `kithtown/api`), `/llms.txt`, and every `[path, body]` that `files` yields are written into the build and answered by the dev server. A path listed twice, one that would replace a page or a `public/` file, or one that would hide an exact server route refuses the build. `/api/info.json` is meant to be read from other origins: the dev server sends it CORS-open, and in production the host adds the header (a `_headers` line on Cloudflare: `/api/info.json` then `  Access-Control-Allow-Origin: *`).
- **Link previews.** `previews.list()` names each image's path and what it shows; `previews.render()` draws it (Satori and resvg, say). The build draws them a few at a time (`concurrency`, default 8); the dev server draws one on request.
  `kithtown/astro/og` draws them ahead, in Node, so no Worker ever runs Satori: the kit does the drawing, the site supplies its look.

  ```ts
  import { h, packageFile, previewRenderer } from 'kithtown/astro/og'

  const font = (file: string) => packageFile(`@fontsource/montserrat/files/${file}`, import.meta.url)

  kithtown({
    previews: {
      list: () => previews(), // [path, what it shows] pairs
      render: previewRenderer({
        fonts: () => [{ name: 'Montserrat', data: font('montserrat-latin-700-normal.woff'), weight: 700 }],
        draw: p => h('div', { display: 'flex', width: '100%', height: '100%', fontFamily: 'Montserrat' }, p.title)
      })
    }
  })
  ```

  `draw` returns a tree of `h()` and `img()` elements (or React elements), styled inline as Satori reads CSS: flexbox, no classes. Images go in as data URIs (`dataUri`, `packageFile`); `tint` fills a mask image with one colour, as CSS `mask` does on the page. Every image is 1200 by 630 (`PREVIEW_WIDTH`, `PREVIEW_HEIGHT`) unless the template sets `width` and `height`. The site adds `satori` and `@resvg/resvg-js` to its devDependencies.

  A look that a text layout engine can't draw (textures, cut-outs, the page's own components) is photographed instead: `pageShots({ list, browser, path, ready, redraw })` opens the site's own page that draws each preview, in a browser the site starts (`browser: () => chromium.launch()`), and keeps its top-left 1200 by 630. The build serves its own output on a local port while it draws (a renderer sets `pages: true` for that, and `render` is told the site's root URL, Astro's `base` included); the dev server answers the same pages. With `redraw`, `ready` is required: a selector only the redrawn preview matches. The page must be prerendered (the build serves only its static output), and `path` names each preview by query, never by `#fragment`. `redraw` is a script that swaps an open page to the next preview without loading it again, so a page with heavy data loads once per lane. A preview that never gets ready is drawn again on a newly loaded page (`retries`, default 1); a page that answers an error is not. The browser closes when the build has drawn them all.
- **Sitemap.** Astro's own (`@astrojs/sitemap`, so don't add it again), keeping out `/404`, `/500`, `/offline`, the routes in `exclude` (exact, or a prefix ending `/*`), and anything with a file extension. `lastmod` and `customSitemaps` pass through. `sitemap: false` writes none.
  Pages a server answers (an app's public pages) get their own urlset from `kithtown/astro/urlset` (`urlsetXml`, pure, for a Worker), in the build's shape, listed through `customSitemaps`.
- **Redirects.** Merged into Astro's `redirects`, after a check: a source is a path, a destination is a path or an http(s) URL, none goes to itself or to another redirect (a chain), and, after the build, each one on the site lands on a page it serves. Redirects already in `astro.config` are checked with them.
- **Baseline headers.** `headers: true` puts the family's baseline (HSTS, `nosniff`, `X-Frame-Options: DENY`, the referrer policy and a camera/microphone/geolocation-off permissions policy) in front of the site's own `_headers`, under `/*`. The site's CSP stays its own, in its `_headers`. A header the site's own `/*` rule sets is left to the site; a narrower rule that sets a baseline header gets a `! Name` line first, so its value replaces the baseline's instead of joining it. `headers: { 'Permissions-Policy': false }` leaves one out, a string replaces one. A build that isn't Astro's calls `withBaseline(text)` from `kithtown/astro/headers`. Off by default.
- **A strict CSP.** `csp: { hashInlineScripts: true }` hashes every executable inline script the rendered pages carry (Astro's island runtime and directives, a speculation-rules block; JSON and JSON-LD are data and skipped) into the `script-src` (and `script-src-elem`) of each CSP in the build's `_headers`, report-only ones too, so the policy needs no `'unsafe-inline'` and an inline script the build did not write is blocked. Only the pages Astro rendered are read: a `public/` page loads its script by URL. A `_headers` with no `script-src`, one that keeps `'unsafe-inline'` (a browser ignores it once a hash is listed), or more than 12 distinct inline scripts, refuses the build: a page's own script loads by URL. A line over Cloudflare's 2,000 characters with the hashes refuses it too. The hashes are taken in kithtown()'s own build step, so list any integration that rewrites the built HTML (a compressor, a critical-CSS inliner) before kithtown(). `executableInlineScripts`, `scriptHash` and `withScriptHashes` do the same for another build. Off by default.
- **Build refusals.** After the build, over the HTML that would deploy: the home page exists and is styled (`home: { script: true }` also wants a module script), with `notFound: true` the build has a 404 page (`404.html`, prerendered: the file the asset server and `notFoundPage` serve; off by default), every page has the head fields in `head.require` (default a title; `head.ignore` skips route prefixes; `head.unique` also refuses two pages with one title or description, but for the prefixes in its `allow`), every same-site `href`, `src`, `srcset` and `poster` URL reaches a built file, a redirect (Astro's, or a line of a `_redirects` file in the build), an on-demand route or a prefix in `deadLinks.allow`, and no link names a UUID where a slug belongs. A site whose server has a catch-all route (a Worker's miss handler), or an app shell that answers every path under its root, passes `deadLinks.onDemand`: a function that says which paths the server really answers, used in place of the on-demand routes' patterns. `refuse.ignore` names route prefixes whose pages no check reads (pages a script moves to another host, whose links reach that host's files); links to them are still checked, and the sitemap still lists them unless `sitemap.exclude` names them too. Each is on by default; turn one off with `false`, or all with `refuse: false`. A refused build throws `BuildRefusal` with every problem found.
- **Site.** Astro's `site` defaults to the game config's `site`; a different one logs a warning.
- **A hand-kept llms.txt.** A tool's docs, say (`game: { name, site }`, `info: false`): `llms` takes the site's hand-kept file as text, and `llms: { text, pages: 'Documentation Pages' }` lists every URL the sitemap lists after it, in the sitemap's order, one a line (the build only; the dev server serves the text alone; it needs the sitemap). Where another integration also writes `/llms.txt` (starlight-page-actions does, when it has a `baseUrl`), pass `replaces: ['/llms.txt']`: the integration writes it again after every other integration has run, wherever kithtown() is listed. Without that the build refuses the clash, whichever writes first, and a page or a `public/` file is never replaced. Every llms.txt it writes, a hand-kept one too, ends with `kithtown/api`'s `AGENT_USE` section (read, never operate), after the listed pages. A site outside the game-site family that invites agents in (RANDSUM's docs, whose dice API and MCP server are for them) passes `llms: { text, pages, agentUse: false }` to leave the rule out and keep its own guidance; game sites never do. With Starlight, list kithtown() before starlight(), or Starlight adds a sitemap of its own.

## Page heads

`kithtown/astro/head-tags` writes the parts of a page's head that need care; the title, description, canonical and Open Graph tags are the site's own layout's. `componentEmbedScript(json)` adds the card Discord draws when the page's link is pasted, built with `kithtown/bot/components`. `breadcrumbList(site, crumbs)` is the page's trail as schema.org data, every address absolute. `speculationRulesScript({ exclude, prefetchOnly, prerender })` writes the browser-native rules that prefetch and prerender a same-site link as the reader reaches for it (`speculationRules` is the same as data). An app's pages, whose script signs in, go in `prefetchOnly`: fetched ahead, never drawn before the click. Exclude any path that starts work when it is asked for (`/auth/*`, `/api/*`). Every script is escaped so no value can close it.

```astro
---
import { speculationRulesScript } from 'kithtown/astro/head-tags'
const rules = speculationRulesScript({ exclude: ['/app/*', '/api/*'] })
---
<head>
  <title>Lantern light</title>
  <Fragment set:html={rules} />
</head>
```

## Changelog

`kithtown/astro/changelog` turns `main`'s history into a changelog at build time, so a player who visits once a session can see what moved. `readChangelog(cwd, { scopes, repo })` keeps the `feat`, `fix` and `perf` squash titles under the site's own scopes, one entry a day, newest first, each pull request linked. `changelogItemHtml` renders one item's links. A build with no history gets an empty list, never an error, so clone with full history (`fetch-depth: 0`) where the page matters.

`readReleaseNotes(cwd, { scopes })` reads words written for players instead: each `Release note:` line in a change's commit message, as `Release note (improved): The agenda has one line a session.` The kind is `new`, `improved` or `fixed`, or follows from the title's type. Changes from before the site's first note keep their titles, or are left out with `titles: false`; after it, a change without one isn't told. `words` rewords a note already merged, or leaves it out.

## Service worker

`kithtown/astro/sw` is a site's offline worker. `serviceWorkerSource({ site, config, strategyFor })` is the text of `/sw.js`: serve it from a pre-rendered route with a new `config.version` each build. Pages come from the network first; offline (or after `pageTimeout` on a stalled connection) the page as last seen, then an app's one page (`apps`), then `offline`. Hashed `/_astro/` files come from the cache first, data from the cache with a fresh copy fetched behind it. Install fetches `shell` and every hashed file its pages name; every cache is named for `prefix`, and only those are touched. The site's `strategyFor` says which of those a request gets (`bypass` leaves it to the browser: sign-in, an account's API, writes); it must be self-contained, as it is written into the worker as source. A page can post `{ type: 'warm', page, urls }` to keep the page that registered the worker.

```ts
// src/pages/sw.js.ts
import { serviceWorkerSource } from 'kithtown/astro/sw'
export const GET = () =>
  new Response(serviceWorkerSource({ site: 'Lantern Hollow', config: { prefix: 'lh', version: BUILD, shell: ['/', '/offline/'], offline: '/offline/', apps: [], maxPages: 400, maxAssets: 250, maxData: 150, pageTimeout: 4000, installTimeout: 15000 }, strategyFor }), { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } })
```

A site whose hashed files are not in `/_astro/` (Astro's `build.assets`) names the folder in `config.assets` (`'/assets/'`), and passes the same to `precacheFiles(dir, { assets })`.

A site whose apps are one single-page app booted by one page (`/build/` serving `/build/…` and `/campaigns/…`) lists the roots in `apps` and names that page in `config.appShell` (one of `shell`). An app's addresses then come from the network with no time limit and, offline, get this build's copy of that page; no copy of an app page is kept from a visit, since one from an earlier build can name files this build no longer holds.

An app that must open offline in every part, not only the parts its pages name, lists its build's hashed files in `config.precache`: `precacheFiles(dir)` reads them from the built site, so write `/sw.js` from an `astro:build:done` hook instead of a route. Every listed file is fetched on install (one missing fails it), kept in a cache of that build's own, and dropped whole when a newer build takes over; a file a page loads is also kept with the other hashed files, so set `maxAssets` above the number of chunks an app session loads. The default list is the hashed scripts and styles and the Latin WOFF2 fonts. As with Workbox, a device that cannot store the whole list (storage full) keeps the build it has until it can.

`config.holdWhile` (say `['/build/']`) keeps a new build's worker waiting while a tab is open in one of those apps, so a long session never loses the chunks it has not loaded yet. The page lets it go by posting `{ type: 'skip-waiting' }` as it is actually unloaded (`pagehide` that is not `persisted`, never on a route change inside the app or a click that may not navigate). Post it from every page: the worker takes it from an app tab at once (that session is moving on; another app tab open at the same time recovers like any page a deploy left behind), and from any other page once no app tab is open. Until then, or until every tab closes, the old build's worker keeps serving.

```ts
// on every page
const registration = await navigator.serviceWorker.getRegistration()
addEventListener('pagehide', event => {
  // Not when the page only goes into the back/forward cache: Back would restore it, old build and all.
  if (!event.persisted) registration?.waiting?.postMessage({ type: 'skip-waiting' })
})
```

The checks are exported on their own too (`refusals`, `deadLinks`, `uuidLinks`, `readBuild`, `redirectsFile`, `sitemapFilter`), for a site that runs them from its own gates.

MIT. Part of [the Kith Framework](https://dev.kith.town).
