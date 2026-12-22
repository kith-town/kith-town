import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  useBotDms,
  useEmailReminders,
  useFeedback,
  useMe,
  useSetBotDms,
  useSetEmailReminders
} from '../api.ts'
import { initials } from '../format.ts'
import { signInHref } from '../signin.ts'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { AttachDiscord, AttachedSignIns } from '../components/AttachedSignIns.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { leaveFarewell } from '../farewell.ts'

/**
 * The dashboard's Account: who you are signed in as and your sign-ins, the
 * email Kith.town may send you, whether the bot may DM you, your calendar
 * feeds, your API tokens, your game site accounts, and your data. Settings
 * here hold for SalvageUnion.io and Duality.town too, which sign in through
 * Kith.town and link here. The old
 * `/profile` address redirects here.
 */
export function Account() {
  const me = useMe()
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const remove = useMutation({
    mutationFn: () => api<{ said: string }>('/console/me/delete', { method: 'POST' }),
    // The front page shows the receipt: once `me` reads signed out, the shell
    // sends this page away to "/".
    onSuccess: data => {
      leaveFarewell(data.said)
      void client.invalidateQueries()
    }
  })

  if (me.isPending) return <main className="page dash-page" aria-busy="true" />
  if (!me.data?.signedIn) {
    return (
      <main className="page dash-page">
        <h1>Account</h1>
        <p className="muted">Sign in to see your games and what Kith.town keeps about you.</p>
        <div className="row">
          <Button variant="primary" href={signInHref()}>
            Sign in
          </Button>
        </div>
      </main>
    )
  }

  const user = me.data.user
  const { discord } = me.data
  return (
    <main className="page dash-page">
      <div className="page-head">
        <h1>Account</h1>
      </div>
      <div className="row" style={{ gap: 12 }}>
        <span className="avatar" style={{ width: 40, height: 40, fontSize: 14 }}>
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user.name)}
        </span>
        <span>
          {discord ? 'Signed in with Discord as ' : 'Signed in as '}
          <strong>{user.name}</strong>
        </span>
      </div>

      <p className="muted">
        These settings are yours on Kith.town, SalvageUnion.io and Duality.town at once. Your{' '}
        <a href="/inbox">Inbox</a> always shows what is waiting for you, whatever you choose here.
      </p>

      {discord ? null : <AttachDiscord />}
      <EmailSignIn />
      <AttachedSignIns />

      <EmailReminders />

      {discord ? <BotDms /> : null}

      <Feeds />

      <Tokens />

      <SiteAccounts />
      <Feedback />

      <section className="panel">
        <h2 className="panel-head label">You and Kith.town</h2>
        <div className="panel-body">
          <p className="muted">
            Kith.town keeps your sign-ins, name and picture, your campaigns, answers and seats,
            these settings, your feed token and the hashes of your API tokens. It never sells or
            shares them. <a href="/privacy">Privacy at Kith.town</a>
          </p>
          <div className="row">
            <Button href="/api/v1/me/data">Download my data</Button>
            <form method="post" action="/console/logout">
              <SubmitButton>Sign out</SubmitButton>
            </form>
            {confirming ? (
              <>
                <Button
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  Yes, delete everything Kith.town holds about me
                </Button>
                <Button onClick={() => setConfirming(false)}>Keep it</Button>
              </>
            ) : (
              <Button onClick={() => setConfirming(true)}>Delete my data</Button>
            )}
          </div>
          {remove.error ? <p className="notice error">{remove.error.message}</p> : null}
        </div>
      </section>
    </main>
  )
}

/** Your calendar feeds, from `/console/me/feeds`: one for everything, one per table. */
interface FeedsPanel {
  links: { label: string; url: string }[]
  lag: string
}

/**
 * Your own ICS feeds, to subscribe a calendar app to, and the button that
 * makes new ones. The token in them is a credential, so the panel is only
 * ever read off the session cookie, and new links stop the old ones at once.
 */
