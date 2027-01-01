import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { robotsTxt } from '@kithtown/api'
import { readReleaseNotes } from '@kithtown/astro/changelog'
import { urlsetXml } from '@kithtown/astro/urlset'
import { loadAbout } from '@kithtown/core'
import { howToIndexHtml, howToTopicHtml } from '@kithtown/core/how-to'
import { themeHeadScript } from '@kithtown/ui/theme-toggle'
import { firstLoadHeadScript } from '@kithtown/worker/errors/browser'
import type { Plugin } from 'vite'
import { HOW_TO } from '../src/how-to.ts'
import { PAGES_WITH_A_FILE } from '../src/site-pages.ts'
import { noteWords } from './release-words.ts'
import { MODE } from './src/mode-options.ts'

/**
 * What's new (`/changelog`): the `Release note:` lines of Kith's changes on main, some reworded since
 * (release-words.ts), a day at a time, read from git at build and shipped as
 * `/release-notes.json` (the deploy checks out the whole history for it).
 */
function changelog(): Plugin {
  const read = () =>
    JSON.stringify(
      readReleaseNotes(fileURLToPath(new URL('.', import.meta.url)), {
        scopes: ['kith'],
        titles: false,
        words: noteWords
      }).slice(0, 60)
    )
  return {
    name: 'kith-changelog',
    configureServer(server) {
      server.middlewares.use('/release-notes.json', (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.end(read())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'release-notes.json', source: read() })
    }
  }
}

/**
 * About (`/about`): Jrvs's one "About the dev" bio, read at build from
 * alxjrvs/about by the kit's loadAbout (its own copy when offline) and
 * shipped as `/about.json`, heading and paragraphs of text and link runs.
 */
function about(): Plugin {
  const read = async () => {
    const { heading, paragraphs } = await loadAbout()
    return JSON.stringify({ heading, paragraphs })
  }
  return {
    name: 'kith-about',
    configureServer(server) {
      server.middlewares.use('/about.json', (_req, res) => {
        void read().then(
          json => {
            res.setHeader('content-type', 'application/json')
            res.end(json)
          },
          (error: unknown) => {
            res.statusCode = 500
            res.end(String(error))
          }
        )
      })
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'about.json', source: await read() })
    }
  }
}

/**
 * Light or dark before the first paint (src/mode.ts): the kit's own head script, then the
 * mode it found on the attribute the Lantern theme reads. The embedded card stays dark.
 */
function modeHead(): Plugin {
  return {
    name: 'kith-mode',
    transformIndexHtml: {
      order: 'pre',
      handler: (_html, { filename }) =>
        filename.endsWith('embed.html')
          ? []
          : [
              {
                tag: 'script',
                children: `${themeHeadScript(MODE)};(function(d){d.stMode=d.theme||'dark'})(document.documentElement.dataset)`,
                injectTo: 'head'
              }
            ]
    }
  }
}

/** Ahead of the page's own files: a stylesheet or script a deploy is still bringing reloads the page. */
function firstLoad(): Plugin {
  return {
    name: 'kith-first-load',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [{ tag: 'script', children: firstLoadHeadScript(), injectTo: 'head-prepend' }]
    }
  }
}

/** Signing in and what comes after it: nothing there for a crawler to read. */
const CLOSED_TO_CRAWLERS = [
  '/add-password',
  '/auth/',
  '/console',
  '/forgot-password',
  '/reset-password',
  '/sign-in',
  '/sign-up',
  '/signed-in',
  '/verify-email'
]

/**
 * About, Privacy and How to use as pages of their own: the site's page with their title
 * and link preview, and the words of the last two already in them, so they read with no
 * script (Discord's listing links there). The app takes over once it boots. Beside them, the
 * sitemap that lists them and the robots.txt that names it.
 */
