// The look of the dialog <st-dialog> draws. A site sets its corner, its head and
// the case of its heading with the tokens below, so a question reads as its own.
// Not a public entry.
import { css } from 'lit'
import type { CSSResult } from 'lit'

export const dialogStyles: CSSResult = css`
  :host {
    display: contents;
  }
  dialog {
    inline-size: min(100% - 2 * var(--_space-4), var(--_width, 32rem));
    max-block-size: min(100dvh - 2 * var(--_space-4), 48rem);
    padding: 0;
    border: var(--_border) solid var(--_line);
    border-radius: var(--st-dialog-radius, var(--_radius-lg));
    background: var(--_raised);
    color: var(--_ink);
    box-shadow: var(--_shadow);
    font: var(--_text-md) / 1.5 var(--_font-body);
  }
  :host([size='wide']) {
    --_width: 48rem;
  }
  dialog::backdrop {
    background: var(--_overlay);
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--_space-3);
    padding: var(--_space-3) var(--_space-3) var(--_space-3) var(--_space-5);
    border-block-end: var(--_border) solid var(--_line);
    background: var(--st-dialog-head, transparent);
    color: var(--st-dialog-on-head, inherit);
  }
  h2 {
    flex: 1;
    margin: 0;
    font: 700 var(--_text-lg) / 1.25 var(--_font-display);
    text-transform: var(--st-heading-case, none);
  }
  .close {
    display: inline-grid;
    place-items: center;
    inline-size: var(--_tap);
    block-size: var(--_tap);
    border: 0;
    border-radius: var(--_radius);
    background: none;
    color: var(--st-dialog-on-head, var(--_ink-muted));
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
  }
  .close:hover {
    background: var(--_sunken);
    color: var(--_ink);
  }
  .body {
    padding: var(--_space-5);
    overflow: auto;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--_space-2);
    padding: 0 var(--_space-5) var(--_space-5);
  }
  footer[hidden] {
    display: none;
  }
`
