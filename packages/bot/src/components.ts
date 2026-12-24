// Discord's Components V2 as plain data: the one serialiser a bot's replies
// and a site's Component Embed share, so a card pasted as a link and the same
// card sent by the bot speak one wire format.
//
// No Discord library: a site's build and a Worker under workerd load it as is.
// It applies no limits; a bot sheds its reply to Discord's ceilings first, and
// a site sheds a card to `COMPONENT_EMBED_MAX_BYTES` (`fitsComponentEmbed`).

/** Discord's component type ids (Components V2). */
const TYPE = {
  row: 1,
  button: 2,
  select: 3,
  section: 9,
  text: 10,
  thumbnail: 11,
  separator: 14,
  container: 17
} as const

/** Discord's button styles this serialiser writes when none is given. */
const STYLE = { secondary: 2, link: 5 } as const

/** A button that calls the bot back, or one that only opens a URL. */
export type V2Button =
  | {
      kind: 'action'
      customId: string
      label: string
      /** Discord's `ButtonStyle`; secondary unless set. */
      style?: number
      disabled?: boolean
    }
  | { kind: 'link'; url: string; label: string }

/** One block of a container, in render order. */
export type V2Block =
  | { kind: 'text'; content: string }
  | { kind: 'separator' }
  | {
      kind: 'section'
      /** 1 to 3 text blocks, Discord's own limit. */
      text: string[]
      thumbnail?: { url: string; description?: string }
      /** Or a button beside the text, which acts on that line; a thumbnail wins. */
      button?: V2Button
    }
  | { kind: 'buttons'; buttons: V2Button[] }
  | {
      kind: 'select'
      customId: string
      placeholder: string
      options: { label: string; value: string; description?: string }[]
    }

/** A container: the accent stripe (a `0xRRGGBB` integer) and its blocks. */
export interface V2Container {
  accent: number
  blocks: readonly V2Block[]
}

/** A component as Discord reads it. */
export type V2Json = { type: number } & Record<string, unknown>

function button(spec: V2Button): V2Json {
  return spec.kind === 'link'
    ? { type: TYPE.button, style: STYLE.link, url: spec.url, label: spec.label }
    : {
        type: TYPE.button,
        style: spec.style ?? STYLE.secondary,
        custom_id: spec.customId,
        label: spec.label,
        disabled: spec.disabled === true
      }
}

function accessory(block: Extract<V2Block, { kind: 'section' }>): V2Json | undefined {
  const { thumbnail } = block
  if (thumbnail) {
    return {
      type: TYPE.thumbnail,
      media: { url: thumbnail.url },
      ...(thumbnail.description ? { description: thumbnail.description } : {})
    }
  }
  return block.button ? button(block.button) : undefined
}

/**
 * A block as its components: none for a row with nothing in it, the lines
 * alone for a section with nothing beside them.
 */
function component(block: V2Block): V2Json | V2Json[] | undefined {
  switch (block.kind) {
    case 'text':
      return { type: TYPE.text, content: block.content }
    case 'separator':
      return { type: TYPE.separator, divider: true, spacing: 1 }
    case 'section': {
      const side = accessory(block)
      const text = block.text.map(content => ({ type: TYPE.text, content }))
      // Discord refuses a Section with no accessory: its lines go as plain text.
      if (!side) return text
      return text.length > 0 ? { type: TYPE.section, components: text, accessory: side } : []
    }
    case 'buttons':
      return block.buttons.length > 0
        ? { type: TYPE.row, components: block.buttons.map(button) }
        : undefined
    case 'select':
      return block.options.length > 0
        ? {
            type: TYPE.row,
            components: [
              {
                type: TYPE.select,
                custom_id: block.customId,
                placeholder: block.placeholder,
                options: block.options.map(({ label, value, description }) => ({
                  label,
                  value,
                  ...(description ? { description } : {})
                }))
              }
            ]
          }
        : undefined
  }
}

/** A container as Discord's Components V2 JSON. */
export function toComponentsV2(container: V2Container): V2Json {
  return {
    type: TYPE.container,
    accent_color: container.accent,
    components: container.blocks.flatMap(block => component(block) ?? [])
  }
}

/**
 * Discord's ceiling for a Component Embed's whole payload, in UTF-8 bytes: the
 * JSON a page carries in `<script id="discord:component-embed">`.
 */
export const COMPONENT_EMBED_MAX_BYTES = 3000

/** A block with what only a bot can answer (action buttons, menus) taken out. */
function linksOnly(block: V2Block): V2Block[] {
  switch (block.kind) {
    case 'select':
      return []
    case 'buttons':
      return [{ ...block, buttons: block.buttons.filter(b => b.kind === 'link') }]
    case 'section': {
      if (block.thumbnail || block.button?.kind !== 'action') return [block]
      const { button: _, ...rest } = block
      return [rest]
    }
    default:
      return [block]
  }
}

/**
 * A container as a Component Embed's JSON: `{"component": <container>}`. A
 * pasted link has no bot to call back, so action buttons and menus are left
 * out; link buttons stay.
 */
export function componentEmbedJson(container: V2Container): string {
  return JSON.stringify({
    component: toComponentsV2({ ...container, blocks: container.blocks.flatMap(linksOnly) })
  })
}

/**
 * JSON made safe inside a `<script>` element: each `<` written as the JSON
 * escape `<`, so a `</script>` in a name can't end the element. Lossless:
 * the JSON parser reads it back as `<`.
 */
export function escapeJsonForScript(json: string): string {
  return json.replace(/</g, '\\u003c')
}

/**
 * A Component Embed's size as a page serves it: its UTF-8 bytes once each `<`
 * is escaped (`escapeJsonForScript`, five bytes more each).
 */
export function componentEmbedBytes(json: string): number {
  const escapes = json.split('<').length - 1
  return new TextEncoder().encode(json).length + escapes * 5
}

/** Whether a container fits a Component Embed's budget, as served. */
export function fitsComponentEmbed(container: V2Container): boolean {
  return componentEmbedBytes(componentEmbedJson(container)) <= COMPONENT_EMBED_MAX_BYTES
}
