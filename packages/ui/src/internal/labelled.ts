// What <st-field> and <st-select> share: the label, the hint and the error line around a control.
// It comes after the control's own rules, so an error's border wins. Not a public entry.
import { css } from 'lit'
import type { CSSResult } from 'lit'

export const labelled: CSSResult = css`
  :host {
    display: grid;
    gap: var(--_space-1);
    font-family: var(--_font-body);
  }
  :host([native]) {
    display: contents;
  }
  label {
    font: 600 var(--_text-sm) / 1.3 var(--_font-body);
    color: var(--_ink);
  }
  .required {
    color: var(--_danger-ink);
  }
  .invalid {
    border-color: var(--_danger-ink);
  }
  .hint {
    margin: 0;
    font-size: var(--_text-sm);
    color: var(--_ink-subtle);
  }
  .error {
    margin: 0;
    font-size: var(--_text-sm);
    font-weight: 600;
    color: var(--_danger-ink);
  }
`
