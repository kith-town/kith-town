// The `member` variant's styles: the site's own type, surfaces and corners, so
// the section reads as part of the page it stands on. Only Kith.town's mark
// keeps its own colour, which says whose data this is.
import { css, unsafeCSS } from 'lit'
import type { CSSResult } from 'lit'
import { LANTERN } from './lantern-roles'
import { onTone, ring } from './styles'

const MARK = unsafeCSS(`light-dark(${LANTERN.light.brand}, ${LANTERN.dark.brand})`)

const ON_TONE = onTone(css`var(--_tone)`)

export const memberStyles: CSSResult = css`
  :host([variant='member']) {
    /* Definite: its section is a size container, which gives a parent no width to fit. */
    inline-size: 100%;
    --_link: var(--st-link, var(--_ink));
    --_in: var(--_success);
    --_maybe: var(--_warning);
    --_out: var(--_danger-ink);
  }
  section {
    border: 1px solid var(--_line);
    border-radius: var(--_radius-lg);
    /* Its own width decides its columns: the tab may be half the window. */
    container-type: inline-size;
    /* A session named with a link, say, breaks rather than widening the page. */
    overflow-wrap: anywhere;
  }
  section > header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 16px;
    border-block-end: 1px solid var(--_line);
  }
  section > header > svg {
    flex: none;
    inline-size: 34px;
    block-size: 34px;
    color: ${MARK};
  }
  .title {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-inline-size: 0;
  }
  .kith {
    font: 800 22px / 1.2 var(--_font-display);
    letter-spacing: -0.01em;
  }
  .table {
    color: var(--_ink-muted);
    font: 14px / 1.4 var(--_font-body);
  }
  button {
    cursor: pointer;
    color: var(--_ink);
    font: 600 14px / 1 var(--_font-body);
  }
  button:focus-visible,
  section a:focus-visible {
    ${ring}
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 16px;
    padding: 16px;
  }
  .column {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    border: 1px solid var(--_line);
    border-radius: var(--_radius);
    padding: 16px;
    background: var(--_raised);
  }
  .label {
    color: var(--_ink-muted);
    font: 600 13px / 1.3 var(--_font-body);
  }
  .when {
    font: 700 22px / 1.25 var(--_font-display);
  }
  .muted {
    color: var(--_ink-muted);
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .who li {
    display: grid;
    place-items: center;
    inline-size: 26px;
    block-size: 26px;
    border-radius: 999px;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--_line-strong);
    font-size: 12px;
    font-weight: 600;
  }
  .in {
    --_tone: var(--_in);
  }
  .maybe {
    --_tone: var(--_maybe);
  }
  .out {
    --_tone: var(--_out);
  }
  .who li.in,
  .who li.maybe,
  .who li.out {
    box-shadow: none;
    background: var(--_tone);
    color: ${ON_TONE};
  }
  .answers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    max-inline-size: 26rem;
  }
  .answers button {
    block-size: var(--_tap);
    border: 1px solid var(--_line);
    border-radius: var(--_radius);
    background: transparent;
  }
  .answers button[aria-pressed='true'] {
    border-color: var(--_tone);
    background: var(--_tone);
    color: ${ON_TONE};
  }
  .channel {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .channel svg {
    flex: none;
    inline-size: 18px;
    block-size: 18px;
    color: var(--_ink-muted);
  }
  .channel > span {
    flex: 1;
    min-inline-size: 0;
  }
  section a {
    color: var(--_link);
    font-weight: 600;
    text-underline-offset: 3px;
  }
  .dates {
    margin: 0;
    padding: 0;
    list-style: none;
    font-variant-numeric: tabular-nums;
  }
  .dates li {
    display: flex;
    justify-content: space-between;
    border-block-start: 1px solid var(--_line);
    padding: 8px 0;
  }
  .dates li:first-child {
    border-block-start: 0;
    padding-block-start: 0;
  }
  .dates li:last-child {
    padding-block-end: 0;
  }
  .waiting {
    margin: 0;
  }
  .recap {
    max-inline-size: 65ch;
    margin: 0;
    white-space: pre-line;
  }
  section a.go {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    /* On a phone it takes the line under the name. */
    flex: 1 1 100%;
    min-block-size: var(--_tap);
    border: 1px solid var(--_line-strong);
    border-radius: var(--_radius);
    padding: 0 16px;
    background: var(--_raised);
    color: var(--_ink);
    font: 700 14px / 1 var(--_font-body);
    text-decoration: none;
  }
  section a.go svg {
    flex: none;
    inline-size: 14px;
    block-size: 14px;
  }
  /* High contrast drops the fills: who said what, and the reader's own answer, keep an edge. */
  @media (forced-colors: active) {
    .who li {
      border: 1px solid CanvasText;
    }
    .who li.in,
    .answers button[aria-pressed='true'] {
      forced-color-adjust: none;
      border-color: Highlight;
      background: Highlight;
      color: HighlightText;
    }
  }
  @container (min-width: 36rem) {
    section > header {
      padding: 20px 24px;
    }
    section a.go {
      flex: none;
    }
    .body {
      gap: 20px;
      padding: 20px 24px 24px;
    }
    .column {
      gap: 20px;
    }
  }
  @container (min-width: 44rem) {
    .body.beside {
      grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
    }
  }
`
