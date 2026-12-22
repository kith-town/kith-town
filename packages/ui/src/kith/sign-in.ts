// <st-sign-in>: the one sign-in every site shows: sign in, create an account,
// forgot and reset password, and confirm an email, with "Continue with
// Discord" and "Continue with Google" beside the email form. It talks to the
// routes `createAuth` answers (`@kithtown/worker/auth`), so a site only places
// it on its pages and says which ways in it offers (`methods`).
//
// It draws its form in the page, not in a shadow root, so password managers
// see and save it; `@kithtown/ui/kith/sign-in.css` is the kit's look for it (every
// rule in :where(), so the site's own rules win). Parts: heading, for,
// providers, provider, form, field, label, input, submit, switch, message,
// notice.
//
// `view` is what it shows: `sign-in` (the default), `sign-up`, `forgot`,
// `reset` and `verify`. It moves between the first three in place, unless the
// site gives each its own page (`sign-up-href`, `forgot-href`,
// `sign-in-href`). `reset` and `verify` read `?token=` from the address,
// as the emailed links carry it.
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
import { tokens } from '../internal/styles'

/** What <st-sign-in> shows. */
export type SignInView = 'sign-in' | 'sign-up' | 'forgot' | 'reset' | 'verify'

/** A way in it can offer. */
export type SignInMethod = 'email' | 'google' | 'discord'

/** The sign-in routes it calls, each a path on this site. */
export interface SignInPaths {
  readonly discord: string
  readonly google: string
  readonly passwordSignIn: string
  readonly signUp: string
  readonly forgotPassword: string
  readonly resetPassword: string
  readonly verifyEmail: string
}

/** `createAuth`'s own paths, which a site keeps unless it moved them. */
export const SIGN_IN_PATHS: SignInPaths = {
  discord: '/auth/sign-in/',
  google: '/auth/google/sign-in/',
  passwordSignIn: '/auth/password/sign-in/',
  signUp: '/auth/sign-up/',
  forgotPassword: '/auth/password/forgot/',
  resetPassword: '/auth/password/reset/',
  verifyEmail: '/auth/email/verify/'
}

const VIEWS: readonly SignInView[] = ['sign-in', 'sign-up', 'forgot', 'reset', 'verify']

/**
 * A path on this site, or `null`: read as a browser reads it, so never another
 * origin, and never a path a browser takes for `//host` (`/.//host`,
 * `/\\host`, a tab or newline dropped).
 */
export function sitePathOf(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null
  for (const char of raw) if (char.charCodeAt(0) < 0x20 || char === '\x7f') return null
  const base = 'https://site.invalid'
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return null
  }
  if (url.origin !== base || /^\/[/\\]/.test(url.pathname) || /^\/[/\\]/.test(raw)) return null
  return `${url.pathname}${url.search}${url.hash}`
}

