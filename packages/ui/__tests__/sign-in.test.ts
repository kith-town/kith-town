import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import '../src/kith/sign-in'
import type { StSignIn } from '../src/kith/sign-in'
import { sitePathOf } from '../src/kith/sign-in'

let calls: { url: string; body: Record<string, unknown> }[]
let answer: (url: string) => Response
let went: string[]

beforeEach(() => {
  calls = []
  went = []
  answer = () => Response.json({ to: '/app/' })
  spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
    return answer(String(input))
  }) as unknown as typeof fetch)
})
afterEach(() => {
  ;(globalThis.fetch as unknown as { mockRestore(): void }).mockRestore()
  document.body.replaceChildren()
  sessionStorage.clear()
  setAddress('/')
})

/** happy-dom's own way to change the page's address. */
const setAddress = (path: string): void =>
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
    `https://site.example${path}`
  )

async function mount(markup: string, address = '/sign-in/'): Promise<StSignIn> {
  setAddress(address)
  document.body.innerHTML = markup
  const element = document.body.firstElementChild as StSignIn
  // Go nowhere: record where it would go.
  element.addEventListener('st-signed-in', event => {
    event.preventDefault()
    went.push((event as CustomEvent<{ to: string }>).detail.to)
  })
  await element.updateComplete
  return element
}

const part = (el: Element, name: string): HTMLElement | null =>
  el.querySelector<HTMLElement>(`[part~="${name}"]`)

async function submit(el: StSignIn, values: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(values)) {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)
    if (input === null) throw new Error(`no ${name} field`)
    input.value = value
  }
  part(el, 'form')?.dispatchEvent(new Event('submit', { cancelable: true }))
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
  await el.updateComplete
}