/**
 * Suggest or report: a note about Kith itself (not a game: that is the game's
 * suggestion box), filed within the hour as a public GitHub issue with no
 * name on it. The form says it goes public before anybody types.
 */
function Feedback() {
  const send = useFeedback()
  const [kind, setKind] = useState<'suggestion' | 'report'>('suggestion')
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  return (
    <section className="panel" id="feedback">
      <h2 className="panel-head label">Suggest or report</h2>
      <form
        className="panel-body"
        onSubmit={e => {
          e.preventDefault()
          const note = text.trim()
          if (!note) return
          send.mutate(
            { kind, text: note, page: '/account/' },
            {
              onSuccess: () => {
                setText('')
                setSent(true)
              }
            }
          )
        }}
      >
        <p className="muted" style={{ margin: 0 }}>
          An idea for Kith.town, or something broken? It becomes a public issue on{' '}
          <a href="https://github.com/kith-town/kith-town/issues?q=label%3Afeedback">
            Kith.town's GitHub
          </a>{' '}
          within the hour, with no name on it. Don't put anything private in it.
        </p>
        <div className="row" style={{ gap: 16 }}>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="radio"
              name="feedback-kind"
              checked={kind === 'suggestion'}
              onChange={() => setKind('suggestion')}
            />
            <span>A suggestion</span>
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="radio"
              name="feedback-kind"
              checked={kind === 'report'}
              onChange={() => setKind('report')}
            />
            <span>Something broken</span>
          </label>
        </div>
        <label className="field" style={{ flex: 'none' }}>
          <span className="visually-hidden">Your note</span>
          <textarea
            value={text}
            maxLength={2000}
            onChange={e => {
              setText(e.target.value)
              setSent(false)
            }}
          />
        </label>
        {send.error ? <p className="notice error">{send.error.message}</p> : null}
        {sent ? <p className="notice">Thanks. It goes up within the hour.</p> : null}
        <div className="row">
          <SubmitButton variant="primary" disabled={send.isPending || !text.trim()}>
            {send.isPending ? 'Sending…' : 'Send'}
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}

function Feeds() {
  const client = useQueryClient()
  const feeds = useQuery({
    queryKey: ['feeds'],
    queryFn: () => api<FeedsPanel>('/console/me/feeds'),
    retry: false
  })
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
  if (!feeds.data)
    return feeds.isError ? <p className="notice error">{feeds.error.message}</p> : null
  return (
    <section className="panel">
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
                <Button onClick={() => void copy(link.url)}>
                  {copied === link.url ? 'Copied' : 'Copy'}
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <p className="muted">{feeds.data.lag}</p>
        <div className="row">
          <Button variant="danger" disabled={rotate.isPending} onClick={() => setConfirming(true)}>
            Make new links
          </Button>
        </div>
        {rotate.error ? <p className="notice error">{rotate.error.message}</p> : null}
      </div>
      <Confirm
        open={confirming}
        heading="Make new links?"
        message="Every link above stops working right away, and you'll have to hand each subscribed calendar its new one yourself."
        confirmLabel="Make new links"
        cancelLabel="Keep these"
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
  if (!dms.data) return dms.isError ? <p className="notice error">{dms.error.message}</p> : null
  return (
    <section className="panel">
      <h2 className="panel-head label">Bot DMs</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={dms.data.botDms}
            disabled={set.isPending}
            onChange={e => set.mutate(e.target.checked)}
          />{' '}
          DM me a campaign's reminders, date polls and recaps, when its GM sends them
        </label>
        <p className="muted" style={{ fontSize: 13 }}>
          Surveys from your GM still come by DM, since only you can answer them.
        </p>
        {set.error ? <p className="notice error">{set.error.message}</p> : null}
      </div>
    </section>
  )
}

interface ApiToken {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number | null
}

const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })

