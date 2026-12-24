import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type ApiToken,
  type FeedsPanel,
  useAccountSettled,
  useBotDms,
  useEmailReminders,
  useFeeds,
  useSetBotDms,
  useSetEmailReminders,
  useSetTimezone,
  useSiteAccounts,
  useTokens
} from '../account.ts'
import { Link, useRouterState } from '@tanstack/react-router'
import { api, useMe } from '../api.ts'
import { initials, shortDate as day } from '../format.ts'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { AttachDiscord, AttachedSignIns } from '../components/AttachedSignIns.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { LeaveKith } from '../components/LeaveKith.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { signOut } from '../sign-out.ts'
import { browserZone, zoneName } from '../zone.ts'
import { SendButton } from '../components/SendButton.tsx'
import { GhostBox, GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { SplitPage } from '../components/SplitPage.tsx'

/**
 * Your account: who you are signed in as and your sign-ins, the
 * email Kith.town may send you, whether the bot may DM you, your calendar
 * feeds, your API tokens, your game site accounts, and your data. Settings
 * here hold for SalvageUnion.io and Duality.town too, which sign in through
 * Kith.town and link here. The old
 * `/profile` address redirects here.
 */
export function Account() {
  const me = useMe()
  const settled = useAccountSettled(me.data?.signedIn ? me.data.discord : undefined)
  const together = useHeldWhile(!settled)
  const leave = useMutation({ mutationFn: () => signOut('/console/logout') })
  // Asked before this page is drawn (router.tsx), so only signing out in another tab is left.
  if (!me.data?.signedIn) return <AccountBlank />

  const user = me.data.user
  const { discord } = me.data
  return (
    <AccountFrame discord={discord !== null}>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        <div id="sign-in" className="row st-stands" style={{ gap: 12 }}>
          <span className="avatar" style={{ width: 40, height: 40, fontSize: 14 }}>
            {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user.name)}
          </span>
          <span>
            {discord ? 'Signed in with Discord as ' : 'Signed in as '}
            <strong>{user.name}</strong>
          </span>
        </div>

        <WhatForAll />

        {settled ? (
          <>
            {discord ? null : <AttachDiscord />}
            <EmailSignIn />
            <AttachedSignIns />

            <Times chosen={me.data.timezone ?? null} />

            <EmailReminders />

            {discord ? <BotDms /> : null}

            <section className="panel" id="conduct">
              <h2 className="panel-head label">Your code of conduct</h2>
              <div className="panel-body">
                <p className="muted">How you like to play. Every campaign you run shows it.</p>
                <div className="row">
                  <Link to="/coc" className="btn">
                    Read or edit code of conduct
                  </Link>
                </div>
              </div>
            </section>

            <Feeds />

            <Tokens />

            <SiteAccounts />

            <section className="panel" id="data">
              <h2 className="panel-head label">Your data</h2>
              <div className="panel-body">
                <p className="muted">
                  Kith.town keeps your sign-ins, name and picture, your campaigns, answers and
                  seats, your code of conduct, these settings, your feed token and the hashes of
                  your API tokens. It never sells or shares them.{' '}
                  <a href="/privacy">Privacy at Kith.town</a>
                </p>
                <div className="row">
                  <Button href="/api/v1/me/data">Download my data</Button>
                  <SendButton sending={leave.isPending} onClick={() => leave.mutate()}>
                    Sign out
                  </SendButton>
                </div>
                {leave.error ? <Failed>{leave.error.message}</Failed> : null}
              </div>
            </section>

            <section className="panel" id="leave">
              <h2 className="panel-head label">Leave Kith.town</h2>
              <div className="panel-body">
                <LeaveKith discord={discord} onAccount />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </AccountFrame>
  )
}

/** Its parts, in order. */
const PARTS = [
  ['sign-in', 'Sign-in'],
  ['times', 'Times'],
  ['email', 'Email'],
  ['bot-dms', 'Bot DMs'],
  ['conduct', 'Code of conduct'],
  ['feeds', 'Calendar feeds'],
  ['tokens', 'API tokens'],
  ['site-accounts', 'Game site accounts'],
  ['data', 'Your data'],
  ['leave', 'Leave Kith.town']
] as const

function AccountFrame({ discord, children }: { discord: boolean; children: ReactNode }) {
  const at = useRouterState({ select: state => state.location.hash })
  return (
    <SplitPage
      name="Your account"
      sideLabel="On this page"
      side={
        <SideNav label="On this page">
          {PARTS.filter(([id]) => discord || id !== 'bot-dms').map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={at === id ? 'location' : undefined}>
              {label}
            </a>
          ))}
        </SideNav>
      }
    >
      {children}
    </SplitPage>
  )
}

