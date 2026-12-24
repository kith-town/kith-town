// The build's entries (bunup.config.ts): every element's entry and its React
// wrapper, from elements.json (scripts/wrappers.ts writes the wrappers), then the entries that are not elements.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const elements: readonly { readonly module: string }[] = JSON.parse(
  readFileSync(join(import.meta.dir, '../elements.json'), 'utf8')
)

export const ENTRIES: string[] = [
  ...elements.flatMap(({ module }) => {
    // Kith.town's own elements keep their wrappers in the opt-in area: kith/react/<name>.
    const [, area = '', base = module] = /^(kith\/)?(.+)$/.exec(module) ?? []
    return [`src/${module}.ts`, `src/${area}react/${base}.ts`]
  }),
  'src/arrive.ts',
  'src/focus.ts',
  'src/kith/side.ts',
  'src/held.ts',
  'src/kith/ssr.ts',
  'src/kith/svelte.ts',
  'src/react/held.ts',
  'src/roving.ts',
  'src/say.ts',
  'src/sign-out.ts',
  'src/ssr.ts',
  'src/stepper.ts',
  'src/stuck.ts',
  'src/svelte.ts'
]
