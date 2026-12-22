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
  clean: true
})
