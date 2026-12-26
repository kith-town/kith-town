// The role tokens every element reads. A site themes the kit by setting the
// public `--st-*` custom properties (see themes/sage.css); each element maps
// them to private `--_*` names with a neutral fallback, so an unthemed page
// still reads well. Not a public entry.
import { css } from 'lit'
import type { CSSResult } from 'lit'

/**
 * The focus ring, the same on every site: a light line on the control, a dark
 * one outside it, so one of the two shows on any ground. The light one is the
 * outline, which high contrast keeps and recolours. `css/focus.css` draws the
 * same ring on a site's own controls.
 */
export const ring: CSSResult = css`
  outline: 2px solid var(--st-ring, #fbfaf7);
  outline-offset: 0;
  box-shadow: 0 0 0 4px var(--st-ring-edge, #282019);
`

/** The ring drawn inside the control, for one in a box that scrolls and would cut it. */
export const ringInside: CSSResult = css`
  outline: 2px solid var(--st-ring, #fbfaf7);
  outline-offset: -4px;
  box-shadow: inset 0 0 0 2px var(--st-ring-edge, #282019);
`

/**
 * A control drawn under 44px still takes a finger's press 44px tall: the room
 * around it is its own. For a `position: relative` control, `drawn` px high.
 */
export const reach = (drawn: CSSResult): CSSResult => css`
  content: '';
  position: absolute;
  inset-block: min(0px, (${drawn} - var(--st-tap, 44px)) / 2);
  inset-inline: 0;
`

/**
 * Words on a fill of `tone`: black or white, whichever reads better on it. One of the two clears
 * 4.5:1 on any colour, so no site's palette can hide them. They part at a luminance of 0.179.
 */
export const onTone = (tone: CSSResult): CSSResult => css`
  color(from ${tone} xyz-d65
    clamp(0, (0.179 - y) * infinity, 0.9505)
    clamp(0, (0.179 - y) * infinity, 1)
    clamp(0, (0.179 - y) * infinity, 1.0891))
`

export const tokens: CSSResult = css`
  :host {
    --_ground: var(--st-ground, #fbfbf8);
    --_raised: var(--st-raised, #ffffff);
    --_sunken: var(--st-sunken, #f0f1ec);
    --_overlay: var(--st-overlay, rgb(16 20 16 / 0.45));
    --_line: var(--st-line, #c9cdc2);
    --_line-strong: var(--st-line-strong, #8d9486);
    --_ink: var(--st-ink, #1b1f1a);
    --_ink-muted: var(--st-ink-muted, #474e44);
    --_ink-subtle: var(--st-ink-subtle, #676f63);
    --_brand: var(--st-brand, #2f5d46);
    --_on-brand: var(--st-on-brand, #ffffff);
    --_accent: var(--st-accent, #b8361f);
    /* A button that can't be taken back: its fill, words and edge. The one red on every site. */
    --_danger: var(--st-danger, #9c1f1f);
    --_on-danger: var(--st-on-danger, #fbfaf7);
    --_danger-edge: var(--st-danger-edge, light-dark(var(--_danger), #f08a7a));
    /* Red words and outlines: lighter on a dark ground, where the fill's red can't be read. */
    --_danger-ink: var(--st-danger-ink, light-dark(#9c1f1f, #ff9d94));
    --_success: var(--st-success, #2e7d4f);
    --_warning: var(--st-warning, #9a6b00);
    --_font-body: var(--st-font-body, system-ui, sans-serif);
    --_font-display: var(--st-font-display, var(--_font-body));
    --_font-mono: var(--st-font-mono, ui-monospace, monospace);
    --_text-sm: var(--st-text-sm, 0.875rem);
    --_text-md: var(--st-text-md, 1rem);
    --_text-input: var(--_text-md);
    --_text-lg: var(--st-text-lg, 1.25rem);
    --_text-xl: var(--st-text-xl, 1.75rem);
    --_radius: var(--st-radius, 6px);
    --_radius-lg: var(--st-radius-lg, 12px);
    --_border: var(--st-border-width, 1px);
    --_space-1: var(--st-space-1, 0.25rem);
    --_space-2: var(--st-space-2, 0.5rem);
    --_space-3: var(--st-space-3, 0.75rem);
    --_space-4: var(--st-space-4, 1rem);
    --_space-5: var(--st-space-5, 1.5rem);
    --_space-6: var(--st-space-6, 2.5rem);
    --_shadow: var(--st-shadow, 0 6px 24px rgb(0 0 0 / 0.16));
    --_texture: var(--st-texture, none);
    --_motion: var(--st-motion, 160ms);
    --_tap: var(--st-tap, 44px);
    --_frame: var(--st-frame, 72rem);
    --_gutter: var(--st-gutter, var(--_space-4));
    box-sizing: border-box;
  }
  :host([hidden]) {
    display: none !important;
  }
  *,
  *::before,
  *::after {
    box-sizing: inherit;
  }
  :focus-visible {
    ${ring}
  }
  ::placeholder {
    color: var(--_ink-muted);
    opacity: 1;
  }
  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* Under 16px, a phone zooms the page when a field is pressed. */
  @media (pointer: coarse) {
    :host {
      --_text-input: max(16px, var(--_text-md));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :host {
      --_motion: 0ms;
    }
  }
`

/** The look shared by every button-like control: buttons, menu triggers, segments. */
export const control: CSSResult = css`
  .control {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--_space-2);
    min-block-size: var(--_tap);
    padding: 0 var(--_space-4);
    border: var(--_border) solid var(--_line-strong);
    border-radius: var(--_radius);
    background: var(--_raised);
    color: var(--_ink);
    font: 600 var(--_text-md) / 1.2 var(--_font-body);
    text-transform: var(--st-button-case, none);
    text-decoration: none;
    cursor: pointer;
    transition:
      background var(--_motion),
      border-color var(--_motion),
      color var(--_motion);
  }
  .control:hover {
    border-color: var(--_ink-muted);
  }
  .control[disabled],
  .control[aria-disabled='true'] {
    cursor: not-allowed;
    opacity: 0.55;
  }
`
