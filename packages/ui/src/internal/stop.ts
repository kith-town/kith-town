import { css } from 'lit'
import type { CSSResult } from 'lit'

/** The stop sign's own colours: no theme changes them, so it is the same red on every site. */
export const stopColours: CSSResult = css`
  :host {
    --_stop: #c8102e;
    --_stop-hover: #a50d26;
    --_stop-ink: #ffffff;
  }
`
