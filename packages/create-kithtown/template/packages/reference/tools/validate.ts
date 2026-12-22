/** `bun run validate`: every entry parses, slugs are unique and every citation is a real page. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findDuplicateKeys, formatDiagnostics } from 'kithtown'
import { problems } from '../lib/problems'

const DATA = join(import.meta.dir, '..', 'data')
// A key written twice is lost when JSON is parsed, so it is read from the text.
const keys = readdirSync(DATA)
  .filter(file => file.endsWith('.json'))
  .flatMap(file => findDuplicateKeys(readFileSync(join(DATA, file), 'utf8'), `data/${file}`))
const found = [...keys, ...problems()]
if (found.length > 0) {
  console.error(formatDiagnostics(found))
  process.exit(1)
}
console.log('reference: schemas, slugs and citations hold')
