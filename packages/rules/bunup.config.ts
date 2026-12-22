import { defineConfig } from 'bunup'

export default defineConfig({
  entry: ['src/index.ts', 'src/fidelity/index.ts', 'src/pdf.ts', 'src/bin.ts'],
  sourceBase: './src',
  format: ['esm'],
  dts: true,
  minify: false,
  sourcemap: 'external',
  target: 'node',
  clean: true
})
