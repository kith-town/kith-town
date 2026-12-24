// The look st-checkbox and st-radio share: a box (or dot) at the tap's
// minimum target and the words beside it, one press target. Not a public entry.
import { css } from 'lit'
import type { CSSResult } from 'lit'

export const choice: CSSResult = css`
  :host {
    display: inline-flex;
    vertical-align: middle;
  }
  :host([native]) {
    display: contents;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: var(--_space-2);
    min-block-size: var(--_tap);
    color: var(--_ink);
    font: var(--_text-md) / 1.3 var(--_font-body);
    cursor: pointer;
  }
  input {
    flex: none;
    display: grid;
    place-content: center;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    border: 2px solid var(--_line-strong);
    border-radius: min(4px, var(--_radius));
    background: var(--_raised);
    color: var(--_on-brand);
    appearance: none;
    /* Its fill is its answer: it is printed too. */
    print-color-adjust: exact;
    cursor: inherit;
  }
  input[type='radio'] {
    border-radius: 50%;
  }
  /* Only a checkbox: a radio is :indeterminate too, while its group has no answer. */
  input:is(:checked, [type='checkbox']:indeterminate) {
    border-color: var(--_brand);
    background: var(--_brand);
  }
  input::before {
    content: '';
    inline-size: 0.75rem;
    block-size: 0.75rem;
    background: currentColor;
    clip-path: polygon(14% 47%, 4% 60%, 40% 92%, 98% 18%, 86% 8%, 38% 68%);
    scale: 0;
  }
  input[type='checkbox']:indeterminate::before {
    clip-path: inset(40% 5%);
  }
  input[type='radio']::before {
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    clip-path: none;
  }
  input:is(:checked, [type='checkbox']:indeterminate)::before {
    scale: 1;
  }
  /* High contrast drops the fill: the mark is drawn in its text colour. */
  @media (forced-colors: active) {
    input::before {
      background: CanvasText;
    }
  }
  input:disabled,
  input:disabled + .words {
    cursor: not-allowed;
    opacity: 0.55;
  }
  .words.empty {
    display: none;
  }
`