/** Your account before it is known whose: the words that are the same for everybody. */
export const AccountBlank = () => (
  <AccountFrame discord>
    <GhostMain>
      <div className="row st-stands" style={{ gap: 12 }}>
        <GhostBox width={40} className="as-avatar" />
        <GhostBox width={200} className="as-line" />
      </div>
      <WhatForAll />
    </GhostMain>
  </AccountFrame>
)

const WhatForAll = () => (
  <p className="muted st-stands">
    These settings are yours on Kith.town, SalvageUnion.io and Duality.town at once. Your{' '}
    <a href="/inbox">Inbox</a> always shows what is waiting for you, whatever you choose here.
  </p>
)

/**
 * Your own ICS feeds, to subscribe a calendar app to, and the button that
 * makes new ones. The token in them is a credential, so the panel is only
 * ever read off the session cookie, and new links stop the old ones at once.
 */
function Feeds() {
  const client = useQueryClient()
  const feeds = useFeeds()
  const rotate = useMutation({
    mutationFn: () => api<FeedsPanel>('/console/me/feeds/rotate', { method: 'POST', body: {} }),
    onSuccess: panel => client.setQueryData(['feeds'], panel)
  })
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(url)
      setTimeout(() => setCopied(now => (now === url ? null : now)), 2000)
    } catch {
      // No clipboard: the address is in the box beside the button, selectable.
    }
  }
  if (!feeds.data) return <Unloaded what="Your calendar feeds" query={feeds} />
  return (
    <section className="panel" id="feeds">
      <h2 className="panel-head label">Calendar feeds</h2>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p className="muted">
          Subscribe a calendar app to one of these to see your sessions in it.
        </p>
        <ul className="plan-list">
          {feeds.data.links.map(link => (
            <li key={link.url}>
              <strong>{link.label}</strong>
              <span className="row" style={{ gap: 8, flex: 1, justifyContent: 'flex-end' }}>
                <input
                  className="feed-url"
                  readOnly
                  value={link.url}
                  aria-label={`${link.label} feed address`}
                  onFocus={e => e.currentTarget.select()}
                />
                <Button
                  className="copy"
                  label={`${copied === link.url ? 'Copied' : 'Copy'}: ${link.label} feed address`}
                  onClick={() => void copy(link.url)}
                >
                  {copied === link.url ? 'Copied' : 'Copy'}
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <p className="muted">{feeds.data.lag}</p>
        <div className="row">
          <SendButton
            variant="danger"
            sending={rotate.isPending}
            onClick={() => setConfirming(true)}
          >
            Make new links
          </SendButton>
        </div>
        {rotate.error ? <Failed>{rotate.error.message}</Failed> : null}
      </div>
      <Confirm
        open={confirming}
        heading="Make new links?"
        message="Every link above stops working right away, and you’ll have to hand each subscribed calendar its new one yourself."
        confirmLabel="Make new links"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          setConfirming(false)
          rotate.mutate()
        }}
        onStCancel={() => setConfirming(false)}
      />
    </section>
  )
}

/**
 * Whether the bot may DM you about the tables you play at. A table's GM turns
 * those DMs on; this turns them off for you, whatever any GM chose.
 */
function BotDms() {
  const dms = useBotDms()
  const set = useSetBotDms()
  if (!dms.data) return <Unloaded what="Your Bot DMs setting" query={dms} />
  return (
    <section className="panel" id="bot-dms">
      <h2 className="panel-head label">Bot DMs</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={dms.data.botDms}
            disabled={set.isPending}
            onChange={e => set.mutate(e.target.checked)}
          />{' '}
          DM me a campaign’s reminders, date polls and recaps, when its GM sends them
        </label>
        <p className="muted" style={{ fontSize: 13 }}>
          Surveys from your GM still come by DM, since only you can answer them.
        </p>
        {set.error ? <Failed>{set.error.message}</Failed> : null}
      </div>
    </section>
  )
}