/**
 * Your API tokens, for a program of your own to read `api.kith.town/v1` as
 * you: your games, sessions and polls, and your own answers. A new token is
 * shown once, here; Kith keeps only its hash.
 */
function Tokens() {
  const client = useQueryClient()
  const tokens = useQuery({
    queryKey: ['tokens'],
    queryFn: () => api<{ tokens: ApiToken[] }>('/api/v1/me/tokens'),
    retry: false
  })
  const [name, setName] = useState('')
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
  if (!tokens.data)
    return tokens.isError ? <p className="notice error">{tokens.error.message}</p> : null
  return (
    <section className="panel">
      <h2 className="panel-head label">API tokens</h2>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p className="muted">
          A token lets a program of yours read your games, sessions and polls at{' '}
          <code>api.kith.town/v1</code>, and answer them as you. It can't run a campaign.
        </p>
        {made ? (
          <div className="notice stack" style={{ gap: 8 }}>
            <span>Your new token. Copy it now, because Kith.town won't show it again.</span>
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
                  <Button
                    variant="quiet"
                    disabled={revoke.isPending}
                    onClick={() => setRevoking(token)}
                  >
                    Revoke
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="row form"
          onSubmit={e => {
            e.preventDefault()
            if (name.trim()) make.mutate(name.trim())
          }}
        >
          <input
            className="token-name"
            value={name}
            maxLength={60}
            placeholder="What it's for"
            aria-label="Token name"
            onChange={e => setName(e.currentTarget.value)}
          />
          <SubmitButton variant="secondary" disabled={make.isPending || !name.trim()}>
            Make a token
          </SubmitButton>
        </form>
        {make.error ? <p className="notice error">{make.error.message}</p> : null}
        {revoke.error ? <p className="notice error">{revoke.error.message}</p> : null}
      </div>
      <Confirm
        open={revoking !== null}
        heading="Revoke this token?"
        message={`Anything using "${revoking?.name ?? ''}" gets locked out right away.`}
        confirmLabel="Revoke"
        cancelLabel="Keep it"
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

/** One game site, as `/console/me/sites` answers it (`src/sites.ts`, `SiteAccount`). */
type SiteRow =
  | { site: string; name: string; held: boolean; url: string }
  | { site: string; name: string; unreachable: true }

/**
 * Your accounts on the game sites. Each site keeps its own account, signed in
 * with the same Discord; Kith only asks each whether it holds one, and links
 * to the page there that downloads or deletes it. Deleting your Kith data
 * leaves them, and the reverse.
 */
function SiteAccounts() {
  const sites = useQuery({
    queryKey: ['site-accounts'],
    queryFn: () => api<{ sites: SiteRow[] }>('/console/me/sites'),
    retry: false
  })
  if (!sites.data)
    return sites.isError ? <p className="notice error">{sites.error.message}</p> : null
  return (
    <section className="panel">
      <h2 className="panel-head label">Your game site accounts</h2>
      <div className="panel-body">
        <p className="muted">
          Each game site keeps its own account, signed in with the same Discord. Download or delete
          one on its site; deleting your Kith.town data below leaves them as they are.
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

/**
 * Email reminders: a table's attendance reminders by email too, at the address
 * you sign in with. Off unless you turn them on; your Inbox always has them.
 */
function EmailReminders() {
  const choice = useEmailReminders()
  const set = useSetEmailReminders()
  if (!choice.data)
    return choice.isError ? <p className="notice error">{choice.error.message}</p> : null
  const { address } = choice.data
  return (
    <section className="panel">
      <h2 className="panel-head label">Email</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={choice.data.emailReminders}
            disabled={set.isPending || !address}
            onChange={e => set.mutate(e.target.checked)}
          />{' '}
          Email me a campaign's reminders before each session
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
          Besides these, Kith.town emails you only the confirm and reset links you ask for. Never
          marketing or newsletters, and your address is never shown to other players.
        </p>
        {set.error ? <p className="notice error">{set.error.message}</p> : null}
      </div>
    </section>
  )
}
