// Kith.town's own side of the privacy and settings words (`@kithtown/core/kith`,
// `kithtown/kith/core`): where its account and policy are, for a site that signs
// in through it. The general words, for any central account, are ./privacy's.
import type { AccountSettings, CentralAccount } from './privacy'
import { accountSettings } from './privacy'

/** Kith.town's Account page: sign-ins, email, reminders, notification channels, data. */
export const KITH_ACCOUNT_URL = 'https://kith.town/account'
/** Kith.town's own privacy policy. */
export const KITH_PRIVACY_URL = 'https://kith.town/privacy'

/** Kith.town's account as `privacyBasics`' `signIn`, for a site that signs in through it. */
export const KITH_ACCOUNT: CentralAccount = { name: 'Kith.town', url: KITH_ACCOUNT_URL }

/** What `site`'s settings page shows for what lives on Kith.town. */
export function kithAccountSettings(site: string): AccountSettings {
  return accountSettings(site, KITH_ACCOUNT)
}