/**
 * Your API tokens, for a program of your own to read `api.kith.town/v1` as
 * you: your games, sessions and polls, and your own answers. A new token is
 * shown once, here; Kith keeps only its hash.
 */
function Tokens() {
  const client = useQueryClient()
  const tokens = useTokens()
  const [name, setName] = useState('')
  const needs = useMissing({ 'token-name': !name.trim() && 'Say what it’s for.' })
  const [made, setMade] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiToken | null>(null)
  const make = useMutation({
    mutationFn: (tokenName: string) =>
      api<ApiToken & { token: string }>('/api/v1/me/tokens', {
        method: 'POST',
        body: { name: tokenName }
      }),
    onSuccess: token => {
      setMade(token.token)
      setName('')
      void client.invalidateQueries({ queryKey: ['tokens'] })
    }
  })
  const revoke = useMutation({
    mutationFn: (id: string) =>
      api<{ tokens: ApiToken[] }>(`/api/v1/me/tokens/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: {}
      }),
    onSuccess: answer => client.setQueryData(['tokens'], answer)
  })
  if (!tokens.data) return <Unloaded what="Your API tokens" query={tokens} />
  return (
    <section className="panel" id="tokens">
      <h2 className="panel-head label">API tokens</h2>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p className="muted">
          A token lets a program of yours read your games, sessions and polls at{' '}
          <code>api.kith.town/v1</code>, and answer them as you. It can’t run a campaign.
        </p>
        {made ? (
          <div className="notice stack" style={{ gap: 8 }}>
            <span>Your new token. Copy it now, because Kith.town won’t show it again.</span>
            <input
              className="feed-url"
              readOnly
              value={made}
              aria-label="Your new token"
              onFocus={e => e.currentTarget.select()}
            />
            <div className="row">
              <Button variant="quiet" onClick={() => setMade(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
        {tokens.data.tokens.length > 0 ? (
          <ul className="plan-list">
            {tokens.data.tokens.map(token => (
              <li key={token.id}>
                <strong>{token.name}</strong>
                <span className="row" style={{ gap: 8, flex: 1, justifyContent: 'flex-end' }}>
                  <span className="muted">
                    Made {day(token.createdAt)}
                    {token.lastUsedAt ? `, last used ${day(token.lastUsedAt)}` : ', never used'}
                  </span>
                  <SendButton
                    variant="quiet"
                    label={`Revoke ${token.name}`}
                    sending={revoke.isPending}
                    onClick={() => setRevoking(token)}
                  >
                    Revoke
                  </SendButton>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="row form"
          onSubmit={e => {
            e.preventDefault()
            if (needs.ready()) make.mutate(name.trim())
          }}
        >
          <input
            id="token-name"
            className="token-name"
            {...needs.mark('token-name')}
            value={name}
            maxLength={60}
            placeholder="What it’s for"
            aria-label="Token name"
            onChange={e => setName(e.currentTarget.value)}
          />
          <SubmitButton variant="secondary" sending={make.isPending}>
            Make a token
          </SubmitButton>
          {needs.say('token-name')}
        </form>
        {make.error ? <Failed>{make.error.message}</Failed> : null}
        {revoke.error ? <Failed>{revoke.error.message}</Failed> : null}
      </div>
      <Confirm
        open={revoking !== null}
        heading="Revoke this token?"
        message={`Anything using "${revoking?.name ?? ''}" gets locked out right away.`}
        confirmLabel="Revoke"
        cancelLabel="Cancel"
        danger
        onStConfirm={() => {
          if (revoking) revoke.mutate(revoking.id)
          setRevoking(null)
        }}
        onStCancel={() => setRevoking(null)}
      />
    </section>
  )
}

/**
 * Your accounts on the game sites. Each site keeps its own account, signed in
 * with the same Discord; Kith only asks each whether it holds one, and links
 * to the page there that downloads or deletes it. Deleting your Kith data
 * leaves them, and the reverse.
 */
function SiteAccounts() {
  const sites = useSiteAccounts()
  if (!sites.data) return <Unloaded what="Your game site accounts" query={sites} />
  return (
    <section className="panel" id="site-accounts">
      <h2 className="panel-head label">Your game site accounts</h2>
      <div className="panel-body">
        <p className="muted">
          Each game site keeps its own account, which you open by signing in with Kith.town.
          Download or delete one on its site; what you delete below leaves them as they are.
        </p>
        <ul className="plan-list">
          {sites.data.sites.map(row => (
            <li key={row.site}>
              <strong>{row.name}</strong>
              <span className="row" style={{ gap: 8, flex: 1, justifyContent: 'flex-end' }}>
                <span className="muted">
                  {'unreachable' in row
                    ? 'Couldn’t be reached just now'
                    : row.held
                      ? 'You have an account'
                      : 'No account'}
                </span>
                {'unreachable' in row || !row.held ? null : (
                  <Button variant="quiet" href={row.url}>
                    Download or delete
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/**
 * Your email or Google sign-in, when you have one: the address, and the page
 * that confirms it, signs out of it or deletes it (`/signed-in`). A password is
 * changed by resetting it from the sign-in page.
 */
function EmailSignIn() {
  const choice = useEmailReminders()
  const address = choice.data?.address
  if (!address) return null
  return (
    <section className="panel">
      <h2 className="panel-head label">Email or Google sign-in</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p>
          You sign in as <strong>{address}</strong>.
        </p>
        <div className="row">
          <Button href="/signed-in">Manage this sign-in</Button>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Confirm the address, or delete this sign-in, on its own page. To change the password of an
          email account, <a href="/forgot-password/">reset it</a>.
        </p>
      </div>
    </section>
  )
}

/** The time zone you see every time in: wherever you are, unless you choose one. */
function Times({ chosen }: { chosen: string | null }) {
  const set = useSetTimezone()
  const here = browserZone()
  return (
    <section className="panel" id="times">
      <h2 className="panel-head label">Times</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <div className="field" style={{ maxWidth: 360 }}>
          <label htmlFor="account-zone">Show me times in</label>
          <ZoneSelect
            id="account-zone"
            value={(set.isPending ? set.variables : chosen) ?? ''}
            blank={here ? `Wherever I am (now ${zoneName(here)})` : 'Wherever I am'}
            disabled={set.isPending}
            onChange={zone => set.mutate(zone || null)}
          />
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Every time on Kith.town and in its emails is in this time zone, and so are the times you
          pick. Discord shows its own in the time zone of your device.
        </p>
        {set.error ? <Failed>{set.error.message}</Failed> : null}
      </div>
    </section>
  )
}

/**
 * Email reminders: a table's attendance reminders by email too, at the address
 * you sign in with. Off unless you turn them on; your Inbox always has them.
 */
function EmailReminders() {
  const choice = useEmailReminders()
  const set = useSetEmailReminders()
  if (!choice.data) return <Unloaded what="Your email setting" query={choice} />
  const { address } = choice.data
  return (
    <section className="panel" id="email">
      <h2 className="panel-head label">Email</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={choice.data.emailReminders}
            disabled={set.isPending || !address}
            onChange={e => set.mutate(e.target.checked)}
          />{' '}
          Email me a campaign’s reminders, date polls and changes
          {address ? (
            <>
              {' '}
              at <strong>{address}</strong>
            </>
          ) : null}
        </label>
        <p className="muted" style={{ fontSize: 13 }}>
          {address
            ? 'Your Inbox shows them too, with or without this.'
            : 'Sign in with email or Google to get them by email. Your Inbox shows them either way.'}
        </p>
        <p className="muted" style={{ fontSize: 13 }}>
          Besides these, Kith.town emails you only the confirm and reset links you ask for, and a
          Stop Sign pressed in a campaign you run. Never marketing or newsletters, and your address
          is never shown to other players.
        </p>
        {set.error ? <Failed>{set.error.message}</Failed> : null}
      </div>
    </section>
  )
}
