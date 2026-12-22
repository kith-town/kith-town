import { defineConfig } from 'bunup'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/auth/index.ts',
    'src/backup/index.ts',
    'src/photos/index.ts',
    'src/feedback/index.ts',
    'src/usage/index.ts',
    'src/usage/browser.ts',
    'src/kith/index.ts',
    'src/kith/packs/index.ts',
    'src/kith/rooms/index.ts',
    'src/d1/index.ts',
    'src/d1/testing.ts',
    'src/errors/index.ts',
    'src/errors/browser.ts',
    'src/errors/check.ts',
    'src/activity/index.ts',
    'src/activity/browser.ts',
    'src/activity/mappings.ts'
  ],
  sourceBase: './src',
  format: ['esm'],
  dts: true,
  minify: false,
  sourcemap: 'external',
  target: 'node',
  // bunup's own clean isn't awaited, so it can delete what the build just wrote; the build script cleans.
  clean: false
})
