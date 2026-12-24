// One field of <st-sign-in>, drawn in the page. A password can be shown as it
// is typed, which is why no form asks for it twice; a new one says its rule
// before anything is typed. Not a public entry.
import { html, nothing } from 'lit'
import type { TemplateResult } from 'lit'

/** Shows the password beside the pressed button, or hides it again. */
function reveal(event: Event): void {
  const button = event.currentTarget as HTMLButtonElement
  show(button, button.parentElement?.querySelector('input')?.type === 'password')
}

/** Hides what a form shows, so a browser saves it as a password and nobody reads it while it is sent. */
export function hidePasswords(form: HTMLFormElement): void {
  for (const button of form.querySelectorAll<HTMLButtonElement>('[part="reveal"]'))
    show(button, false)
}

function show(button: HTMLButtonElement, shown: boolean): void {
  const input = button.parentElement?.querySelector('input')
  if (!input) return
  input.type = shown ? 'text' : 'password'
  button.textContent = shown ? 'Hide' : 'Show'
  button.setAttribute('aria-label', shown ? 'Hide password' : 'Show password')
}

export function signInField(
  name: string,
  label: string,
  type: string,
  autocomplete: string,
  extra: { readonly minlength?: number } = {}
): TemplateResult {
  const id = `st-sign-in-${name}`
  const { minlength } = extra
  const password = type === 'password'
  const input = html`<input
    part="input"
    id=${id}
    name=${name}
    type=${type}
    autocomplete=${autocomplete}
    required
    minlength=${minlength ?? nothing}
    maxlength=${password ? 256 : 254}
    spellcheck=${password ? 'false' : nothing}
    autocapitalize=${password ? 'none' : nothing}
    aria-describedby=${minlength === undefined ? nothing : `${id}-hint`}
  />`
  return html`<div part="field">
    <label part="label" for=${id}>${label}</label>
    ${
      password
        ? html`<div part="entry">
            ${input}<button part="reveal" type="button" aria-label="Show password" @click=${reveal}>Show</button>
          </div>`
        : input
    }
    ${minlength === undefined ? nothing : html`<p part="hint" id=${`${id}-hint`}>At least ${minlength} characters.</p>`}
  </div>`
}
