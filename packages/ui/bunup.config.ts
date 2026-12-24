import { defineConfig } from 'bunup'
import { ENTRIES } from './scripts/entries'

export default defineConfig({
  entry: ENTRIES,
  format: ['esm'],
  dts: true,
  minify: false,
  sourcemap: 'external',
  target: 'browser',
  // The build script cleans first: bunup 0.16 starts its own clean without
  // awaiting it, so a slow delete can remove chunks the build just wrote.
  clean: false,
  // Every entry is a file in src/; shared code goes to chunks, so importing
  // one element pulls in only what it uses.
  sourceBase: './src',
  splitting: true,
  // Peers and Lit stay imports, so a site dedupes them.
  external: [/^lit/, /^@lit-labs\//, 'react', 'svelte', /^@kithtown\//]
})
