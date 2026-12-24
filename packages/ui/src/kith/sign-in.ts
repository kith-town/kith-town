// <st-sign-in>: the one sign-in every site shows: sign in, create an account,
// forgot and reset password, and confirm an email, with "Sign in with
// Discord" and "Sign in with Google" (each in that company's own button)
// beside the email form. It talks to the
// routes `createAuth` answers (`@kithtown/worker/auth`), so a site only places
// it on its pages and says which ways in it offers (`methods`).
//
// It draws its form in the page, not in a shadow root, so password managers
// see and save it; `@kithtown/ui/kith/sign-in.css` is the kit's look for it (every
// rule in :where(), so the site's own rules win). Parts: heading, reason, for,
// providers, provider, form, field, label, entry, input, reveal, hint, submit,
// switch, message, notice, error, views, view.
//
// `view` is what it shows: `sign-in` (the default), `sign-up`, `forgot`,
// `reset`, `verify` and `add-password` (for an account made without one). It
// moves between the first three in place, unless the site gives each its own
// page (`sign-up-href`, `forgot-href`, `sign-in-href`). `reset`, `verify` and `add-password` read `?token=` from
// the address, as the emailed links carry it.
//
// After any sign-in it goes to `to`: a path on this site, by default the
// address's own `?to=`, else `/`. It fires `st-signed-in` with `{ to }` first;
// cancel it to go somewhere yourself. On a central site signing visitors in for
// a sibling, `sites` names each sibling (`{"su":"SalvageUnion.io"}`) and the
// address's `?site=` picks one: the heading then names that site, so its
// players never need to know whose sign-in it is. An unknown `?site=` is
// ignored, never shown.
//
// A game site that signs in through a central site on its own page (the
// kit's `handOff.relay`) sets `account` to the central site's name, so the
// page says whose account it is, and points `paths` at its relay. There a
// sign-up answers 202 with a message (confirm the address, then sign in), and
// signing in with an emailed confirm link's `?token=` held confirms the address.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { StElement, define, emit } from '../internal/element'
import { fieldProblems, hidePasswords, signInField } from '../internal/sign-in-field'
import { SIGN_IN_PATHS } from '../internal/sign-in-paths'
import type { SignInPaths } from '../internal/sign-in-paths'
import { FROM_EMAIL, SIGNED_IN, submitWords, VIEWS, viewHeading } from '../internal/sign-in-views'
import type { SignInView } from '../internal/sign-in-views'
import { sitePathOf, withTo } from '../internal/site-path'
import { tokens } from '../internal/styles'

export { SIGN_IN_PATHS, sitePathOf }
export type { SignInPaths, SignInView }

/** A way in it can offer. */
export type SignInMethod = 'email' | 'google' | 'discord'

type Status = { readonly tone: 'error' | 'ok'; readonly text: string } | null

