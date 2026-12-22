// The `member` variant's styles, in Kith's Lantern colours whatever the site's theme.
import { css } from 'lit'
import type { CSSResult } from 'lit'
import { lantern } from './lantern'

export const memberStyles: CSSResult = css`
  :host([variant='member']) {
    ${lantern}
  }
  section {
    border: 1px solid var(--_line);
    border-radius: 10px;
    background: var(--_raised);
    overflow: hidden;
  }
  section > header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 10px 10px 14px;
    border-block-end: 1px solid var(--_rule);
    background: var(--_sunken);
  }
  section > header > svg {
    flex: none;
    inline-size: 26px;
    block-size: 26px;
    color: var(--_brand);
  }
  .title {
    display: flex;
    flex: 1;
    flex-direction: column;
    inline-size: 0;
  }
  .kith {
    font: 800 16px / 1.3 var(--_font-display);
    letter-spacing: -0.01em;
  }
  .table {
    overflow: hidden;
    color: var(--_ink-muted);
    font: 12px / 1.4 var(--_font-label);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  button {
    cursor: pointer;
    color: var(--_ink);
    font: 600 14px / 1 var(--_font-body);
  }
  button:focus-visible,
  section a:focus-visible {
    outline: 2px solid var(--_focus);
    outline-offset: 2px;
  }
  .toggle {
    display: grid;
    flex: none;
    place-items: center;
    inline-size: var(--_tap);
    block-size: var(--_tap);
    border: 1px solid var(--_line);
    border-radius: 8px;
    background: transparent;
  }
  .toggle svg {
    inline-size: 16px;
    block-size: 16px;
    transition: transform var(--_motion);
  }
  .toggle[aria-expanded='true'] svg {
    transform: rotate(180deg);
  }
  .peek {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
  }
  .peek > span:first-child {
    flex: 1;
    min-inline-size: 0;
  }
  .chip {
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 3px 9px;
    font: 600 12px / 1.2 var(--_font-label);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    border: 1px solid var(--_line);
    border-radius: 8px;
    padding: 12px;
    background: var(--_panel);
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .label {
    color: var(--_ink-muted);
    font: 600 12px / 1.3 var(--_font-label);
  }
  .panel .label {
    color: var(--_label);
  }
  .when {
    font: 700 18px / 1.3 var(--_font-display);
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
    font-size: 11px;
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
    color: var(--_on-brand);
  }
  .chip.in,
  .chip.maybe,
  .chip.out {
    color: var(--_tone);
  }
  .answers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .answers button {
    block-size: var(--_tap);
    border: 1px solid var(--_line);
    border-radius: 8px;
    background: transparent;
  }
  .answers button[aria-pressed='true'] {
    border-color: var(--_tone);
    background: var(--_tone);
    color: var(--_on-brand);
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
    overflow-wrap: anywhere;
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
    border-block-start: 1px solid var(--_rule);
    padding: 6px 0;
  }
  .waiting {
    margin: 0;
  }
  .recap {
    margin: 0;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-line;
  }
  section a.go {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    block-size: var(--_tap);
    border-radius: 8px;
    background: var(--_brand);
    color: var(--_on-brand);
    font: 700 14px / 1 var(--_font-body);
    text-decoration: none;
  }
  section a.go svg {
    inline-size: 14px;
    block-size: 14px;
  }
`
