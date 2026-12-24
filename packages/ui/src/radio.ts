// <st-radio native>: holds the site's own <input type="radio"> (inside the
// site's own <label>, or alone; a label outside names it with `for`) and stays
// out of the way: the browser groups the inputs by `name`, the arrow keys and
// form behaviour are its own, tests find it by role, and it works before
// script. The host draws nothing. Its look is the site's own rules, or the
// kit's from `@kithtown/ui/choice.css` (at zero specificity, so the site's
// rules win). Always written with `native`, which those rules read.
import { html } from 'lit'
import type { PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'

export class StRadio extends StElement {
  static override properties: PropertyDeclarations = {
    native: { type: Boolean, reflect: true }
  }

  /** The site's own radio in the slot, kept in the page: the only way this element comes. */
  declare native: boolean

  constructor() {
    super()
    this.native = false
  }

  protected override render(): TemplateResult {
    return html`<slot></slot>`
  }
}

define('st-radio', StRadio)
