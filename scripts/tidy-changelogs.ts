/**
 * Runs after `changeset version` (`bun run version:packages`). `kithtown` and
 * `create-kithtown` are one fixed group, so each release bumps both, and one with no
 * change of its own gets a section saying nothing: "No changes in this release."
 * or "Updated dependencies []". This drops those sections, so a changelog lists
 * only releases that changed its package, and names the package as published
 * (older headings still say `@srdtown/*`). The newest section always stays:
 * changesets/action releases each package on GitHub from its entry for the
 * version it publishes, and refuses one it can't find. The next run drops it.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** A release section with nothing in it but the fixed group's bump. */
function isEmpty(body: string): boolean {
  const text = body
    .replace(/^### (Major|Minor|Patch) Changes$/gm, '')
    .replace(/^No changes in this release\.$/gm, '')
    // "Updated dependencies []:" and the package pins under it.
    .replace(/^- Updated dependencies \[\]:\n(?: {2}- .*\n?)*/gm, '')
  return text.trim() === ''
}

/** `changelog` with its empty release sections dropped and its title set to `name`. */
export function tidyChangelog(changelog: string, name: string): string {
  const [head = '', ...sections] = changelog.split(/^(?=## )/m)
  const kept = sections.filter((section, i) => i === 0 || !isEmpty(section.replace(/^## .*\n/, '')))
  const title = head.replace(/^# .*$/m, `# ${name}`)
  return [title, ...kept].join('').replace(/\n*$/, '\n')
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..', 'packages')
  for (const dir of readdirSync(root)) {
    const path = join(root, dir, 'CHANGELOG.md')
    let changelog: string
    try {
      changelog = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    const { name } = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as {
      name: string
    }
    const tidy = tidyChangelog(changelog, name)
    if (tidy !== changelog) writeFileSync(path, tidy)
  }
}
