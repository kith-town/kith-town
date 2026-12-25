import { type CSSResult, css } from 'lit'
import { SEATS_TILE } from './seats-tile'
import { ring } from './styles'

/** `<st-campaign-card>`: the card itself, a link with the campaign's art on top. */
export const publicStyles: CSSResult = css`
  :host {
    display: block;
    color: var(--_ink);
    font: var(--_text-sm) / 1.45 var(--_font-body);
  }
  a.card {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    border: var(--_border) solid var(--_line);
    border-radius: var(--_radius-lg);
    background: var(--_raised);
    color: inherit;
    text-decoration: none;
    overflow: hidden;
    transition: border-color var(--_motion);
  }
  a.card:hover {
    border-color: var(--_line-strong);
  }
  a.card:focus-visible {
    ${ring}
  }
  .art {
    position: relative;
    block-size: 92px;
    flex: none;
    background: var(--_sunken);
    background-size: cover;
    background-position: center;
  }
  /* No picture: the shared-seats lattice, every table waiting to be lit. */
  .art.bare::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--_line);
    mask: ${SEATS_TILE} 50% 50% / 79.7px 46px;
  }
  .tags {
    position: absolute;
    inset-block-start: var(--_space-2);
    inset-inline-end: var(--_space-2);
    display: flex;
    gap: var(--_space-1);
  }
  .state {
    border-radius: 999px;
    padding: 0 0.7em;
    background: color-mix(in srgb, var(--_sunken) 80%, transparent);
    font-weight: 700;
    line-height: 1.6;
  }
  .state.open {
    background: var(--_brand);
    color: var(--_on-brand);
  }
  .state.asked {
    background: var(--_ink);
    color: var(--_raised);
  }
  .crest {
    position: absolute;
    inset-inline-start: var(--_space-4);
    inset-block-end: -18px;
    display: grid;
    place-items: center;
    inline-size: 40px;
    block-size: 40px;
    border: 2px solid var(--_raised);
    border-radius: 50%;
    background: var(--_sunken);
    color: var(--_ink);
    font: 800 var(--_text-md) / 1 var(--_font-display);
  }
  /* A campaign's own logo, whole, whatever its shape. */
  .logo {
    position: absolute;
    inset-inline-start: var(--_space-4);
    inset-block-end: var(--_space-2);
    max-inline-size: 60%;
    max-block-size: 52px;
    object-fit: contain;
    filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5));
  }
  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--_space-1);
    padding: calc(var(--_space-5) + 2px) var(--_space-4) var(--_space-3);
  }
  .name {
    margin: 0;
    font: 700 var(--_text-lg) / 1.15 var(--_font-display);
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .line {
    margin: 0;
    color: var(--_ink-muted);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .system {
    align-self: flex-start;
    margin-block-start: var(--_space-1);
    border: var(--_border) solid var(--_line-strong);
    border-radius: var(--_radius);
    padding: 0 0.5em;
    font-weight: 600;
    line-height: 1.6;
  }
  .words .gm {
    margin: 0;
    color: var(--_ink-muted);
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0 var(--_space-2);
    border-block-start: var(--_border) solid var(--_line);
    padding: var(--_space-2) var(--_space-4);
    font-variant-numeric: tabular-nums;
  }
  .open-seats {
    display: flex;
    align-items: center;
    gap: var(--_space-2);
  }
  .seats {
    display: flex;
    gap: 3px;
  }
  .seats i {
    inline-size: 9px;
    block-size: 9px;
    border-radius: 2px;
    background: var(--_success);
  }
  .seats i.empty {
    background: none;
    box-shadow: inset 0 0 0 1px var(--_line-strong);
  }
  @media (forced-colors: active) {
    .seats i {
      border: 1px solid CanvasText;
    }
    .seats i:not(.empty) {
      forced-color-adjust: none;
      background: CanvasText;
    }
  }
  .by {
    display: flex;
    align-items: center;
    gap: 0.35em;
    margin-inline-start: auto;
    color: var(--_ink-muted);
    white-space: nowrap;
  }
  .by svg {
    inline-size: 1.15em;
    block-size: 1.15em;
  }
`
