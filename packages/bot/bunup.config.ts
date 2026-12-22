import { defineConfig } from 'bunup'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/stop-sign.ts',
    'src/credit.ts',
    'src/components.ts',
    'src/custom-id.ts',
    'src/deploy-commands.ts',
    'src/verify.ts',
    'src/relay.ts',
    'src/rest.ts'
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