function ownPages(): Plugin {
  const pages = [
    {
      file: 'about.html',
      title: 'About Kith.town',
      description: 'Who makes Kith.town.',
      body: ''
    },
    {
      file: 'privacy.html',
      title: 'Privacy at Kith.town',
      description:
        'What Kith.town keeps about you, why, who sees it, and how to download or delete it.',
      body: `<main class="page privacy"><h1>Privacy at Kith.town</h1><div class="privacy-words">${readFileSync(new URL('./src/pages/privacy.html', import.meta.url), 'utf8')}</div></main>`
    },
    {
      file: 'how-to-use.html',
      title: 'How to use Kith.town',
      description: 'Short pages on playing in a campaign, running one, and what the words mean.',
      body: `<main class="page"><h1>How to use Kith.town</h1>${howToIndexHtml(HOW_TO)}</main>`
    },
    ...HOW_TO.topics.map(topic => ({
      file: `how-to-use/${topic.slug}.html`,
      title: `${topic.title} · Kith.town`,
      description: topic.summary,
      body: `<main class="page"><h1>${topic.title}</h1>${howToTopicHtml(HOW_TO, topic.slug)}</main>`
    }))
  ]
  return {
    name: 'kith-own-pages',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) return
      const site = readFileSync(join(dir, 'index.html'), 'utf8')
      for (const page of pages) {
        const path = page.file.replace('.html', '')
        const swap = (html: string, from: RegExp, to: string) => {
          if (!from.test(html)) this.error(`index.html has nothing like ${from}`)
          return html.replace(from, (_all, before: string, after: string) => before + to + after)
        }
        let html = swap(site, /(<title>)[^<]*(<\/title>)/, page.title)
        for (const name of ['og:title', 'twitter:title'])
          html = swap(html, new RegExp(`("${name}" content=")[^"]*(")`), page.title)
        for (const name of ['description', 'og:description', 'twitter:description'])
          html = swap(html, new RegExp(`("${name}" content=")[^"]*(")`), page.description)
        html = swap(html, /("og:url" content=")[^"]*(")/, `${ORIGIN}/${path}`)
        html = swap(html, /("canonical" href=")[^"]*(")/, `${ORIGIN}/${path}`)
        html = swap(html, /(<div id="root">)(<\/div>)/, page.body)
        mkdirSync(dirname(join(dir, page.file)), { recursive: true })
        writeFileSync(join(dir, page.file), html)
      }
      // The site as it is, at each address that needs no Worker.
      for (const page of PAGES_WITH_A_FILE) writeFileSync(join(dir, `${page}.html`), site)
      // The site's own pages only: a campaign's page is its GM's to share.
      const own = ['', ...pages.map(page => page.file.replace('.html', ''))]
      writeFileSync(join(dir, 'sitemap.xml'), urlsetXml(own.map(path => `${ORIGIN}/${path}`)))
      writeFileSync(
        join(dir, 'robots.txt'),
        robotsTxt({ sitemap: `${ORIGIN}/sitemap.xml`, closed: CLOSED_TO_CRAWLERS })
      )
    }
  }
}

/**
 * The site is the Worker's static assets, so it builds into the folder
 * wrangler.config.ts points `assetsDirectory` at.
 *
 * `publicDir` is the repo's existing `public/`: what is in it is copied
 * through untouched.
 *
 * In dev, Vite serves the app and hands everything the Worker answers to
 * `cf dev` on its default port.
 */
const worker = 'http://127.0.0.1:8787'

/** The Kith this build is for: kith.town, or staging's (bin/deploy sets it, src/origins.ts reads it). */
const ORIGIN = process.env.KITH_ORIGIN || 'https://kith.town'

/** On a staging build, index.html's own links to kith.town name staging instead. */
function ownOrigin(): Plugin {
  return {
    name: 'kith-origin',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replaceAll('https://kith.town', ORIGIN)
    }
  }
}

export default defineConfig({
  define: { KITH_ORIGIN: JSON.stringify(ORIGIN) },
  plugins: [react(), changelog(), about(), modeHead(), firstLoad(), ownOrigin(), ownPages()],
  publicDir: '../public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // The site, and the campaign card other sites embed (embed.html, src/http/embed.ts).
    rollupOptions: { input: { main: 'index.html', embed: 'embed.html' } }
  },
  server: {
    proxy: {
      '/api': worker,
      '/console/login': worker,
      '/console/callback': worker,
      '/console/logout': worker,
      '/console/me': worker,
      '/ics': worker,
      '^/embed/': worker,
      '^/campaigns/[^/]+/manifest\\.webmanifest$': worker,
      '^/media/[^/]+/icon/': worker
    }
  }
})
