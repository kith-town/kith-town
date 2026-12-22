// The build's entries (bunup.config.ts): every element's entry and its React
// and Vue wrappers, from elements.json (scripts/wrappers.ts writes the
// wrappers), then the entries that are not elements.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const elements: readonly { readonly module: string }[] = JSON.parse(
  readFileSync(join(import.meta.dir, '../elements.json'), 'utf8')
)

export const ENTRIES: string[] = [
  ...elements.flatMap(({ module }) => {
    // Kith.town's own elements keep their wrappers in the opt-in area: kith/react/<name>.
    const [, area = '', base = module] = /^(kith\/)?(.+)$/.exec(module) ?? []
    return [`src/${module}.ts`, `src/${area}react/${base}.ts`, `src/${area}vue/${base}.ts`]
  }),
  'src/kith/ssr.ts',
  'src/kith/svelte.ts',
  'src/lantern.ts',
  'src/sign-out.ts',
  'src/ssr.ts',
  'src/svelte.ts'
]
