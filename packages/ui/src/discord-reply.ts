// <st-discord-reply>: a picture of a site's Discord bot answering a command,
// for its /bot page: the command as typed, then the bot's message, a card
// with the reply's accent stripe. Feed it a reply the bot's own builders made
// (with fixed dice), so the picture cannot drift from what the bot sends.
//
// It is one image to a screen reader (`role="img"`, named by `label`): its
// buttons are pictures of buttons. It wears Discord's dark theme rather than
// the site's, since that is what makes it read as Discord; every piece has a
// part, so a site can still fit its spacing and type to the page.
//
// The text is the part of Discord's markdown a bot writes: `## ` headings,
// `#`, `##` and `###` headings, `-# ` small print, links, bold, `*italic*`,
// strikethrough, inline code, ``` code blocks and backslash escapes. Other
// markdown (underline, spoilers, quotes, lists) shows as written.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { StElement, define } from './internal/element'
import { discord } from './internal/discord'
import { tokens } from './internal/styles'

/** A button in the picture: what it says, whether it is the main one, and whether it leaves Discord. */
export interface DiscordReplyButton {
  readonly label: string
  readonly primary?: boolean | undefined
  readonly link?: boolean | undefined
}

/** One block of the bot's card. */
export type DiscordReplyBlock =
  | { readonly kind: 'text'; readonly content: string }
  | { readonly kind: 'separator' }
  | {
      readonly kind: 'section'
      /** Its text; several entries are several text blocks beside the accessory. */
      readonly content: string | readonly string[]
      readonly button?: DiscordReplyButton | undefined
      /** The thumbnail's address. */
      readonly thumbnail?: string | undefined
    }
  | { readonly kind: 'buttons'; readonly buttons: readonly DiscordReplyButton[] }
  | { readonly kind: 'select'; readonly placeholder: string }

/** The reply to picture. */
export interface DiscordReplySample {
  /** The command as typed: `/game roll modifier: 2`. */
  readonly command: string
  /** The card's accent stripe, as Discord takes it: a 24-bit number. */
  readonly accent?: number | undefined
  readonly blocks: readonly DiscordReplyBlock[]
}

const INLINE =
  /\\([^\sA-Za-z0-9])|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*(?!\s)([^*]+?)(?<!\s)\*|`([^`]+)`|~~(.+?)~~/g

/** Discord's inline markdown, the part a bot writes, as template parts. */
function inlineMarkdown(text: string): (string | TemplateResult)[] {
  const out: (string | TemplateResult)[] = []
  let at = 0
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0
    if (index > at) out.push(text.slice(at, index))
    const [, escaped, link, , strongEm, strong, em, code, struck] = match
    if (escaped !== undefined) out.push(escaped)
    else if (link !== undefined) out.push(html`<span part="link">${inlineMarkdown(link)}</span>`)
    else if (strongEm !== undefined)
      out.push(html`<strong><em>${inlineMarkdown(strongEm)}</em></strong>`)
    else if (strong !== undefined) out.push(html`<strong>${inlineMarkdown(strong)}</strong>`)
    else if (em !== undefined) out.push(html`<em>${inlineMarkdown(em)}</em>`)
    else if (code !== undefined) out.push(html`<code part="code">${code}</code>`)
    else if (struck !== undefined) out.push(html`<s>${inlineMarkdown(struck)}</s>`)
    at = index + match[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

const HEADING = /^(#{1,3}) /

function line(raw: string): TemplateResult {
  const heading = HEADING.exec(raw)
  if (heading?.[1] !== undefined)
    return html`<p part=${`line heading h${heading[1].length}`}>${inlineMarkdown(raw.slice(heading[0].length))}</p>`
  if (raw.startsWith('-# ')) return html`<p part="line small">${inlineMarkdown(raw.slice(3))}</p>`
  // A blank line keeps its height, as it does in Discord.
  return html`<p part="line">${raw === '' ? ' ' : inlineMarkdown(raw)}</p>`
}

/** A text block's lines and ``` fenced code blocks, in order. */
function lines(content: string): TemplateResult[] {
  const out: TemplateResult[] = []
  const all = content.split('\n')
  for (let i = 0; i < all.length; i += 1) {
    const raw = all[i] ?? ''
    const one = /^```([^`]+)```\s*$/.exec(raw)
    if (one?.[1] !== undefined) {
      out.push(html`<pre part="pre">${one[1]}</pre>`)
      continue
    }
    if (raw.startsWith('```')) {
      const end = all.findIndex((next, at) => at > i && next.trimEnd() === '```')
      if (end > i) {
        out.push(html`<pre part="pre">${all.slice(i + 1, end).join('\n')}</pre>`)
        i = end
        continue
      }
    }
    out.push(line(raw))
  }
  return out
}

const text = (content: unknown): TemplateResult =>
  html`<div part="text">${typeof content === 'string' ? lines(content) : nothing}</div>`

const button = (b: DiscordReplyButton): TemplateResult =>
  html`<span part=${b.primary === true ? 'button primary' : 'button'}>${b.label}${
    b.link === true ? html`<span aria-hidden="true"> ↗</span>` : nothing
  }</span>`

function block(b: DiscordReplyBlock): TemplateResult {
  switch (b.kind) {
    case 'text':
      return text(b.content)
    case 'separator':
      return html`<hr part="rule" />`
    case 'section':
      return html`<div part="section">
        <div part="section-text">${(Array.isArray(b.content) ? b.content : [b.content]).map(text)}</div>
        ${b.thumbnail === undefined ? nothing : html`<img part="thumbnail" src=${b.thumbnail} alt="" loading="lazy" />`}
        ${b.button === undefined ? nothing : button(b.button)}
      </div>`
    case 'buttons':
      return html`<div part="buttons">${(b.buttons ?? []).map(button)}</div>`
    case 'select':
      return html`<div part="select">${b.placeholder}</div>`
    default:
      // A kind this version does not draw (the reply arrives as JSON).
      return html``
  }
}