/** The path with `to` added to its query, joined by `?` or `&` as it needs. */
function withTo(path: string, to: string | null): string {
  if (to === null) return path
  return `${path}${path.includes('?') ? '&' : '?'}to=${encodeURIComponent(to)}`
}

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
    retry: { state: true }
  }

  /** What it shows. Defaults to `sign-in`. */
  declare view: SignInView
  /** The ways in it offers, space-separated, in order: `email google discord`. Defaults to `email discord`. */
  declare methods: string
  /** This site's name, for the heading: `Kith.town`. */
  declare site: string | undefined
  /** Whose account this is, where it is not this site's own: `Kith.town`. */
  declare account: string | undefined
  /** On a central site, each sibling's name by its `?site=` key. */
  declare sites: Readonly<Record<string, string>> | undefined
  /** Where to go after signing in. Defaults to the address's `?to=`, else `/`. */
  declare to: string | undefined
  /** The emailed link's token. Defaults to the address's `?token=`. */
  declare token: string | undefined
  declare signInHref: string | undefined
  declare signUpHref: string | undefined
  declare forgotHref: string | undefined
  /** The site's `cookiePrefix`: with it, a sign-in a new password took off says so. */
  declare cookiePrefix: string | undefined
  /** The routes, where the site moved any. */
  declare paths: Partial<SignInPaths> | undefined
  declare busy: boolean
  declare status: Status
  declare verified: boolean
  /** Confirming could not reach the site: offer to try again. */
  declare retry: boolean

  #verifying = false

  constructor() {
    super()
    this.view = 'sign-in'
    this.methods = 'email discord'
    this.busy = false
    this.status = null
    this.verified = false
    this.retry = false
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
      // Belt to the keyed form: should the old inputs be reused, they go
      // empty, so what was typed never shows in another view's field.
      // (Never on the server, whose shim has no querySelectorAll.)
      if (this.hasUpdated)
        for (const input of this.querySelectorAll('form[part="form"] input')) {
          ;(input as HTMLInputElement).value = ''
        }
      this.status =
        this.view === 'sign-in'
          ? this.#takenOff()
          : (this.view === 'reset' || this.view === 'verify') && this.#emailToken() === null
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

  #offers(method: SignInMethod): boolean {
    return (this.methods ?? 'email discord').split(/\s+/).includes(method)
  }

  #takenOff(): Status {
    if (!this.cookiePrefix || typeof document === 'undefined') return null
    const name = `${this.cookiePrefix}_linked=`
    const value = document.cookie
      .split('; ')
      .find(c => c.startsWith(name))
      ?.slice(name.length)
    // Said once: the cookie goes as soon as it is read.
    // biome-ignore lint/suspicious/noDocumentCookie: one fixed expiry, and the Cookie Store API is not in every browser a site serves
    if (value !== undefined) document.cookie = `${name}; Path=/; Max-Age=0`
    return value === 'taken-off'
      ? {
          tone: 'error',
          text: 'That sign-in was taken off your account when its password changed. Sign in with your email, then attach it again from your account.'
        }
      : null
  }

  async #post(path: string, body: Record<string, unknown>): Promise<Response | null> {
    try {
      return await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body)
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

  async #submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (this.busy) return
    const form = event.currentTarget as HTMLFormElement
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>
    const to = this.destination ?? undefined
    this.busy = true
    this.status = null
    try {
      if (this.view === 'forgot') {
        const res = await this.#post(this.#path('forgotPassword'), { email: data.email })
        if (res === null) return
        this.status = res.ok
          ? {
              tone: 'ok',
              text: 'If an account uses that address, a link to reset its password is on its way. It works for an hour.'
            }
          : { tone: 'error', text: await this.#problem(res) }
        return
      }
      if ((this.view === 'sign-up' || this.view === 'reset') && data.password !== data.confirm) {
        this.status = { tone: 'error', text: 'The two passwords don’t match.' }
        return
      }
      const [path, body] =
        this.view === 'sign-up'
          ? [
              this.#path('signUp'),
              { name: data.name, email: data.email, password: data.password, to }
            ]
          : this.view === 'reset'
            ? [
                this.#path('resetPassword'),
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
        this.status = { tone: 'error', text: await this.#problem(res) }
        return
      }
      // Made, but signed in only once the address is confirmed (a relayed sign-up).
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
      if (this.view === 'reset' || (this.view === 'sign-in' && this.#relayConfirm() !== null))
        this.#keep(null)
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
      // Signing in to confirm an email comes back to this page to finish.
      if (this.view === 'verify' && this.to === undefined) this.to = location.pathname
      this.view = view
    }
  }

  #switch(view: SignInView, href: string | undefined, words: string): TemplateResult {
    const query = new URLSearchParams()
    // Signing in to confirm an email comes back to this page to finish.
    const to = this.view === 'verify' ? location.pathname : this.destination
    const site = this.#query('site')
    if (to !== null) query.set('to', to)
    if (site !== null) query.set('site', site)
    const search = query.toString()
    const tail = search ? `?${search}` : ''
    return html`<a part="switch" href=${href ? `${href}${tail}` : `#${view}`} @click=${this.#show(view, href)}
      >${words}</a
    >`
  }

  #providers(): TemplateResult | typeof nothing {
    if (this.view !== 'sign-in' && this.view !== 'sign-up') return nothing
    const to = this.destination
    const offered = (['discord', 'google'] as const).filter(m => this.#offers(m))
    if (offered.length === 0) return nothing
    return html`<div part="providers">
      ${offered.map(
        m =>
          html`<a part="provider" data-provider=${m} href=${withTo(this.#path(m), to)}
            >Continue with ${m === 'discord' ? 'Discord' : 'Google'}</a
          >`
      )}
    </div>`
  }

  #field(
    name: string,
    label: string,
    type: string,
    autocomplete: string,
    extra: { minlength?: number } = {}
  ): TemplateResult {
    const id = `st-sign-in-${name}`
    return html`<div part="field">
      <label part="label" for=${id}>${label}</label>
      <input
        part="input"
        id=${id}
        name=${name}
        type=${type}
        autocomplete=${autocomplete}
        required
        minlength=${extra.minlength ?? nothing}
        maxlength=${type === 'password' ? 256 : 254}
      />
    </div>`
  }

  #form(): TemplateResult | typeof nothing {
    if (this.view === 'verify') return nothing
    if (this.view === 'reset' && this.#emailToken() === null) return nothing
    const email = this.#offers('email')
    if (!email && this.view !== 'reset') return nothing
    const fields =
      this.view === 'sign-up'
        ? [
            this.#field('name', 'Name', 'text', 'nickname'),
            this.#field('email', 'Email', 'email', 'email'),
            this.#field('password', 'Password', 'password', 'new-password', { minlength: 8 }),
            this.#field('confirm', 'Password again', 'password', 'new-password', { minlength: 8 })
          ]
        : this.view === 'forgot'
          ? [this.#field('email', 'Email', 'email', 'email')]
          : this.view === 'reset'
            ? [
                this.#field('password', 'New password', 'password', 'new-password', {
                  minlength: 8
                }),
                this.#field('confirm', 'New password again', 'password', 'new-password', {
                  minlength: 8
                })
              ]
            : [
                this.#field('email', 'Email', 'email', 'username'),
                this.#field('password', 'Password', 'password', 'current-password')
              ]
    const submit = {
      'sign-in': 'Sign in',
      'sign-up': 'Create account',
      forgot: 'Send the link',
      reset: 'Set password',
      verify: ''
    }[this.view]
    // POST even should the handler be missed, so a password never lands in an address.
    // Keyed by view: switching views draws new inputs, never carrying one's text into another.
    return html`${keyed(
      this.view,
      html`<form
      part="form"
      method="post"
      @submit=${this.#submit}
      aria-busy=${this.busy ? 'true' : 'false'}
    >
      ${fields}
      <button part="submit" type="submit" ?disabled=${this.busy}>${submit}</button>
    </form>`
    )}`
  }

  #switches(): TemplateResult | typeof nothing {
    if (!this.#offers('email')) return nothing
    if (this.view === 'sign-in')
      return html`<p>
        ${this.#switch('forgot', this.forgotHref, 'Forgot your password?')}
        ${this.#switch('sign-up', this.signUpHref, 'Create an account')}
      </p>`
    if (this.view === 'verify' && !this.verified && this.status !== null)
      return html`<p>${this.#switch('sign-in', this.signInHref, 'Sign in')}</p>`
    if (this.view === 'sign-up' || this.view === 'forgot')
      return html`<p>${this.#switch('sign-in', this.signInHref, 'Back to sign in')}</p>`
    return nothing
  }

  override render(): TemplateResult {
    // The server draws no form: it would work only once the script runs.
    if (typeof location === 'undefined') return html``
    const place = this.for ?? this.site
    const heading = {
      'sign-in': place ? `Sign in to ${place}` : 'Sign in',
      'sign-up': place ? `Create your ${place} account` : 'Create an account',
      forgot: 'Reset your password',
      reset: 'Choose a new password',
      verify: this.verified ? 'Email confirmed' : 'Confirming your email…'
    }[this.view]
    return html`<h1 part="heading">${heading}</h1>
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
      ${this.#providers()} ${this.#form()}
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
