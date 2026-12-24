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

/** What stops a form being sent, by each field's name, in the order they stand. */
export function fieldProblems(form: HTMLFormElement): Record<string, string> {
  const wrong: Record<string, string> = {}
  for (const input of form.querySelectorAll<HTMLInputElement>('input[part="input"]')) {
    const said = problem(input)
    if (said !== null) wrong[input.name] = said
  }
  return wrong
}

function problem(input: HTMLInputElement): string | null {
  const { name, value } = input
  if (name === 'password') {
    if (value === '') return 'Type a password.'
    // Counted here: a browser calls only a value somebody typed too short, not one it filled in.
    const least = Number(input.getAttribute('minlength') ?? 0)
    const missing = least - value.length
    return missing > 0 ? `At least ${least} characters: ${missing} more to go.` : null
  }
  if (value.trim() === '') return name === 'email' ? 'Type your email address.' : 'Type your name.'
  if (name === 'email' && !/^[^\s@]+@[^\s@]+$/.test(value.trim()))
    return 'That isn’t a whole email address, like name@example.com.'
  return null
}

export function signInField(
  name: string,
  label: string,
  type: string,
  autocomplete: string,
  extra: { readonly minlength?: number; readonly wrong?: string | undefined } = {}
): TemplateResult {
  const id = `st-sign-in-${name}`
  const { minlength, wrong } = extra
  const said = wrong ?? (minlength === undefined ? undefined : `At least ${minlength} characters.`)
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
    aria-invalid=${wrong === undefined ? nothing : 'true'}
    aria-describedby=${said === undefined ? nothing : `${id}-hint`}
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
    ${said === undefined ? nothing : html`<p part=${wrong === undefined ? 'hint' : 'error'} id=${`${id}-hint`}>${said}</p>`}
  </div>`
}
