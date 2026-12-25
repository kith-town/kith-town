import { describe, expect, test } from 'bun:test'
import { KITH_ACCOUNT, KITH_ACCOUNT_URL, kithAccountSettings } from '../src/kith'
import type { PrivacySignIn } from '../src/privacy'
import { privacyBasics } from '../src/privacy'

describe('privacyBasics', () => {
  test('names the site and the contact, in the same sections everywhere', () => {
    const sections = privacyBasics({ site: 'Ex.town', contact: 'hi@ex.town', signIn: KITH_ACCOUNT })
    expect(sections.map(s => s.id)).toEqual([
      'who-runs-it',
      'email',
      'never',
      'your-rights',
      'children',
      'changes'
    ])
    const text = JSON.stringify(sections)
    expect(text).toContain('Ex.town')
    expect(text).toContain('hi@ex.town')
  })

  test('says what email each kind of site sends', () => {
    const email = (signIn: PrivacySignIn): string =>
      privacyBasics({ site: 'Ex.town', contact: 'x', signIn })
        .find(s => s.id === 'email')
        ?.paragraphs.join(' ') ?? ''
    expect(email(KITH_ACCOUNT)).toContain('sends no email')
    expect(email(KITH_ACCOUNT)).toContain(KITH_ACCOUNT_URL)
    expect(email('own')).toContain('off until you do')
    expect(email('none')).toContain('no accounts')
  })

  test("refuses a sign-in it does not know, such as 2.x's 'kith'", () => {
    const signIn = 'kith' as unknown as PrivacySignIn
    expect(() => privacyBasics({ site: 'Ex.town', contact: 'x', signIn })).toThrow('KITH_ACCOUNT')
  })

  test('promises no marketing mail', () => {
    const never = privacyBasics({ site: 'Ex.town', contact: 'x', signIn: 'own' }).find(
      s => s.id === 'never'
    )
    expect(never?.items?.join(' ')).toContain('marketing')
  })
})

describe('kithAccountSettings', () => {
  test('links to Kith.town and names the account', () => {
    const words = kithAccountSettings('Ex.town')
    expect(words.href).toBe(KITH_ACCOUNT_URL)
    expect(words.body).toContain('your Kith.town account')
  })
})