export class StSignIn extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    view: { type: String, reflect: true },
    methods: { type: String },
    site: { type: String },
    account: { type: String },
    heading: { type: String },
    reason: { type: String },
    sites: { type: Object },
    to: { type: String },
    token: { type: String },
    signInHref: { type: String, attribute: 'sign-in-href' },
    signUpHref: { type: String, attribute: 'sign-up-href' },
    forgotHref: { type: String, attribute: 'forgot-href' },
    cookiePrefix: { type: String, attribute: 'cookie-prefix' },
    paths: { attribute: false },
    busy: { state: true },
    status: { state: true },
    verified: { state: true },
    retry: { state: true },
    wrong: { state: true }
  }

  /** What it shows. Defaults to `sign-in`. */
  declare view: SignInView
  /** The ways in it offers, space-separated, in order: `email google discord`. Defaults to `email discord`. */
  declare methods: string
  /** This site's name, for the heading: `Kith.town`. */
  declare site: string | undefined
  /** Whose account this is, where it is not this site's own: `Kith.town`. */
  declare account: string | undefined
  /**
   * What the page is for, in place of "Sign in to …": "Join The Rust Road". Somebody sent here on
   * the way to something may have an account or not, so making one and signing in stand side by
   * side over the form.
   */
  declare heading: string | undefined
  /** Under the heading, what happens once they have signed in, or why they were sent here. */
  declare reason: string | undefined
  /** On a central site, each sibling's name by its `?site=` key. */
  declare sites: Readonly<Record<string, string>> | undefined
  /** Where to go after signing in. Defaults to the address's `?to=`, else `/`. */
  declare to: string | undefined
  /** The emailed link's token. Defaults to the address's `?token=`. */
  declare token: string | undefined
  declare signInHref: string | undefined
  declare signUpHref: string | undefined
  declare forgotHref: string | undefined
  /** @deprecated Not read: a new password no longer takes a sign-in off. */
  declare cookiePrefix: string | undefined
  /** The routes, where the site moved any. */
  declare paths: Partial<SignInPaths> | undefined
  declare busy: boolean
  declare status: Status
  declare verified: boolean
  /** Confirming could not reach the site: offer to try again. */
  declare retry: boolean
  /** What is wrong with each field, by its name, since the form was last sent. */
  declare wrong: Readonly<Record<string, string>>

  #verifying = false

  constructor() {
    super()
    this.view = 'sign-in'
    this.methods = 'email discord'
    this.busy = false
    this.status = null
    this.verified = false
    this.retry = false
    this.wrong = {}
  }

  // The first draw waits a frame: a framework hydrating server-rendered markup
  // around the element finishes before the form appears in the page.
  protected override async scheduleUpdate(): Promise<void> {
    if (!this.hasUpdated && typeof requestAnimationFrame !== 'undefined')
      await new Promise(resolve => requestAnimationFrame(resolve))
    super.scheduleUpdate()
  }

  // In the page, so password managers find the form. A server-rendered copy's
  // shadow root keeps only a slot, so the live form shows through it.
  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    if (this.shadowRoot && typeof document !== 'undefined')
      this.shadowRoot.replaceChildren(document.createElement('slot'))
    return this
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // Out of the address bar and history once read, so it is not shared,
    // bookmarked or sent on as a referrer; kept for this tab (same-origin
    // scripts can read it there) until used, so a reload, or signing in first
    // to confirm, still finds it.
    const token = this.#query('token')
    if (token !== null && typeof history !== 'undefined') {
      this.#keep(token)
      const url = new URL(location.href)
      url.searchParams.delete('token')
      history.replaceState(history.state, '', url.href)
    }
  }

  protected override updated(): void {
    // Once the properties have settled (a wrapper sets `paths` after connecting).
    if (
      this.view === 'verify' &&
      !this.#verifying &&
      !this.verified &&
      !this.retry &&
      this.status === null
    )
      void this.#verify()
  }

  get #tokenKey(): string {
    return `st-sign-in-token:${typeof location === 'undefined' ? '' : location.pathname}`
  }

  // This page's own copy, for browsers that refuse storage.
  #held: string | null = null

  #keep(token: string | null): void {
    this.#held = token
    try {
      if (token === null) sessionStorage.removeItem(this.#tokenKey)
      else sessionStorage.setItem(this.#tokenKey, token)
    } catch {
      // Storage refused (private mode): this page still has it, but a reload
      // needs the link opened again.
    }
  }

  #emailToken(): string | null {
    if (this.token) return this.token
    if (this.#held !== null) return this.#held
    try {
      return sessionStorage.getItem(this.#tokenKey)
    } catch {
      return null
    }
  }

  /** The emailed confirm link a relaying site's sign-in sends (`account` set), or `null`. */
  #relayConfirm(): string | null {
    return this.account ? this.#emailToken() : null
  }

  static readonly #noToken: Status = {
    tone: 'error',
    text: 'This page needs the link from your email. Open it again from there.'
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!VIEWS.includes(this.view)) this.view = 'sign-in'
    if (changed.has('view')) {
      this.wrong = {}
      // Belt to the keyed form: should the old inputs be reused, they go
      // empty, so what was typed never shows in another view's field.
      // (Never on the server, whose shim has no querySelectorAll.)
      if (this.hasUpdated)
        for (const input of this.querySelectorAll('form[part="form"] input')) {
          ;(input as HTMLInputElement).value = ''
        }
      this.status =
        this.view === 'sign-in'
          ? null
          : FROM_EMAIL.includes(this.view) && this.#emailToken() === null
            ? StSignIn.#noToken
            : null
    }
  }

  #query(name: string): string | null {
    return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name)
  }

  #path(name: keyof SignInPaths): string {
    return this.paths?.[name] ?? SIGN_IN_PATHS[name]
  }

  /** Where a sign-in leads: `to`, else the address's `?to=`; `null` leaves it to the site (its front door). */
  get destination(): string | null {
    return sitePathOf(this.to) ?? sitePathOf(this.#query('to'))
  }

  /** The sibling the visitor signs in for, by `?site=`, when `sites` names it. */
  get for(): string | null {
    const key = this.#query('site')
    const sites = this.sites
    return key !== null && sites && Object.hasOwn(sites, key) ? (sites[key] ?? null) : null
  }

  /** This page with its own way on, which signing in first must not lose. */
  #thisPage = (): string => withTo(location.pathname, this.destination)

  #offers(method: SignInMethod): boolean {
    return (this.methods ?? 'email discord').split(/\s+/).includes(method)
  }

  async #post(path: string, body: Record<string, unknown>): Promise<Response | null> {
    try {
      return await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        // Longer than a site's Worker waits on whoever it asks, so its answer comes first.
        signal: AbortSignal.timeout(20_000)
      })
    } catch {
      this.status = {
        tone: 'error',
        text: 'Couldn’t reach the site. Check your connection and try again.'
      }
      return null
    }
  }

  async #problem(res: Response): Promise<string> {
    const body = (await res.json().catch(() => null)) as { errorMessage?: unknown } | null
    return typeof body?.errorMessage === 'string'
      ? body.errorMessage
      : 'Something went wrong. Try again.'
  }

  #go(to: string | null): void {
    const target = sitePathOf(to) ?? this.destination ?? '/'
    if (!emit(this, 'st-signed-in', { to: target }, true)) return
    location.assign(target)
  }

  /** A field said to be wrong is looked at again as it is typed in, so it never says so once it is right. */
  #typed(event: InputEvent): void {
    const { name } = event.target as HTMLInputElement
    if (this.wrong[name] === undefined) return
    const { [name]: _, ...others } = this.wrong
    const said = fieldProblems(event.currentTarget as HTMLFormElement)[name]
    this.wrong = said === undefined ? others : { ...this.wrong, [name]: said }
  }

  async #submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (this.busy) return
    const form = event.currentTarget as HTMLFormElement
    this.wrong = fieldProblems(form)
    const [first] = Object.keys(this.wrong)
    if (first !== undefined) {
      this.status = null
      // Described by what is wrong with it by the time it is read out.
      await this.updateComplete
      form.querySelector<HTMLInputElement>(`input[name="${first}"]`)?.focus()
      return
    }
    hidePasswords(form)
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>
    const to = this.destination ?? undefined
    this.busy = true
    this.status = null
    try {
      if (this.view === 'forgot') {
        const res = await this.#post(this.#path('forgotPassword'), { email: data.email, to })
        if (res === null) return
        this.status = res.ok
          ? {
              tone: 'ok',
              text: 'If an account uses that address, a link to reset its password is on its way. It works for an hour.'
            }
          : { tone: 'error', text: await this.#problem(res) }
        return
      }
      const [path, body] =
        this.view === 'sign-up'
          ? [
              this.#path('signUp'),
              { name: data.name, email: data.email, password: data.password, to }
            ]
          : this.view === 'reset' || this.view === 'add-password'
            ? [
                this.#path(this.view === 'reset' ? 'resetPassword' : 'addPassword'),
                { token: this.#emailToken(), password: data.password, to }
              ]
            : [
                this.#path('passwordSignIn'),
                {
                  email: data.email,
                  password: data.password,
                  to,
                  // On a relaying site, an emailed confirm link held: signing in confirms the address.
                  ...(this.#relayConfirm() === null ? {} : { confirm: this.#relayConfirm() })
                }
              ]
      const res = await this.#post(path, body)
      if (res === null) return
      if (!res.ok) {
        // A spent or expired link is forgotten, so a reload asks for a new one.
        if (this.view === 'reset' && res.status === 410) this.#keep(null)
        this.status = {
          tone: 'error',
          text:
            this.view === 'add-password' && res.status === 401
              ? 'Sign in to the account first: you’ll come back here to choose the password.'
              : await this.#problem(res)
        }
        return
      }
      if (
        FROM_EMAIL.includes(this.view) ||
        (this.view === 'sign-in' && this.#relayConfirm() !== null)
      )
        this.#keep(null)
      // Done, not signed in: a relayed sign-up to confirm, or a new password (its link spent).
      if (res.status === 202) {
        const said = (await res.json().catch(() => null)) as { message?: unknown } | null
        this.status = {
          tone: 'ok',
          text:
            typeof said?.message === 'string'
              ? said.message
              : 'Check your email to confirm your address, then sign in.'
        }
        return
      }
      const answer = (await res.json().catch(() => null)) as { to?: unknown } | null
      this.#go(typeof answer?.to === 'string' ? answer.to : (to ?? null))
    } finally {
      this.busy = false
    }
  }

  async #verify(): Promise<void> {
    if (this.#verifying) return
    if (this.#emailToken() === null) {
      this.status = StSignIn.#noToken
      return
    }
    this.#verifying = true
    this.retry = false
    this.status = null
    try {
      const res = await this.#post(this.#path('verifyEmail'), { token: this.#emailToken() })
      if (res === null) this.retry = true
      else if (res.ok) {
        this.#keep(null)
        this.verified = true
      } else if (res.status === 401)
        this.status = {
          tone: 'error',
          text: 'Sign in to the account first: you’ll come back here to confirm it.'
        }
      // Kept on a 410 too: the site answers that for a link meant for another
      // account, which signing in to the right one still confirms.
      else this.status = { tone: 'error', text: await this.#problem(res) }
    } finally {
      this.#verifying = false
    }
  }

  #show(view: SignInView, href: string | undefined): (event: Event) => void {
    return event => {
      if (href) return
      event.preventDefault()
      // Signing in to finish what an email started comes back to this page.
      if (SIGNED_IN.includes(this.view) && this.to === undefined) this.to = this.#thisPage()
      this.view = view
    }
  }

  #switch(
    view: SignInView,
    href: string | undefined,
    words: string,
    part = 'switch'
  ): TemplateResult {
    const query = new URLSearchParams()
    // Signing in to finish what an email started comes back to this page.
    const to = SIGNED_IN.includes(this.view) ? this.#thisPage() : this.destination
    const site = this.#query('site')
    if (to !== null) query.set('to', to)
    if (site !== null) query.set('site', site)
    const search = query.toString()
    const tail = search ? `?${search}` : ''
    const here = view === this.view
    return html`<a part=${part} aria-current=${here ? 'true' : nothing} href=${href ? `${href}${tail}` : `#${view}`} @click=${this.#show(view, href)}
      >${words}</a
    >`
  }

  #providers(): TemplateResult | typeof nothing {
    if (!this.#asks) return nothing
    const to = this.destination
    const offered = (['discord', 'google'] as const).filter(m => this.#offers(m))
    if (offered.length === 0) return nothing
    // Google's guidelines allow both; "Continue" where the account is being made.
    const verb = this.view === 'sign-in' && !this.heading ? 'Sign in' : 'Continue'
    return html`<div part="providers">
      ${offered.map(
        m =>
          html`<a part="provider" data-provider=${m} href=${withTo(this.#path(m), to)}
            >${verb} with ${m === 'discord' ? 'Discord' : 'Google'}</a
          >`
      )}
    </div>`
  }

  /** On the way to something (`heading`): make an account, or sign in to the one they have. */
  #views(): TemplateResult | typeof nothing {
    if (!this.heading || !this.#asks || !this.#offers('email')) return nothing
    return html`<nav part="views" aria-label="Your account">
      ${this.#switch('sign-up', this.signUpHref, 'Create account', 'view')}
      ${this.#switch('sign-in', this.signInHref, 'Sign in', 'view')}
    </nav>`
  }

  /** Whether it is asking who they are: signing in, or making an account. */
  get #asks(): boolean {
    return this.view === 'sign-in' || this.view === 'sign-up'
  }

  #form(): TemplateResult | typeof nothing {
    if (this.view === 'verify') return nothing
    const setting = this.view === 'reset' || this.view === 'add-password'
    if (setting && this.#emailToken() === null) return nothing
    const email = this.#offers('email')
    if (!email && !setting) return nothing
    const fresh = { minlength: 8 }
    const field = (
      name: string,
      label: string,
      type: string,
      autocomplete: string,
      extra: { readonly minlength?: number } = {}
    ): TemplateResult =>
      signInField(name, label, type, autocomplete, { ...extra, wrong: this.wrong[name] })
    const fields =
      this.view === 'sign-up'
        ? [
            field('name', 'Name', 'text', 'nickname'),
            field('email', 'Email', 'email', 'email'),
            field('password', 'Password', 'password', 'new-password', fresh)
          ]
        : this.view === 'forgot'
          ? [field('email', 'Email', 'email', 'email')]
          : setting
            ? [
                field(
                  'password',
                  this.view === 'reset' ? 'New password' : 'Password',
                  'password',
                  'new-password',
                  fresh
                )
              ]
            : [
                field('email', 'Email', 'email', 'username'),
                field('password', 'Password', 'password', 'current-password')
              ]
    // Marked, and to sign in named, as the way in by email only beside another.
    const beside = this.#asks && (this.#offers('discord') || this.#offers('google'))
    const submit = submitWords(this.view, beside)
    // POST even should the handler be missed, so a password never lands in an address.
    // Keyed by view: switching views draws new inputs, never carrying one's text into another.
    return html`${keyed(
      this.view,
      html`<form
      part="form"
      method="post"
      novalidate
      @submit=${this.#submit}
      @input=${this.#typed}
      aria-busy=${this.busy ? 'true' : 'false'}
    >
      ${fields}
      <button part="submit" type="submit" data-method=${beside ? 'email' : nothing} ?disabled=${this.busy}>${submit}</button>
    </form>`
    )}`
  }

  #switches(): TemplateResult | typeof nothing {
    if (!this.#offers('email')) return nothing
    if (this.view === 'sign-in')
      return html`<p>
        ${this.#switch('forgot', this.forgotHref, 'Forgot your password?')}
        ${this.heading ? nothing : this.#switch('sign-up', this.signUpHref, 'Create an account')}
      </p>`
    if (FROM_EMAIL.includes(this.view) && !this.verified && this.status !== null)
      return html`<p>${this.#switch('sign-in', this.signInHref, 'Sign in')}</p>`
    if (this.view === 'forgot' || (this.view === 'sign-up' && !this.heading))
      return html`<p>${this.#switch('sign-in', this.signInHref, 'Back to sign in')}</p>`
    return nothing
  }

  override render(): TemplateResult {
    // The server draws no form: it would work only once the script runs.
    if (typeof location === 'undefined') return html``
    const place = this.for ?? this.site
    const heading = viewHeading(this.view, place, this.verified)
    return html`<h1 part="heading">${(this.#asks && this.heading) || heading}</h1>
      ${this.reason && this.#asks ? html`<p part="reason">${this.reason}</p>` : nothing}
      ${
        this.for !== null && this.site
          ? html`<p part="for">One account for ${this.for} and its sibling sites, kept by ${this.site}.</p>`
          : this.account
            ? html`<p part="for">This is your ${this.account} account: one sign-in for every ${this.account} site.</p>`
            : nothing
      }
      ${
        this.view === 'sign-in' && this.#relayConfirm() !== null && this.status === null
          ? html`<p part="notice">Sign in to confirm your email address.</p>`
          : nothing
      }
      ${this.#providers()} ${this.#views()} ${this.#form()}
      ${
        this.verified
          ? html`<p part="notice">
            Thanks: your address is confirmed. <a href=${this.destination ?? '/'}>Carry on</a>
          </p>`
          : nothing
      }
      <p part="message" role=${this.status?.tone === 'error' ? 'alert' : 'status'} data-tone=${this.status?.tone ?? nothing}
        >${this.status?.text ?? nothing}</p
      >
      ${
        this.retry
          ? html`<button part="submit" type="button" @click=${() => this.#verify()}>Try again</button>`
          : nothing
      }
      ${this.#switches()}`
  }
}

define('st-sign-in', StSignIn)

declare global {
  interface HTMLElementTagNameMap {
    'st-sign-in': StSignIn
  }
}
