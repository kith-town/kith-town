import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { readChangelog } from '@kithtown/astro/changelog'
import { loadAbout } from '@kithtown/core'
import { themeHeadScript } from '@kithtown/ui/theme-toggle'
import type { Plugin } from 'vite'
import { MODE } from './src/mode-options.ts'

/**
 * What's new (`/changelog`): Kith's `feat`, `fix` and `perf` squash titles on
 * main, a day at a time, read from git at build and shipped as
 * `/changelog.json` (the deploy checks out the whole history for it).
 */
function changelog(): Plugin {
  const read = () =>
    JSON.stringify(
      readChangelog(fileURLToPath(new URL('.', import.meta.url)), {
        scopes: ['kith'],
        repo: 'https://github.com/kith-town/kith-town'
      }).slice(0, 60)
    )
  return {
    name: 'kith-changelog',
    configureServer(server) {
      server.middlewares.use('/changelog.json', (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.end(read())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'changelog.json', source: read() })
    }
  }
}

/**
 * About (`/about`): Jrvs's one "About the dev" bio, read at build from
 * jrvs-works/about by the kit's loadAbout (its own copy when offline) and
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

/**
 * The site is the Worker's static assets, so it builds into the folder
 * wrangler.jsonc points `assets.directory` at.
 *
 * `publicDir` is the repo's existing `public/`: the old organiser console and
 * the privacy page are copied through untouched, so `/console` and `/privacy`
 * keep working while their pages are ported.
 *
 * In dev, Vite serves the app and hands everything the Worker answers to
 * `wrangler dev` on its default port.
 */
const worker = 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [react(), changelog(), about(), modeHead()],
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
      '/privacy': worker,
      '^/embed/': worker,
      '^/games/[^/]+/manifest\\.webmanifest$': worker,
      '^/media/[^/]+/icon/': worker
    }
  }
})
