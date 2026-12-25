// How <st-wiki> looks (../kith/wiki.ts), over what its parts share (./wiki-bits.ts).
import { css } from 'lit'
import type { CSSResult } from 'lit'
import { ringInside } from './styles'

export const look: CSSResult = css`
  :host {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-4);
    container-type: inline-size;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--_space-1);
  }
  nav a {
    display: inline-flex;
    align-items: center;
    gap: var(--_space-2);
    min-block-size: var(--_tap);
    padding: 0 var(--_space-3);
    border-radius: var(--_radius);
    font-weight: 600;
    text-decoration: none;
  }
  nav a:hover {
    background: var(--_sunken);
  }
  nav a[aria-current] {
    background: var(--st-chosen, var(--_sunken));
    color: var(--st-on-chosen, var(--_ink));
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 0.35em;
  }
  nav small {
    color: var(--_ink-muted);
    font-size: var(--_text-sm);
    font-weight: 400;
  }
  nav a[aria-current] small {
    color: inherit;
  }
  .top {
    display: flex;
    gap: var(--_space-3);
  }
  .top input {
    flex: 1;
    min-inline-size: 0;
  }
  .kind {
    padding: 0;
    gap: 0;
    overflow: hidden;
  }
  .kind h2 {
    padding: var(--_space-3) var(--_space-4);
  }
  .rows {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .rows a {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) auto;
    gap: var(--_space-3);
    align-items: center;
    min-block-size: 68px;
    padding: var(--_space-2) var(--_space-4);
    border-block-start: var(--_border) solid var(--_line);
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .rows a:hover {
    background: var(--_sunken);
  }
  .rows a:focus-visible {
    ${ringInside}
  }
  .rows :is(b, small) {
    display: block;
    line-height: 1.35;
  }
  .rows small {
    color: var(--_ink-muted);
    font-size: var(--_text-sm);
  }
  article.box {
    display: flex;
    flex-direction: column;
    gap: var(--_space-4);
  }
  .words {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-2);
    justify-items: start;
    flex: 1;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .words h2 {
    font-size: var(--_text-xl);
    line-height: 1.15;
  }
  .words h2:focus {
    outline: none;
    box-shadow: none;
  }
  article > img {
    order: -1;
    inline-size: 100%;
    block-size: 200px;
    border-radius: var(--_radius);
    object-fit: cover;
  }
  a.unwritten {
    text-decoration-style: dashed;
  }
  .mentions {
    display: grid;
    padding: 0;
    list-style: none;
    gap: var(--_space-2);
  }
  .mentions li {
    display: grid;
    gap: 0 var(--_space-4);
    align-items: baseline;
    overflow-wrap: anywhere;
  }
  @container (min-width: 40rem) {
    .rows {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .rows a:nth-child(odd) {
      border-inline-end: var(--_border) solid var(--_line);
    }
    /* The last of an odd number has the row to itself. */
    .rows a:nth-child(odd):last-child {
      grid-column: 1 / -1;
      border-inline-end: 0;
    }
    article.box {
      flex-direction: row;
      gap: var(--_space-5);
    }
    article > img {
      flex: none;
      order: 0;
      inline-size: 200px;
      block-size: 240px;
    }
    .mentions li {
      grid-template-columns: minmax(0, 14rem) minmax(0, 1fr);
    }
  }
`
