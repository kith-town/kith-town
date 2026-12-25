// A heading inside an element whose level the page picks, since only the page knows what it is under.

import { html } from 'lit'
import type { TemplateResult } from 'lit'

/** `words` as the element's name, a heading of `level`: 2 to 6, or 3 where it is anything else. */
export function heading(level: number, words: string): TemplateResult {
  switch (level) {
    case 2:
      return html`<h2 class="name" part="name">${words}</h2>`
    case 4:
      return html`<h4 class="name" part="name">${words}</h4>`
    case 5:
      return html`<h5 class="name" part="name">${words}</h5>`
    case 6:
      return html`<h6 class="name" part="name">${words}</h6>`
    default:
      return html`<h3 class="name" part="name">${words}</h3>`
  }
}
