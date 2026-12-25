// How <st-safety> looks (../kith/safety.ts).
import { css } from 'lit'
import type { CSSResult } from 'lit'

export const look: CSSResult = css`
  :host {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    align-items: start;
    gap: var(--_space-4);
    color: var(--_ink);
    font: var(--_text-md) / 1.5 var(--_font-body);
  }
  .stack {
    display: grid;
    align-content: start;
    gap: var(--_space-4);
    min-inline-size: 0;
  }
  section,
  form {
    display: grid;
    gap: var(--_space-3);
    min-inline-size: 0;
  }
  section {
    padding: var(--_space-4);
    border: var(--_border) solid var(--_line);
    border-radius: var(--_radius-lg);
    background: var(--_raised);
  }
  h2,
  h3,
  p,
  ul {
    margin: 0;
  }
  h2 {
    font: 700 var(--_text-lg) / 1.25 var(--_font-display);
    text-transform: var(--st-heading-case, none);
  }
  h3 {
    font: 700 var(--_text-md) / 1.3 var(--_font-body);
  }
  a {
    color: inherit;
  }
  .muted,
  .small {
    color: var(--_ink-muted);
  }
  .small {
    font-size: var(--_text-sm);
  }
  .lines {
    padding: 0;
    list-style: none;
  }
  .lines li:has(form) {
    display: block;
    padding-block: var(--_space-2);
  }
  .lines li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--_space-1);
    min-block-size: 2rem;
  }
  .lines li > span {
    flex: 1;
    min-inline-size: 0;
    overflow-wrap: break-word;
  }
  label {
    display: grid;
    gap: var(--_space-1);
    font: 600 var(--_text-sm) / 1.4 var(--_font-body);
  }
  label.pick {
    display: flex;
    align-items: center;
    gap: var(--_space-2);
    min-block-size: var(--_tap);
    font: 400 var(--_text-md) / 1.4 var(--_font-body);
  }
  input:not([type]),
  textarea {
    inline-size: 100%;
    min-block-size: var(--_tap);
    padding: var(--_space-2) var(--_space-3);
    border: var(--_border) solid var(--_line-strong);
    border-radius: var(--_radius);
    background: var(--st-field-ground, var(--_raised));
    color: var(--_ink);
    font: var(--_text-md) / 1.4 var(--_font-body);
  }
  textarea {
    min-block-size: 5rem;
    resize: vertical;
  }
  fieldset {
    display: flex;
    gap: var(--_space-4);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .acts {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--_space-2);
  }
  .error {
    color: var(--_danger-ink);
  }
  .said:empty,
  .acts:not(:has(:not(:empty))) {
    display: none;
  }
  summary {
    display: list-item;
    min-block-size: 2rem;
    font-weight: 600;
    cursor: pointer;
  }
  .prose {
    display: grid;
    gap: var(--_space-2);
    padding-block: var(--_space-2);
    overflow-wrap: break-word;
  }
  .prose > * {
    margin: 0;
  }
`
