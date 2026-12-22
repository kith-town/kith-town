// What every element shares: registration, the event helper and the base
// class that swaps a server-rendered shadow root for the live one. Not a
// public entry.
import { LitElement, unsafeCSS } from 'lit'
import type { CSSResult, CSSResultGroup } from 'lit'
import { tokens } from './styles'

/**
 * Registers a tag once. Where there is no `customElements` it does nothing;
 * server rendering works because `@lit-labs/ssr` installs one first (ssr.ts
 * imports it before any element).
 */
export function define(tag: string, element: CustomElementConstructor): void {
  if (typeof customElements === 'undefined' || customElements.get(tag) !== undefined) return
  customElements.define(tag, element)
}

/**
 * Fires a `CustomEvent` from `host`; returns false when a listener cancelled
 * it. It bubbles (and crosses shadow roots) unless `bubbles` is false: state
 * changes of one element (`st-toggle`) do not bubble, so a card's handler never
 * hears a nested card open.
 */
export function emit<T>(
  host: HTMLElement,
  type: string,
  detail: T,
  cancelable = false,
  bubbles = true
): boolean {
  return host.dispatchEvent(
    new CustomEvent(type, { detail, bubbles, composed: bubbles, cancelable })
  )
}

/**
 * The base of every `st-*` element. A server-rendered element arrives with a
 * declarative shadow root already painted; the first client render replaces
 * it in place, so there is no flash and no duplicate markup.
 */
export class StElement extends LitElement {
  static override styles: CSSResultGroup = tokens

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    this.shadowRoot?.replaceChildren()
    return super.createRenderRoot()
  }
}

/**
 * What a form control's `formDisabledCallback` does. The browser calls it for
 * the control's own `disabled` attribute as well as for a fieldset's, and Lit
 * writes that attribute in the middle of an update, after drawing: a change
 * made then is dropped, which left a control that was enabled again drawn
 * disabled. So it asks for an update once the one under way is done.
 */
export function setFormDisabled(
  host: LitElement & { formDisabled: boolean },
  disabled: boolean
): void {
  const was = host.formDisabled
  if (was === disabled) return
  host.formDisabled = disabled
  void host.updateComplete.then(() => host.requestUpdate('formDisabled', was))
}

/** A gap or padding step, 0 to 6, as the `gap` and `pad` attributes take it. */
export type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6

/**
 * CSS that maps `attribute="0"` … `attribute="6"` on the host to `property`,
 * so spacing works from the attribute alone, server-rendered or not.
 */
export function spaceRules(attribute: string, property: string): CSSResult {
  const rules = [0, 1, 2, 3, 4, 5, 6].map(
    step =>
      `:host([${attribute}='${step}']) { ${property}: ${step === 0 ? '0' : `var(--_space-${step})`}; }`
  )
  return unsafeCSS(rules.join('\n'))
}

/**
 * Runs `update` now and whenever the host's light-DOM content changes, so an
 * element can react to what it was given without relying on `slotchange`.
 * `attributes` adds attributes (beyond `slot`) whose change counts too.
 * Returns the function that stops watching.
 */
export function watchChildren(
  host: HTMLElement,
  update: () => void,
  attributes: readonly string[] = []
): () => void {
  update()
  if (typeof MutationObserver === 'undefined') return () => {}
  const observer = new MutationObserver(update)
  observer.observe(host, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['slot', ...attributes]
  })
  return () => observer.disconnect()
}

/** True when the host has content for its default slot: an element or text with no `slot` attribute. */
export function hasDefaultContent(host: HTMLElement): boolean {
  return [...host.childNodes].some(node =>
    node.nodeType === 1
      ? !(node as Element).hasAttribute('slot')
      : node.nodeType === 3 && (node.textContent ?? '').trim() !== ''
  )
}

/** True when the host has an element child for the slot called `name`. */
export function hasSlotted(host: HTMLElement, name: string): boolean {
  return [...host.children].some(child => child.getAttribute('slot') === name)
}

let count = 0

/** An id no other element on the page has: `prefix-N`. */
export function nextId(prefix: string): string {
  let id: string
  do {
    count += 1
    id = `${prefix}-${count}`
  } while (typeof document !== 'undefined' && document.getElementById(id) !== null)
  return id
}

/**
 * Whether a slot has content, for an element that hides the part around an
 * empty slot. In the browser `seen` is what the element found in its light
 * DOM. Before that (server rendering) the `slots` attribute, which lists the
 * filled slots by name (`default` for the unnamed one), decides; without it
 * every slot counts as filled, so nothing is hidden by mistake.
 */
export function slotFilled(
  seen: boolean | undefined,
  slots: string | undefined,
  name: string
): boolean {
  if (seen !== undefined) return seen
  return slots === undefined || slots.split(/\s+/).includes(name)
}
