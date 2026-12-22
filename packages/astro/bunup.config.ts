import { defineConfig } from 'bunup'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/head-tags.ts',
    'src/urlset.ts',
    'src/headers.ts',
    'src/sw.ts',
    'src/og.ts',
    'src/changelog.ts'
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
