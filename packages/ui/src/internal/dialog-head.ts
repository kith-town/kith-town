// The head and foot of the window <st-dialog> draws, one for every window. The
// head: the way back to the step before, its name, a line on what it is for, and
// the way out at the right. The foot: its buttons. Not a public entry.
import { html, nothing } from 'lit'
import type { TemplateResult } from 'lit'
import { emit } from './element'
import type { StDialog } from '../dialog'

export function dialogHead(host: StDialog): TemplateResult {
  const { heading, about, back, closeLabel } = host
  return html`<header part="header">
    <div class="name">
      ${
        back
          ? html`<button class="back" part="back" type="button" @click=${() => emit(host, 'st-back', null)}>
              <span aria-hidden="true">‹</span> ${back}
            </button>`
          : nothing
      }
      <h2 id="heading" part="heading">${heading}</h2>
      ${about ? html`<p id="about" part="about">${about}</p>` : nothing}
    </div>
    <button class="close" part="close" type="button" aria-label=${closeLabel} @click=${() => host.close('button')}>
      <span aria-hidden="true">×</span>
    </button>
  </header>`
}

export function dialogFoot(host: StDialog): TemplateResult {
  return html`<footer part="actions" ?hidden=${!host.hasActions}>
    <slot name="actions"></slot>
  </footer>`
}
