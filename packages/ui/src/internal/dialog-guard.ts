// <st-dialog guard>: what somebody typed in a dialog is not lost to a slip. Once
// anything in it has been changed, a press outside does nothing and Escape asks
// first. Not a public entry.
import type { ReactiveController } from 'lit'
import type { ButtonVariant, StButton } from '../button'
import type { DialogCloseReason, StDialog } from '../dialog'
import '../button'

export class DialogGuard implements ReactiveController {
  readonly #host: StDialog
  #changed = false
  #question: StDialog | undefined

  constructor(host: StDialog) {
    this.#host = host
    host.addController(this)
    // A field in a shadow root lets its `input` out; a picker only its own `change`.
    for (const type of ['input', 'change']) {
      host.addEventListener(type, () => {
        this.#changed = true
      })
    }
  }

  /** It opened afresh: nothing is typed yet. */
  reset(): void {
    this.#changed = false
  }

  /** Whether to stay open for now; for Escape it asks. `drawn` is the <dialog> the element draws itself. */
  holds(reason: DialogCloseReason, drawn: HTMLDialogElement | null): boolean {
    if (!this.#changed || (reason !== 'backdrop' && reason !== 'escape')) return false
    // Chrome closes a modal by itself on a second Escape, whatever was answered. Opened
    // again it stands in front of a question already asked, so that one is asked afresh.
    if (drawn !== null && !drawn.open) {
      this.#drop()
      drawn.showModal()
    }
    if (reason === 'escape' && this.#question === undefined) this.#ask()
    return true
  }

  /** Its dialog left the page: the question about it goes too. */
  hostDisconnected(): void {
    this.#drop()
  }

  #drop(): void {
    this.#question?.remove()
    this.#question = undefined
  }

  // Drawn here rather than by confirmDialog(), which is built on the dialog this guards.
  #ask(): void {
    const question = document.createElement('st-dialog') as StDialog
    question.heading = 'Leave without saving?'
    question.alert = true
    const words = document.createElement('p')
    words.textContent = 'What you typed here would be lost.'
    const stay = action('Keep editing', 'quiet')
    const go = action('Leave', 'danger')
    this.#question = question
    let left = false
    stay.addEventListener('click', () => question.close('button'))
    go.addEventListener('click', () => {
      left = true
      question.close('button')
    })
    question.addEventListener('st-close', () => {
      this.#drop()
      if (!left) return
      this.#changed = false
      this.#host.close()
    })
    question.append(words, stay, go)
    document.body.append(question)
    question.open = true
    void startOn(question, stay)
  }
}

/** Enter pressed in haste keeps what was typed. */
async function startOn(question: StDialog, button: StButton): Promise<void> {
  await question.updateComplete
  await button.updateComplete
  button.focus()
}

function action(label: string, variant: ButtonVariant): StButton {
  const button = document.createElement('st-button') as StButton
  button.slot = 'actions'
  button.variant = variant
  button.textContent = label
  return button
}
