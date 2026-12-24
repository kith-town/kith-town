// The look of the dialog <st-dialog> draws. A site sets its corner, its head and
// the case of its heading with the tokens below, so a question reads as its own.
// Not a public entry.
import { css } from 'lit'
import type { CSSResult } from 'lit'
import { ringInside } from './styles'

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
  /* Its head and its foot stay in sight; what is between them scrolls. */
  dialog[open] {
    display: flex;
    flex-direction: column;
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
    flex: none;
    box-sizing: border-box;
    min-block-size: 3.5rem;
    padding: var(--_space-1) var(--_space-2) var(--_space-1) var(--_space-5);
    border-block-end: var(--_border) solid var(--_line);
    background: var(--st-dialog-head, transparent);
    color: var(--st-dialog-on-head, inherit);
  }
  .name {
    flex: 1;
    min-inline-size: 0;
    overflow-wrap: break-word;
  }
  .back {
    min-block-size: var(--_tap);
    margin-inline-start: calc(-1 * var(--_space-2));
    padding: 0 var(--_space-2);
    border: 0;
    border-radius: var(--_radius);
    background: none;
    color: var(--st-dialog-on-head, var(--_ink-muted));
    font: 600 var(--_text-sm) / 1.4 var(--_font-body);
    cursor: pointer;
  }
  header p {
    margin: 0 0 var(--_space-1);
    color: var(--st-dialog-on-head, var(--_ink-muted));
    font-size: var(--_text-sm);
  }
  h2 {
    margin: 0;
    font: 700 var(--_text-lg) / 1.25 var(--_font-display);
    text-transform: var(--st-heading-case, none);
  }
  .close {
    flex: none;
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
  :is(.back, .close):hover {
    background: var(--_sunken);
    color: var(--_ink);
  }
  .body {
    flex: 0 1 auto;
    min-block-size: 0;
    padding: var(--_space-5);
    overflow: auto;
  }
  .body:focus-visible {
    ${ringInside}
  }
  /* Too short a window (or zoomed in that far) for both: it all scrolls. */
  @media (max-height: 22rem) {
    .body {
      flex: none;
      overflow: visible;
    }
  }
  footer {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--_space-2);
    padding: var(--_space-3) var(--_space-5);
    border-block-start: var(--_border) solid var(--_line);
  }
  footer[hidden] {
    display: none;
  }
`