export class StDiscordReply extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    discord,
    css`
      :host {
        display: block;
      }
      figure {
        margin: 0;
        padding: 0.75rem 0.9rem 0.9rem;
        border-radius: var(--_radius);
        background: var(--_dc-ground);
        color: var(--_dc-ink);
        font: 0.875rem / 1.375 var(--_dc-font);
        overflow: hidden;
      }
      p,
      hr {
        margin: 0;
      }
      [part='command'] {
        margin-block-end: 0.5rem;
        font-size: 0.8rem;
      }
      [part='slash'] {
        padding: 0 2px;
        border-radius: 3px;
        background: var(--_dc-command-ground);
        color: var(--_dc-command);
      }
      [part='message'] {
        display: flex;
        gap: 0.75rem;
      }
      [part='avatar'] {
        flex: none;
        inline-size: 40px;
        block-size: 40px;
        border-radius: 50%;
        object-fit: contain;
      }
      [part='body'] {
        flex: 1;
        min-inline-size: 0;
      }
      [part='author'] {
        font-weight: 600;
        color: var(--_dc-ink-strong);
      }
      [part='tag'] {
        margin-inline-start: 0.25rem;
        padding: 0 0.275rem;
        border-radius: 3px;
        background: var(--_dc-blurple);
        color: var(--_dc-on-button);
        font-size: 0.75rem;
        font-weight: 600;
        vertical-align: 0.1em;
      }
      [part='card'] {
        display: grid;
        gap: 0.5rem;
        margin-block-start: 0.25rem;
        padding: 0.75rem 1rem;
        border-radius: 8px;
        border-inline-start: 4px solid var(--_dc-accent, var(--_dc-line));
        background: var(--_dc-card);
      }
      [part~='line'] {
        overflow-wrap: anywhere;
      }
      strong {
        color: var(--_dc-ink-strong);
      }
      [part~='heading'] {
        font-size: 1.25rem;
        font-weight: 700;
        line-height: 1.3;
        color: var(--_dc-ink-strong);
      }
      [part~='small'] {
        font-size: 0.8125rem;
        color: var(--_dc-ink-muted);
      }
      [part~='h1'] {
        font-size: 1.5rem;
      }
      [part~='h3'] {
        font-size: 1rem;
      }
      [part='pre'] {
        margin: 0;
        padding: 0.5rem;
        border: 1px solid var(--_dc-line);
        border-radius: 4px;
        background: var(--_dc-box);
        font: 0.85em / 1.3 var(--_font-mono);
        white-space: pre-wrap;
      }
      [part='code'] {
        padding: 0 0.2em;
        border-radius: 4px;
        background: var(--_dc-box);
        font-size: 0.85em;
      }
      [part='link'] {
        color: var(--_dc-link);
      }
      [part='rule'] {
        border: 0;
        border-block-start: 1px solid var(--_dc-line);
      }
      [part='section'] {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
      }
      [part='section-text'] {
        display: grid;
        gap: 0.5rem;
        min-inline-size: 0;
      }
      [part='thumbnail'] {
        flex: none;
        inline-size: 80px;
        block-size: 80px;
        border-radius: 4px;
        object-fit: cover;
      }
      [part='buttons'] {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      [part~='button'] {
        flex: none;
        padding: 0.2rem 0.9rem;
        border-radius: 8px;
        background: var(--_dc-button);
        color: var(--_dc-on-button);
        font-weight: 500;
        line-height: 1.6;
      }
      [part~='primary'] {
        background: var(--_dc-blurple);
      }
      [part='select'] {
        padding: 0.5rem 0.75rem;
        border-radius: 4px;
        background: var(--_dc-box);
        color: var(--_dc-ink-muted);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    reply: { type: Object },
    label: { type: String },
    author: { type: String },
    avatar: { type: String },
    tag: { type: String }
  }

  /** The reply to picture; as an attribute, JSON. */
  declare reply: DiscordReplySample | undefined
  /** What the picture shows, for a screen reader. */
  declare label: string | undefined
  /** The bot's name, as Discord shows it above the card. */
  declare author: string | undefined
  /** The bot's avatar's address. */
  declare avatar: string | undefined
  /** The badge beside the name. */
  declare tag: string

  constructor() {
    super()
    this.tag = 'App'
  }

  protected override render(): TemplateResult {
    const reply = this.reply
    const accent =
      typeof reply?.accent !== 'number' || !Number.isInteger(reply.accent)
        ? {}
        : { '--_dc-accent': `#${(reply.accent & 0xffffff).toString(16).padStart(6, '0')}` }
    return html`<figure part="figure" role="img" aria-label=${this.label ?? `The bot's reply to ${reply?.command ?? 'a command'}`}>
      <div part="command"><span part="slash">${reply?.command ?? ''}</span></div>
      <div part="message">
        ${this.avatar === undefined ? nothing : html`<img part="avatar" src=${this.avatar} alt="" width="40" height="40" />`}
        <div part="body">
          <p part="author">${this.author ?? ''}<span part="tag">${this.tag}</span></p>
          <div part="card" style=${styleMap(accent)}>${(reply?.blocks ?? []).map(block)}</div>
        </div>
      </div>
    </figure>`
  }
}

define('st-discord-reply', StDiscordReply)
