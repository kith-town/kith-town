import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type FeedsPanel,
  type HearBy,
  hearsBy,
  useAccountSettled,
  useBotDms,
  useDevices,
  useEmailReminders,
  useFeeds,
  useHearBy,
  useNotifyHere,
  useSetTimezone,
  useSiteAccounts,
  useStopHere
} from '../account.ts'
import { HOME_SCREEN } from '../components/HearHow.tsx'
import { canNotify, needsHomeScreen, notifyRefused } from '../notices.ts'
import { useRouterState } from '@tanstack/react-router'
import { api, useMe } from '../api.ts'
import { initials } from '../format.ts'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { SignIns } from '../components/SignIns.tsx'
import { LeaveKith } from '../components/LeaveKith.tsx'
import { WhenYouCanPlay } from '../components/WhenYouCanPlay.tsx'
import { PeopleYouBlocked } from '../components/PeopleYouBlocked.tsx'
import { YourConduct } from '../components/YourConduct.tsx'
import { ZoneSelect } from '../components/ZoneSelect.tsx'
import { browserZone, zoneName } from '../zone.ts'
import { SendButton } from '../components/SendButton.tsx'
import { GhostBox, GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { useHash } from '../use-hash.ts'
import { SplitPage } from '../components/SplitPage.tsx'

/**
 * Your account: who you are signed in as and your sign-ins, the
 * times you see, when you can play, how you hear about sessions, your code of conduct, your calendar
 * feeds, your game site accounts, and your data. Settings
 * here hold for SalvageUnion.io and Duality.town too, which sign in through
 * Kith.town and link here. The old
 * `/profile` address redirects here.
 */
export function Account() {
  const me = useMe()
  const settled = useAccountSettled(me.data?.signedIn ? me.data.discord : undefined)
  const together = useHeldWhile(!settled)
  useHash(settled)
  // Asked before this page is drawn (router.tsx), so only signing out in another tab is left.
  if (!me.data?.signedIn) return <AccountBlank />

  const user = me.data.user
  const { discord } = me.data
  return (
    <AccountFrame>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        <div className="row st-stands gap-12">
          <span className="avatar" style={{ width: 40, height: 40 }}>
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
            <SignIns />

            <Times chosen={me.data.timezone ?? null} />

            <WhenYouCanPlay />

            <HearAbout discord={discord} />

            <YourConduct />

            <PeopleYouBlocked />

            <Feeds />

            <SiteAccounts />

            <section className="panel" id="data">
              <h2 className="panel-head label">Your data</h2>
              <div className="panel-body">
                <p className="muted">
                  Your sign-ins, name and picture, campaigns, answers, seats, when you can play,
                  code of conduct, settings and calendar links. Never sold or shared.{' '}
                  <a href="/privacy">Privacy at Kith.town</a>
                </p>
                <div className="row">
                  <Button href="/api/v1/me/data">Download my data</Button>
                </div>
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
  ['sign-in', 'How you sign in'],
  ['times', 'Times'],
  ['can-play', 'When you can play'],
  ['hear', 'How you hear about sessions'],
  ['conduct', 'Your code of conduct'],
  ['blocked', 'People you blocked'],
  ['feeds', 'Calendar feeds'],
  ['site-accounts', 'Your game site accounts'],
  ['data', 'Your data'],
  ['leave', 'Leave Kith.town']
] as const

function AccountFrame({ children }: { children: ReactNode }) {
  const at = useRouterState({ select: state => state.location.hash })
  return (
    <SplitPage
      name="Your account"
      sideLabel="On this page"
      side={
        <SideNav label="On this page">
          {PARTS.map(([id, label]) => (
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
  <AccountFrame>
    <GhostMain>
      <div className="row st-stands gap-12">
        <GhostBox width={40} className="as-avatar" />
        <GhostBox width={200} className="as-line" />
      </div>
      <WhatForAll />
    </GhostMain>
  </AccountFrame>
)

const WhatForAll = () => (
  <p className="muted st-stands">
    These apply on all three sites. Your <a href="/inbox">Inbox</a> always shows everything.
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
  // The one with everything leads (`feedsPanel`).
  const [all, ...single] = feeds.data.links
  const line = (link: FeedsPanel['links'][number]) => (
    <li key={link.url}>
      <strong>{link.label}</strong>
      <span className="row gap-8 feed-line">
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
  )
  return (
    <section className="panel" id="feeds">
      <h2 className="panel-head label">Calendar feeds</h2>
      <div className="panel-body stack gap-12">
        <p className="muted">Subscribe to this in a calendar app. {feeds.data.lag}</p>
        {all ? <ul className="plan-list">{line(all)}</ul> : null}
        {single.length ? (
          <details>
            <summary>One campaign at a time</summary>
            <ul className="plan-list">{single.map(line)}</ul>
          </details>
        ) : null}
        <div className="row">
          <SendButton sending={rotate.isPending} onClick={() => setConfirming(true)}>
            Make new links
          </SendButton>
        </div>
        {rotate.error ? <Failed>{rotate.error.message}</Failed> : null}
      </div>
      <Confirm
        open={confirming}
        heading="Make new links?"
        message="The old links stop working. You’ll need to add the new ones to your calendar app."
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
          Your game site accounts are separate. Download or delete them on each site.
        </p>
        <ul className="plan-list">
          {sites.data.sites.map(row => (
            <li key={row.site}>
              <strong>{row.name}</strong>
              <span className="row gap-8" style={{ flex: 1, justifyContent: 'flex-end' }}>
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

/** The time zone you see every time in: wherever you are, unless you choose one. */
function Times({ chosen }: { chosen: string | null }) {
  const set = useSetTimezone()
  const here = browserZone()
  return (
    <section className="panel" id="times">
      <h2 className="panel-head label">Times</h2>
      <div className="panel-body stack gap-8">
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
        <p className="muted small">
          Used for every time on Kith.town and in emails. Discord uses your device’s time zone.
        </p>
        {set.error ? <Failed>{set.error.message}</Failed> : null}
      </div>
    </section>
  )
}

/** How you hear about sessions away from Kith.town: one of four, the same as is asked on joining a campaign. */
function HearAbout({ discord }: { discord: boolean }) {
  const email = useEmailReminders()
  const dms = useBotDms(discord)
  const set = useHearBy()
  const devices = useDevices()
  const notify = useNotifyHere()
  const stop = useStopHere()
  if (!email.data) return <Unloaded what="How you hear about sessions" query={email} />
  if (discord && !dms.data) return <Unloaded what="How you hear about sessions" query={dms} />
  const { address, emailReminders } = email.data
  const { key, on = false, here = false, devices: all = [] } = devices.data ?? {}
  const now = on ? 'devices' : hearsBy(email.data, dms.data)
  const sending = set.isPending || notify.isPending || stop.isPending
  const chosen = notify.isPending ? 'devices' : set.isPending ? set.variables : now
  const pick = (by: HearBy | 'devices') => {
    for (const last of [set, notify, stop]) last.reset()
    if (by !== 'devices') set.mutate(by)
    else if (key) notify.mutate(key)
  }
  const can = canNotify() && !notifyRefused()
  const failed = set.error ?? notify.error ?? stop.error
  const choices = [
    ...(discord
      ? [
          {
            by: 'discord' as const,
            name: 'Discord DM',
            says: 'From the bot, for campaigns with a Discord server you’re in.'
          }
        ]
      : []),
    {
      by: 'email' as const,
      name: 'Email',
      says: address
        ? `To ${address}.`
        : emailReminders
          ? 'Add an email or link Google, and they start.'
          : 'Add an email or link Google first.'
    },
    // Nobody is offered them until Kith.town can send them.
    ...(key || on
      ? [
          {
            by: 'devices' as const,
            name: 'Notifications',
            says: notifyRefused()
              ? 'Blocked in this browser’s settings for Kith.town.'
              : needsHomeScreen()
                ? HOME_SCREEN
                : !canNotify()
                  ? 'This browser can’t show them.'
                  : on && all.length > 0
                    ? `On ${all.length === 1 ? '1 device' : `${all.length} devices`}${here ? ', with this one' : ', not this one'}.`
                    : on
                      ? 'On no device now.'
                      : 'On this device.'
          }
        ]
      : []),
    { by: 'here' as const, name: 'Only here', says: 'In your Inbox.' }
  ]
  return (
    <section className="panel" id="hear">
      <h2 className="panel-head label">How you hear about sessions</h2>
      <fieldset className="panel-body stack gap-12 hear-by" disabled={sending}>
        <legend className="visually-hidden">How you hear about sessions</legend>
        <p>Reminders, date polls, changes and recaps.</p>
        {now === null ? (
          <p>
            Right now you get{' '}
            {emailReminders
              ? `emails, and Discord DMs${dms.data?.always ? '' : ' when a GM turns them on'}`
              : 'Discord DMs when a GM turns them on'}
            . Picking one here changes that.
          </p>
        ) : null}
        {choices.map(({ by, name, says }) => (
          <label key={by} className="check">
            <input
              type="radio"
              name="hear-by"
              checked={chosen === by}
              disabled={(by === 'email' && !address) || (by === 'devices' && !(key && can))}
              onChange={() => pick(by)}
            />
            <span>
              {name}
              <small className="muted">{says}</small>
            </span>
          </label>
        ))}
        {on && key && can && !here ? (
          <div className="row">
            <SendButton sending={notify.isPending} onClick={() => pick('devices')}>
              Notify me on this device
            </SendButton>
          </div>
        ) : on && here && all.length > 1 ? (
          <div className="row">
            <SendButton sending={stop.isPending} onClick={() => stop.mutate()}>
              Stop on this device
            </SendButton>
          </div>
        ) : null}
        <p className="muted small">
          {discord ? 'Surveys still come by DM. ' : ''}Confirm and reset links, and Stop Signs in
          campaigns you run, still come by email.
        </p>
        {failed ? <Failed>{failed.message}</Failed> : null}
      </fieldset>
    </section>
  )
}