describe('st-sign-in', () => {
  test('draws its form in the page, for password managers', async () => {
    const el = await mount('<st-sign-in site="Kith.town"></st-sign-in>')
    expect(part(el, 'heading')?.textContent).toBe('Sign in to Kith.town')
    expect(el.querySelector('input[name="password"]')?.getAttribute('autocomplete')).toBe(
      'current-password'
    )
    expect(part(el, 'form')?.getAttribute('method')).toBe('post')
  })

  test('signs in by email and goes to the address’s `to`', async () => {
    const el = await mount('<st-sign-in></st-sign-in>', '/sign-in/?to=/campaigns/x/')
    await submit(el, { email: 'wren@example.com', password: 'correct horse' })
    expect(calls[0]?.url).toBe('/auth/password/sign-in/')
    expect(calls[0]?.body).toEqual({
      email: 'wren@example.com',
      password: 'correct horse',
      to: '/campaigns/x/'
    })
    expect(went).toEqual(['/app/'])
  })

  test('never leads off the site', async () => {
    expect(sitePathOf('//evil.example/')).toBeNull()
    expect(sitePathOf('/\\evil.example/')).toBeNull()
    expect(sitePathOf('https://evil.example/')).toBeNull()
    expect(sitePathOf('/\t/evil.example/')).toBeNull()
    expect(sitePathOf('/.//evil.example')).toBeNull()
    expect(sitePathOf('/x/..//evil.example')).toBeNull()
    expect(sitePathOf('/%2e//evil.example')).toBeNull()
    expect(sitePathOf('/ok/?a=1')).toBe('/ok/?a=1')
    answer = () => Response.json({ to: '//evil.example/' })
    const el = await mount('<st-sign-in></st-sign-in>', '/sign-in/?to=//evil.example/')
    await submit(el, { email: 'wren@example.com', password: 'correct horse' })
    expect(calls[0]?.body.to).toBeUndefined()
    expect(went).toEqual(['/'])
  })

  test('says what the site answered when it refuses', async () => {
    answer = () =>
      Response.json(
        { errorMessage: 'That email and password don’t match an account' },
        { status: 401 }
      )
    const el = await mount('<st-sign-in></st-sign-in>')
    await submit(el, { email: 'wren@example.com', password: 'nope nope' })
    expect(part(el, 'message')?.textContent).toBe('That email and password don’t match an account')
    expect(part(el, 'message')?.getAttribute('role')).toBe('alert')
    expect(went).toEqual([])
  })

  test('creates an account from one password', async () => {
    const el = await mount('<st-sign-in view="sign-up"></st-sign-in>')
    await submit(el, {
      name: 'Wren',
      email: 'wren@example.com',
      password: 'abcdefgh'
    })
    expect(calls[0]?.url).toBe('/auth/sign-up/')
    expect(calls[0]?.body).toEqual({
      name: 'Wren',
      email: 'wren@example.com',
      password: 'abcdefgh'
    })
  })

  test('shows the password on request, and hides it again as the form is sent', async () => {
    const el = await mount('<st-sign-in view="sign-up"></st-sign-in>')
    const box = el.querySelector<HTMLInputElement>('input[name="password"]')
    expect(box?.type).toBe('password')
    expect(part(el, 'hint')?.id).toBe(box?.getAttribute('aria-describedby') ?? 'none')
    part(el, 'reveal')?.click()
    await el.updateComplete
    expect(box?.type).toBe('text')
    await submit(el, { name: 'Wren', email: 'wren@example.com', password: 'abcdefgh' })
    expect(box?.type).toBe('password')
  })

  test('says under each field what is wrong with it, and sends nothing', async () => {
    const el = await mount('<st-sign-in view="sign-up"></st-sign-in>')
    await submit(el, { name: 'Wren', email: 'wren', password: 'abc' })
    expect(calls).toEqual([])
    const box = (name: string) => el.querySelector<HTMLInputElement>(`input[name="${name}"]`)
    const said = (name: string) =>
      el.querySelector(`#${box(name)?.getAttribute('aria-describedby') ?? 'none'}`)?.textContent
    expect(box('name')?.hasAttribute('aria-invalid')).toBe(false)
    expect(box('email')?.getAttribute('aria-invalid')).toBe('true')
    expect(said('email')).toContain('whole email address')
    expect(said('password')).toBe('At least 8 characters: 5 more to go.')
    expect(document.activeElement).toBe(box('email'))
    // Looked at again as it is typed in, each on its own.
    const type = async (name: string, value: string) => {
      const input = box(name)
      if (input) input.value = value
      input?.dispatchEvent(new Event('input', { bubbles: true }))
      await el.updateComplete
    }
    await type('password', 'abcdef')
    expect(said('password')).toBe('At least 8 characters: 2 more to go.')
    await type('password', 'abcdefgh')
    expect(box('password')?.hasAttribute('aria-invalid')).toBe(false)
    expect(box('email')?.getAttribute('aria-invalid')).toBe('true')
    await submit(el, { email: 'wren@example.com', password: 'abcdefgh' })
    expect(calls).toHaveLength(1)
    expect(said('password')).toBe('At least 8 characters.')
  })

  test('on the way to something it says what, with both ways in side by side', async () => {
    const el = await mount(
      '<st-sign-in view="sign-up" site="Kith.town" heading="Join The Rust Road" sign-in-href="/sign-in/"></st-sign-in>',
      '/sign-up/?to=/games/rust-road'
    )
    expect(part(el, 'heading')?.textContent).toBe('Join The Rust Road')
    const views = [...el.querySelectorAll('[part="view"]')]
    expect(views.map(view => view.textContent?.trim())).toEqual(['Create account', 'Sign in'])
    expect(views.map(view => view.getAttribute('aria-current'))).toEqual(['true', null])
    expect(views[1]?.getAttribute('href')).toBe('/sign-in/?to=%2Fgames%2Frust-road')
    expect(part(el, 'switch')).toBeNull()
    el.view = 'forgot'
    await el.updateComplete
    expect(part(el, 'heading')?.textContent).toBe('Reset your password')
    expect(part(el, 'views')).toBeNull()
  })

  test('says why somebody was sent here', async () => {
    const el = await mount('<st-sign-in reason="Sign in to open that campaign."></st-sign-in>')
    expect(part(el, 'reason')?.textContent).toBe('Sign in to open that campaign.')
  })

  test('forgot sends the link and says so the same whether or not there is an account', async () => {
    answer = () => new Response(null, { status: 204 })
    const el = await mount('<st-sign-in view="forgot"></st-sign-in>')
    await submit(el, { email: 'wren@example.com' })
    expect(calls[0]?.url).toBe('/auth/password/forgot/')
    expect(part(el, 'message')?.textContent).toContain('If an account uses that address')
  })

  test('reset reads the emailed token', async () => {
    const el = await mount(
      '<st-sign-in view="reset"></st-sign-in>',
      '/reset-password/?token=abc123'
    )
    await submit(el, { password: 'a whole new one' })
    expect(calls[0]?.url).toBe('/auth/password/reset/')
    expect(calls[0]?.body).toEqual({ token: 'abc123', password: 'a whole new one' })
    // Out of the address bar once read.
    expect(location.search).toBe('')
    expect(went).toEqual(['/app/'])
  })

  test('add-password sets one from the emailed link, and signing in first comes back to it', async () => {
    const el = await mount(
      '<st-sign-in view="add-password" sign-in-href="/sign-in/"></st-sign-in>',
      '/add-password/?token=abc.def&to=%2Faccount'
    )
    answer = () => Response.json({ errorMessage: 'Sign in' }, { status: 401 })
    await submit(el, { password: 'a whole new one' })
    expect(calls[0]).toEqual({
      url: '/auth/password/add/',
      body: { token: 'abc.def', password: 'a whole new one', to: '/account' }
    })
    expect(part(el, 'message')?.textContent).toContain('Sign in to the account first')
    expect(part(el, 'switch')?.getAttribute('href')).toBe(
      `/sign-in/?${new URLSearchParams({ to: '/add-password/?to=%2Faccount' })}`
    )
    // The link is kept for coming back.
    const back = await mount(
      '<st-sign-in view="add-password"></st-sign-in>',
      '/add-password/?to=%2Faccount'
    )
    answer = () => Response.json({ to: '/account' })
    await submit(back, { password: 'a whole new one' })
    expect(calls[1]?.body.token).toBe('abc.def')
    expect(went).toEqual(['/account'])
  })

  test('verify confirms on arrival, and asks to sign in first when signed out', async () => {
    answer = () => new Response(null, { status: 204 })
    const ok = await mount('<st-sign-in view="verify"></st-sign-in>', '/verify-email/?token=t1')
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await ok.updateComplete
    expect(calls[0]).toEqual({ url: '/auth/email/verify/', body: { token: 't1' } })
    expect(part(ok, 'heading')?.textContent).toBe('Email confirmed')
    answer = () => Response.json({ errorMessage: 'Sign in' }, { status: 401 })
    const out = await mount('<st-sign-in view="verify"></st-sign-in>', '/verify-email/?token=t2')
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await out.updateComplete
    expect(part(out, 'message')?.textContent).toContain('Sign in to the account first')
  })

  test('offers Discord and Google as links that carry `to`', async () => {
    const el = await mount(
      '<st-sign-in methods="google discord email"></st-sign-in>',
      '/sign-in/?to=/x/'
    )
    const links = [...el.querySelectorAll('[part="provider"]')].map(a => a.getAttribute('href'))
    expect(links).toEqual(['/auth/sign-in/?to=%2Fx%2F', '/auth/google/sign-in/?to=%2Fx%2F'])
  })

  test('without email, it is the providers alone', async () => {
    const el = await mount('<st-sign-in methods="discord"></st-sign-in>')
    expect(part(el, 'form')).toBeNull()
    expect(el.querySelectorAll('[part="provider"]')).toHaveLength(1)
  })

  test('names the sibling it signs in for, from `sites`, and ignores one it does not know', async () => {
    const markup = `<st-sign-in site="Kith.town" sites='{"su":"SalvageUnion.io"}'></st-sign-in>`
    const su = await mount(markup, '/sign-in/?site=su&to=/auth/hand-off/')
    expect(part(su, 'heading')?.textContent).toBe('Sign in to SalvageUnion.io')
    expect(part(su, 'for')?.textContent).toContain('your Kith.town account')
    const odd = await mount(markup, '/sign-in/?site=evil')
    expect(part(odd, 'heading')?.textContent).toBe('Sign in to Kith.town')
    expect(part(odd, 'for')).toBeNull()
  })

  test('switching views never carries what was typed into another field', async () => {
    const el = await mount('<st-sign-in></st-sign-in>')
    ;(el.querySelector('input[name="password"]') as HTMLInputElement).value = 'secret words'
    el.view = 'sign-up'
    await el.updateComplete
    for (const input of el.querySelectorAll('input')) expect(input.value).toBe('')
  })

  test('with no `to`, the site picks where a sign-in goes', async () => {
    const el = await mount('<st-sign-in methods="discord email"></st-sign-in>')
    expect(el.querySelector('[part="provider"]')?.getAttribute('href')).toBe('/auth/sign-in/')
  })

  test('moves between sign in, create account and forgot in place, keeping `to` and `site` on links', async () => {
    const el = await mount('<st-sign-in></st-sign-in>')
    ;(el.querySelector('a[href="#sign-up"]') as HTMLAnchorElement).click()
    await el.updateComplete
    expect(el.view).toBe('sign-up')
    const linked = await mount(
      '<st-sign-in sign-up-href="/join/"></st-sign-in>',
      '/sign-in/?site=su&to=/a/'
    )
    expect(linked.querySelector('[part="switch"][href^="/join/"]')?.getAttribute('href')).toBe(
      '/join/?to=%2Fa%2F&site=su'
    )
  })

  test('a reset link survives a reload, and is forgotten once used', async () => {
    const first = await mount(
      '<st-sign-in view="reset"></st-sign-in>',
      '/reset-password/?token=keep1'
    )
    expect(location.search).toBe('')
    first.remove()
    // The reload: same page, the token gone from the address.
    const again = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/')
    await submit(again, { password: 'a whole new one' })
    expect(calls[0]?.body).toEqual({ token: 'keep1', password: 'a whole new one' })
    again.remove()
    const after = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/')
    expect(part(after, 'form')).toBeNull()
    expect(part(after, 'message')?.textContent).toContain('opens from the link in your email')
  })

  test('a spent link is forgotten, so a reload asks for a new one', async () => {
    answer = () => Response.json({ errorMessage: 'This reset link has expired' }, { status: 410 })
    const el = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/?token=old')
    await submit(el, { password: 'a whole new one' })
    expect(part(el, 'message')?.textContent).toContain('expired')
    el.remove()
    const again = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/')
    expect(part(again, 'form')).toBeNull()
  })

  test('a new password that could not sign in says so, forgets the link and leads to sign in', async () => {
    answer = () =>
      Response.json({ message: 'Your password is changed. Sign in with it.' }, { status: 202 })
    const el = await mount(
      '<st-sign-in view="reset" sign-in-href="/sign-in/"></st-sign-in>',
      '/reset-password/?token=once'
    )
    await submit(el, { password: 'a whole new one' })
    expect(part(el, 'message')?.textContent).toContain('Your password is changed')
    expect(part(el, 'message')?.dataset.tone).toBe('ok')
    expect(part(el, 'form')).toBeNull()
    expect(part(el, 'switch')?.getAttribute('href')).toBe('/sign-in/')
    expect(went).toEqual([])
  })

  test('a site that never answers gives the form back', async () => {
    const signal = AbortSignal.timeout.bind(AbortSignal)
    const timeout = spyOn(AbortSignal, 'timeout').mockImplementation(ms => signal(Math.min(ms, 5)))
    ;(globalThis.fetch as unknown as { mockImplementation(f: unknown): void }).mockImplementation(
      (_: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        })
    )
    try {
      const el = await mount('<st-sign-in></st-sign-in>')
      await submit(el, { email: 'a@b.example', password: 'long enough words' })
      await new Promise(resolve => setTimeout(resolve, 20))
      await el.updateComplete
      expect(part(el, 'message')?.textContent).toContain('Couldn’t reach the site')
      expect((part(el, 'submit') as HTMLButtonElement).disabled).toBe(false)
    } finally {
      timeout.mockRestore()
    }
  })

  test('a reset link works where the browser refuses storage', async () => {
    const refuse = spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused')
    })
    try {
      const el = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/?token=p1')
      expect(location.search).toBe('')
      await submit(el, { password: 'a whole new one' })
      expect(calls[0]?.body).toEqual({ token: 'p1', password: 'a whole new one' })
    } finally {
      refuse.mockRestore()
    }
  })

  test('links to the other pages carry a `to` the site set', async () => {
    const el = await mount('<st-sign-in to="/app/" sign-up-href="/sign-up/"></st-sign-in>')
    expect(el.querySelector('[part="switch"][href^="/sign-up/"]')?.getAttribute('href')).toBe(
      '/sign-up/?to=%2Fapp%2F'
    )
  })

  test('reset and verify without a link say so and send nothing', async () => {
    const reset = await mount('<st-sign-in view="reset"></st-sign-in>', '/reset-password/')
    expect(part(reset, 'form')).toBeNull()
    expect(part(reset, 'message')?.textContent).toContain('opens from the link in your email')
    const again = reset.querySelector<HTMLElement>('a[part="submit"]')
    expect(again?.textContent?.trim()).toBe('Email me a new link')
    again?.click()
    await reset.updateComplete
    expect(part(reset, 'heading')?.textContent).toBe('Reset your password')
    reset.remove()
    const verify = await mount('<st-sign-in view="verify"></st-sign-in>', '/verify-email/')
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await verify.updateComplete
    expect(calls).toEqual([])
    expect(part(verify, 'message')?.textContent).toContain('opens from the link in your email')
  })

  test('signing in to confirm an email keeps where the link was going', async () => {
    answer = () => Response.json({ errorMessage: 'no' }, { status: 401 })
    const el = await mount(
      '<st-sign-in view="verify" sign-in-href="/sign-in/"></st-sign-in>',
      '/verify-email/?token=t9&to=%2Finvite%2Fabc'
    )
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await el.updateComplete
    expect(part(el, 'switch')?.getAttribute('href')).toBe(
      `/sign-in/?${new URLSearchParams({ to: '/verify-email/?to=%2Finvite%2Fabc' })}`
    )
  })

  test('signing in from a signed-out verify comes back to finish it', async () => {
    answer = () => Response.json({ errorMessage: 'Sign in' }, { status: 401 })
    const el = await mount('<st-sign-in view="verify"></st-sign-in>', '/verify-email/?token=t4')
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await el.updateComplete
    el.querySelector<HTMLAnchorElement>('[part="switch"]')?.click()
    await el.updateComplete
    expect(el.view).toBe('sign-in')
    answer = () => Response.json({ to: '/verify-email/' })
    await submit(el, { email: 'a@b.example', password: 'long enough words' })
    expect(calls[1]?.body).toMatchObject({ to: '/verify-email/' })
  })

  test('verify offers to try again when the network fails', async () => {
    answer = () => {
      throw new TypeError('offline')
    }
    const el = await mount('<st-sign-in view="verify"></st-sign-in>', '/verify-email/?token=t3')
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await el.updateComplete
    expect(calls).toHaveLength(1)
    const retry = el.querySelector<HTMLButtonElement>('button[part~="submit"]')
    expect(retry?.textContent?.trim()).toBe('Try again')
    answer = () => new Response(null, { status: 204 })
    retry?.click()
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
    await el.updateComplete
    expect(calls).toHaveLength(2)
    expect(calls[1]?.body).toEqual({ token: 't3' })
    expect(part(el, 'heading')?.textContent).toBe('Email confirmed')
    expect(part(el, 'message')?.textContent?.trim()).toBe('')
    expect(part(el, 'switch')).toBeNull()
  })

  test('on a game site that relays to Kith.town: says whose account it is, and joins provider links with &', async () => {
    const el = await mount(
      `<st-sign-in methods="email google discord" site="SalvageUnion.io" account="Kith.town"></st-sign-in>`,
      '/sign-in/?to=/build/'
    )
    el.paths = { discord: '/auth/hand-off/?from=kith&sign-in=discord' }
    await el.updateComplete
    expect(part(el, 'for')?.textContent).toContain('Kith.town account')
    const discord = el.querySelector<HTMLAnchorElement>('[data-provider="discord"]')
    expect(discord?.getAttribute('href')).toBe(
      '/auth/hand-off/?from=kith&sign-in=discord&to=%2Fbuild%2F'
    )
  })

  test('names each way in on its button, and the email one only beside another', async () => {
    const words = (el: Element): (string | undefined)[] =>
      [...el.querySelectorAll('[part="provider"], [part="submit"]')].map(b => b.textContent?.trim())
    const all = await mount('<st-sign-in methods="email google discord"></st-sign-in>')
    expect(words(all)).toEqual([
      'Sign in with Discord',
      'Sign in with Google',
      'Sign in with email'
    ])
    const alone = await mount('<st-sign-in methods="email"></st-sign-in>')
    expect(words(alone)).toEqual(['Sign in'])
    const fresh = await mount('<st-sign-in view="sign-up" methods="email google"></st-sign-in>')
    expect(words(fresh)).toEqual(['Continue with Google', 'Create account'])
  })

  test('a relayed sign-up that waits for its address says so, and goes nowhere', async () => {
    answer = () =>
      Response.json({ message: 'Check your email: open the link there.' }, { status: 202 })
    const el = await mount('<st-sign-in view="sign-up"></st-sign-in>')
    await submit(el, {
      name: 'Wren',
      email: 'wren@example.com',
      password: 'correct horse'
    })
    expect(part(el, 'message')?.textContent).toContain('Check your email')
    expect(went).toEqual([])
  })

  test('signing in with an emailed confirm link held sends it, to confirm the address', async () => {
    const el = await mount(
      '<st-sign-in account="Kith.town"></st-sign-in>',
      '/sign-in/?token=confirm-me'
    )
    expect(part(el, 'notice')?.textContent).toContain('confirm your email')
    await submit(el, { email: 'wren@example.com', password: 'correct horse' })
    expect(calls[0]?.body.confirm).toBe('confirm-me')
    expect(went).toEqual(['/app/'])
  })
})
