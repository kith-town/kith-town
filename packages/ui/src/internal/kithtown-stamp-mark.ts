import { type TemplateResult, svg } from 'lit'
import { KITHTOWN_STAMP_MARK_SMALL, KITHTOWN_STAMP_MARK_VIEWBOX } from './kithtown-stamp-art'

/** Kith.town's mark, in the colour of the words beside it. */
export function stampMark(): TemplateResult {
  return svg`<svg viewBox=${KITHTOWN_STAMP_MARK_VIEWBOX} fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d=${KITHTOWN_STAMP_MARK_SMALL}></path></svg>`
}
