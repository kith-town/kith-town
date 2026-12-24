import { createHash } from 'node:crypto'
import { collapseSpace, fold } from '../fold'

/** A data string's lock hash: 16 hex digits of SHA-256 over its folded, collapsed text. */
export function proseHash(text: string): string {
  return createHash('sha256')
    .update(collapseSpace(fold(text)))
    .digest('hex')
    .slice(0, 16)
}
