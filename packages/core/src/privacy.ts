// The parts of a privacy policy every Kith Framework family site says the same way:
// who runs it, what email it sends, what it never does with your data, your
// rights, children and changes. Each site renders these sections in its own
// dress beside the sections only it can write (what it stores, its cookies),
// so the promises read alike everywhere and change in one place.
//
// Also what a site's settings say of what its central account owns: sign-ins,
// email and notifications, for a site that signs in through another one.
// Kith.town's are ./kith's.

/** The central site a site signs people in through, and its Account page. */
export interface CentralAccount {
  /** The central site's name as it is written. */
  readonly name: string
  /** Its Account page, where a person's sign-ins, email and notifications are set. */
  readonly url: string
}

/** One section of a privacy policy: an anchor id, a heading, paragraphs, then an optional list. */
export interface PrivacySection {
  readonly id: string
  readonly heading: string
  readonly paragraphs: readonly string[]
  readonly items?: readonly string[] | undefined
}

/**
 * How a site signs people in, which decides what it says about email:
 * - a `CentralAccount`: through another site, which sends the mail; the site itself sends none.
 * - `own`: it holds email accounts itself and sends their mail.
 * - `none`: no accounts at all.
 */
export type PrivacySignIn = CentralAccount | 'own' | 'none'

export interface PrivacyBasicsOptions {
  /** The site's name as it is written, such as `SalvageUnion.io`. */
  readonly site: string
  /** The address that answers privacy questions. */
  readonly contact: string
  readonly signIn: PrivacySignIn
}

/**
 * The shared sections, in the order a policy shows them after its own: who runs
 * the site, email, what it never does, your rights, children, changes.
 */
export function privacyBasics({ site, contact, signIn }: PrivacyBasicsOptions): PrivacySection[] {
  // A page no typecheck reads (.astro) must not publish a policy about an account it never named.
  if (typeof signIn === 'string' && signIn !== 'own' && signIn !== 'none')
    throw new TypeError(
      `privacyBasics: signIn is 'own', 'none' or a central account, not '${String(signIn)}' (Kith.town’s is KITH_ACCOUNT in kithtown/kith/core)`
    )
  return [
    {
      id: 'who-runs-it',
      heading: 'Who runs it',
      paragraphs: [
        `${site} is run by one person, Jrvs, as part of JRVS.works. It’s not a company. It has no advertisers and doesn’t sell data.`,
        `Jrvs is responsible for the data described here. Write to ${contact} about anything on this page.`,
        ...(signIn === 'none'
          ? []
          : [
              `Once a week a script counts totals from what is stored, such as how many characters were finished and how many people came back, to see whether ${site} is working for people. It gives me the numbers alone. Nobody reads what you made for it, and they name nobody.`
            ])
      ]
    },
    { id: 'email', heading: 'Email', paragraphs: emailParagraphs(site, signIn) },
    {
      id: 'never',
      heading: 'What it never does',
      paragraphs: [`${site} never:`],
      items: [
        'sells, rents or trades your data, or shares it for advertising;',
        'shows ads or uses advertising or cross-site tracking cookies;',
        'sends marketing email or newsletters;',
        'trains an AI model on what you make or write;',
        'reads your data, except to answer you or fix a bug you hit.'
      ]
    },
    {
      id: 'your-rights',
      heading: 'Your rights',
      paragraphs: [
        `Wherever you live, you can ask to see, correct, download or delete what ${site} holds about you, or object to any use of it. Most of it you can do yourself, from the settings this page names. For anything else, write to ${contact}; you will get an answer within 30 days.`,
        `${site} uses your data only to run the features you use and to keep the service safe and working. If you are in the EU or the UK, those are its legal bases (contract and legitimate interests), and you can also complain to your data protection authority.`
      ]
    },
    {
      id: 'children',
      heading: 'Children',
      paragraphs: [
        `${site} is not meant for children under 13 and does not knowingly hold data about them. If you think a child under 13 has an account, write to ${contact} and it will be deleted.`
      ]
    },
    {
      id: 'changes',
      heading: 'Changes',
      paragraphs: [
        'When this page changes, the date at its top changes with it. If a change takes away a promise, I’ll ask you before it applies to anything you already gave the site.'
      ]
    }
  ]
}

function emailParagraphs(site: string, signIn: PrivacySignIn): string[] {
  if (signIn === 'none')
    return [
      `${site} has no accounts and never asks for your email address, so it sends you no email.`
    ]
  if (typeof signIn === 'object')
    return [
      `${site} sends no email. You sign in with your ${signIn.name} account, and ${signIn.name} sends that account’s mail: the links you ask for to confirm your address or reset your password, and a campaign’s reminders only if you turn them on.`,
      `Choose what reaches you, and how, on your ${signIn.name} account (${signIn.url}).`
    ]
  return [
    `${site} sends email only when you ask it to: the links to confirm your address and to reset your password, and a campaign’s reminders if you turn them on on your Account. Reminders are off until you do, and each one says how to turn them off.`,
    'Your address is never shown to other players, never given to anyone else, and never used for anything but this mail and signing you in.'
  ]
}

/**
 * The words a site's settings page shows for what lives on its central account,
 * for a site that signs in through one: rendered in the site's own panel or
 * section, with `label` on a link to `href`.
 */
export interface AccountSettings {
  readonly heading: string
  readonly body: string
  readonly label: string
  readonly href: string
}

/** @internal */
export function accountSettings(account: CentralAccount): AccountSettings {
  return {
    heading: 'Sign-in, email and notifications',
    body: `You sign in with your ${account.name} account. Change your sign-ins, email and reminders there.`,
    label: `Open your ${account.name} account`,
    href: account.url
  }
}
