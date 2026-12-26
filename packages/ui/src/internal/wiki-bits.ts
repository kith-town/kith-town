// What the parts of <st-wiki> (../kith/wiki.ts) all draw: a page's picture, the mark on what
// only its GM sees, and the look of both.
import { kindOne } from '@kithtown/core/kith'
import type { WikiMention, WikiRow } from '@kithtown/core/kith'
import { css, html, nothing, svg } from 'lit'
import type { CSSResult, TemplateResult } from 'lit'

/** What each kind is drawn as where a page has no picture. One of the campaign's own is a page. */
const SHAPES: Readonly<Record<string, string>> = {
  character: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c0-5 3-8 8-8s8 3 8 8',
  // A mask: somebody the GM plays.
  npc: 'M4 5c5 2 11 2 16 0v7c0 5-4 8-8 9-4-1-8-4-8-9zM7.500 11h3M13.500 11h3M9 16c2 1.500 4 1.500 6 0',
  place:
    'M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 6.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  item: 'm12 3 8 5v8l-8 5-8-5V8zM4 8l8 5 8-5M12 13v8',
  lore: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14'
}
const PAGE = 'M6 3h9l4 4v14H6zM9 11h7M9 15h7'
const EYE =
  'M3 3l18 18M10.5 6.200A10 10 0 0 1 12 6c6 0 9 6 9 6a15 15 0 0 1-3 3.700M6.5 7.700A15 15 0 0 0 3 12s3 6 9 6a9 9 0 0 0 4-.9'

const drawn = (d: string): TemplateResult =>
  html`<svg viewBox="0 0 24 24" aria-hidden="true">${svg`<path d=${d}></path>`}</svg>`

/** A page's picture, small, or its kind's. */
export const pictureOf = (page: {
  readonly pictureUrl: string | null
  readonly kind: string
}): TemplateResult =>
  html`<span class="pic"
    >${
      page.pictureUrl
        ? html`<img src=${page.pictureUrl} alt="" loading="lazy" />`
        : drawn(SHAPES[page.kind] ?? PAGE)
    }</span
  >`

/** For its GM: players see nothing of it. */
export const gmOnly = (words = 'Hidden'): TemplateResult =>
  html`<span class="gm-only">${drawn(EYE)}${words}</span>`

/** Why something couldn't be read, and a button to ask once more (the element loads `st-button`). */
export const tryAgain = (why: string, again: () => void): TemplateResult =>
  html`<div class="box" part="section">
    <p class="error" role="alert" tabindex="-1">${why}</p>
    <div class="acts"><st-button @click=${again}>Try again</st-button></div>
  </div>`

/** Where a page is named: `link` draws the way to another page. */
export function mentionsOf(
  mentions: readonly WikiMention[],
  link: (page: WikiMention & { in: 'page' }) => TemplateResult
): TemplateResult | typeof nothing {
  if (mentions.length === 0) return nothing
  return html`<section class="box" part="section" aria-labelledby="mentions">
      <h2 id="mentions" part="heading">Mentioned in</h2>
      <ul class="mentions">
        ${mentions.map(
          one => html`<li>
            ${
              one.in === 'recap'
                ? html`<a href=${one.url} target="_blank" rel="noopener">${one.title} recap</a
                    ><span class="muted">“${one.quote}”</span>`
                : html`${link(one)}${
                    one.hidden ? gmOnly() : html`<span class="muted">${kindOne(one.kind)}</span>`
                  }`
            }
          </li>`
        )}
      </ul>
    </section>`
}

export const bits: CSSResult = css`
  :host {
    /* What only its GM sees. */
    --_gm: var(--st-gm-ink, light-dark(#7d560c, #e9b949));
    color: var(--_ink);
    font: var(--_text-md) / 1.5 var(--_font-body);
  }
  h2,
  h3,
  h4,
  p,
  ul {
    margin: 0;
  }
  h2,
  h3 {
    font: 700 var(--_text-lg) / 1.25 var(--_font-display);
    text-transform: var(--st-heading-case, none);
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
  .error {
    color: var(--_danger-ink);
  }
  .box {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-3);
    padding: var(--_space-4);
    border: var(--_border) solid var(--_line);
    border-radius: var(--_radius-lg);
    background: var(--_raised);
  }
  .box.gm {
    border-color: var(--_gm);
  }
  .pic {
    flex: none;
    display: grid;
    place-items: center;
    inline-size: 48px;
    block-size: 48px;
    border-radius: var(--_radius);
    background: var(--_sunken);
    color: var(--_ink-muted);
    overflow: hidden;
  }
  .pic img {
    inline-size: 100%;
    block-size: 100%;
    object-fit: cover;
  }
  :is(.pic, .gm-only) svg {
    flex: none;
    inline-size: 22px;
    block-size: 22px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linejoin: round;
  }
  .gm-only {
    display: inline-flex;
    align-items: center;
    gap: var(--_space-2);
    color: var(--_gm);
    font-weight: 600;
  }
  .gm-only svg {
    inline-size: 16px;
    block-size: 16px;
    stroke-width: 2;
  }
  :not(h2, h3) > .gm-only {
    font-size: var(--_text-sm);
  }
  .acts {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--_space-2);
  }
  .far {
    margin-inline-start: auto;
  }
  .notice {
    display: grid;
    gap: var(--_space-2);
    padding: var(--_space-3) var(--_space-4);
    border: var(--_border) solid var(--_line-strong);
    border-radius: var(--_radius);
    background: var(--_sunken);
  }
  .prose {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-2);
    overflow-wrap: anywhere;
  }
  .prose > * {
    margin: 0;
  }
  .prose :is(h3, h4) {
    margin-block-start: var(--_space-2);
    font: 700 var(--_text-md) / 1.3 var(--_font-body);
  }
  .prose h3 {
    font: 700 var(--_text-lg) / 1.25 var(--_font-display);
  }
  /* Somebody else's words, or an old save's: a box of its own, that scrolls. */
  .theirs {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-2);
    max-block-size: 20rem;
    padding: var(--_space-3) var(--_space-4);
    border-radius: var(--_radius);
    background: var(--_sunken);
    overflow: auto;
  }
  label {
    display: grid;
    gap: var(--_space-1);
    font: 600 var(--_text-sm) / 1.4 var(--_font-body);
  }
  input:not([type='file']),
  select,
  textarea {
    inline-size: 100%;
    min-block-size: var(--_tap);
    padding: var(--_space-2) var(--_space-3);
    border: var(--_border) solid var(--_line-strong);
    border-radius: var(--_radius);
    background: var(--st-field-ground, var(--_raised));
    color: var(--_ink);
    font: var(--_text-input) / 1.4 var(--_font-body);
  }
  [aria-invalid='true'] {
    border-color: var(--_danger-ink);
  }
`

/** Who plays the character a page is of, if it is of one. */
export const playedBy = ({ player, noCharacter, characterAway }: WikiRow): string =>
  characterAway && player
    ? `Played by ${player.name}. Their character couldn’t be loaded from ${characterAway} just now.`
    : noCharacter
      ? 'No character yet'
      : player
        ? `Played by ${player.name}`
        : ''
