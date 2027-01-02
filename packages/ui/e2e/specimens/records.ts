// What a campaign, a table and a reference page show. Lanternfall is an invented game.
import type { CampaignSafety } from '../../src/kith/safety'
import { html, nothing } from 'lit'
import { ref } from 'lit/directives/ref.js'
import type { SessionAfter } from '../../src/kith/after-session'
import type { StWaiting, Waiting } from '../../src/kith/waiting'
import type { CampaignCardData } from '../../src/kith/campaign-card'
import type { KithSide } from '../../src/kith/side'
import { KithSideReader } from '../../src/kith/side'
import type { DiscordReplySample } from '../../src/discord-reply'
import type { CampaignHearing } from '../../src/kith/hear-how'
import type { RollRow } from '../../src/roll-list'
import type { Specimens } from './specimen'

const HOUR = 3_600_000
const NEXT = Date.UTC(2099, 0, 16, 19)

const WAITING: Waiting = {
  account: 'a1',
  items: [
    {
      id: 'answer:s1',
      title: 'Are you coming to Session 4 of The Ember Court?',
      campaign: 'The Ember Court',
      at: NEXT / 1000,
      url: '#answer'
    },
    { id: 'survey:1', title: 'How was it?', campaign: 'The Ember Court', at: 1, url: '#survey' }
  ],
  edits: [{ id: 'c1', name: 'Wren', at: 1, href: '#wren' }]
}

/** Opened once it is drawn. */
const opened = (element?: Element) => {
  const waiting = element as StWaiting | undefined
  void waiting?.updateComplete.then(() =>
    waiting.shadowRoot?.querySelector<HTMLElement>('button')?.click()
  )
}

const AFTER: SessionAfter = {
  sessionId: 's11',
  startsAt: Date.UTC(2099, 0, 9, 19) / 1000,
  recap: null,
  url: 'https://example.test/recaps',
  writeUrl: 'https://example.test/write',
  dateUrl: 'https://example.test/dates',
  next: null
}

const CAMPAIGN: CampaignCardData = {
  slug: 'drowned-lantern',
  name: 'The Drowned Lantern',
  state: 'RUNNING',
  open: true,
  system: 'Lanternfall',
  tagline: 'A lighthouse nobody lit.',
  url: 'https://example.test/t/drowned-lantern',
  imageUrl: null,
  logoUrl: null,
  next: NEXT,
  players: 3,
  capacity: 5
}
const MEMBER: CampaignCardData = {
  ...CAMPAIGN,
  role: 'player',
  session: 12,
  attendance: [
    { name: 'Dev', answer: 'in' },
    { name: 'Mira', answer: 'maybe' },
    { name: 'Ash', answer: 'out' },
    { name: 'Jo', answer: null }
  ],
  tally: { in: 1, maybe: 1, out: 1 },
  answer: 'in',
  channel: { name: 'lantern', server: 'The Harbour', url: 'https://example.test/channel' },
  upcoming: [NEXT + 168 * HOUR, NEXT + 336 * HOUR],
  recap: { session: 11, text: 'The keeper was the wreck all along.' }
}
/** Sites whose colours are not the kit's: a raised ground or an answer's fill of middling lightness. */
const PALETTES = {
  'dark, on a raised ground':
    'color-scheme: dark; --st-ground: #332944; --st-raised: #403552; --st-sunken: #1a1522; --st-line: #6b5d85; --st-ink: #eee8f5; --st-ink-muted: #d5cde2; --st-ink-subtle: #c0b7d0',
  'light, with its own answer colours':
    'color-scheme: light; --st-ground: #fbfaf7; --st-raised: #fbfaf7; --st-sunken: #f0ebe0; --st-ink: #282019; --st-ink-muted: #4a4036; --st-ink-subtle: #4a4036; --st-success: #6f8a4a; --st-warning: #c07a2f'
}
const HEARING: CampaignHearing = { by: null, answered: false, address: null, discord: true }
const ROLLS: readonly RollRow[] = [
  {
    id: 'r3',
    at: NEXT + 2 * HOUR,
    who: 'Mira',
    character: 'Ash of the Long Pier',
    what: 'Steady hands',
    result: '17, the lamp holds',
    detail: '9 + 6 + 2',
    tone: 'good',
    action: { label: '+1 Dark', name: 'Add 1 Dark from Ash’s roll' }
  },
  {
    id: 'r2',
    at: NEXT + HOUR,
    who: 'Dev',
    character: 'Tam',
    what: 'Wreck table',
    result: 'A bell, still ringing under the water after all these years',
    byGm: true
  },
  { id: 'r1', at: NEXT - 168 * HOUR, who: 'Jo', what: '1d20', result: '4' }
]
const LONG_ROLLS: readonly RollRow[] = [
  'Critical success',
  'Unspectacular',
  '12 physical',
  'x'.repeat(80)
].map((result, n) => ({
  id: `l${n}`,
  at: NEXT - n * HOUR,
  who: 'Mira',
  character: 'Ash of the Long Pier',
  what: 'Steady hands, in a storm',
  result,
  detail: '9 + 6 + 2'
}))
const REPLY: DiscordReplySample = {
  command: '/lookup keeper',
  accent: 0x2f5d46,
  blocks: [
    { kind: 'text', content: '**Lantern Keeper**' },
    { kind: 'separator' },
    {
      kind: 'section',
      content: ['Calling', 'Keepers carry the last light.'],
      button: { label: 'Open', link: true }
    },
    {
      kind: 'buttons',
      buttons: [{ label: 'Roll', primary: true }, { label: 'Share' }]
    },
    { kind: 'select', placeholder: 'Choose an ability' }
  ]
}
const SAFETY: CampaignSafety = {
  campaignId: 'salt-road-1',
  runs: false,
  lines: [
    { id: 'l1', kind: 'line', body: 'Harm to animals' },
    { id: 'l2', kind: 'veil', body: 'Surgery' }
  ],
  conduct: {
    campaign:
      '# At this table\n\n- **Phones** away\n- Ask first: [how](https://kith.town/how-to-use)',
    gms: [{ name: 'Mira', body: 'Be kind.\n\n1. Listen\n2. Share the *spotlight*' }]
  }
}

/** A Kith.town tab's side that answers `side`, or fails. */
const kithSide = (side: KithSide | Error): KithSideReader => {
  const answer = () => (side instanceof Error ? Promise.reject(side) : Promise.resolve(side))
  return new KithSideReader({ read: answer, answer, hide: answer })
}
const LINKED: KithSide = {
  table: {
    campaignId: 'salt-road-1',
    name: 'The Salt Road',
    url: 'https://example.test/t/salt-road',
    runs: false,
    member: true,
    next: {
      sessionId: 's1',
      startsAt: NEXT / 1000,
      canAnswer: true,
      myIntent: null,
      tally: { in: 2, maybe: 1, out: 0 }
    },
    channel: null,
    recent: []
  }
}

export const RECORDS: Specimens = {
  'st-account-menu': [
    {
      state: 'signed out',
      markup: html`<st-account-menu sign-in-href="#in" sign-up-href="#up"></st-account-menu>`
    },
    {
      state: 'signed in, open',
      markup: html`<st-account-menu name="Wren Ashby" sign-out-href="#out" open><a href="#account">Account</a></st-account-menu>`
    },
    { state: 'unavailable', markup: html`<st-account-menu unavailable></st-account-menu>` },
    {
      state: 'native, open',
      markup: html`<st-account-menu native label="Account">
        <button slot="trigger" type="button">Wren Ashby</button>
        <div role="menuitem">Settings</div>
        <div role="separator"></div>
        <div role="menuitem">Sign out</div>
      </st-account-menu>`,
      act: element => element.querySelector('button')?.click()
    }
  ],
  'st-sign-in': [
    ...(['sign-in', 'sign-up', 'forgot', 'reset', 'verify', 'add-password'] as const).map(view => ({
      state: view as string,
      markup: html`<st-sign-in view=${view} methods="email google discord" site="Lanternfall" token="t" reason=${view === 'sign-up' ? 'Sign up to join The Drowned Lantern.' : nothing}></st-sign-in>`
    })),
    {
      state: 'a new password, without the link from the email',
      markup: html`<st-sign-in view="reset" site="Lanternfall"></st-sign-in>`
    },
    {
      state: 'on the way to something, sent with nothing filled in',
      markup: html`<st-sign-in view="sign-up" methods="email discord" heading="Join The Drowned Lantern" reason="Create an account or sign in, and Lanternfall asks Ada for you."></st-sign-in>`,
      act: element => element.querySelector<HTMLButtonElement>('[part="submit"]')?.click()
    }
  ],
  'st-backup-tools': [
    {
      state: 'with a list, and after a failure',
      markup: html`<st-backup-tools noun="character" count="3"></st-backup-tools>
        <st-backup-tools noun="character" count="0" large></st-backup-tools>`
    }
  ],
  'st-discord-reply': [
    {
      state: 'every block',
      markup: html`<st-discord-reply label="The bot answering" author="Lanternfall" .reply=${REPLY}></st-discord-reply>`
    }
  ],
  'st-campaign': [
    {
      state: 'every region',
      markup: html`<st-tabs label="Campaign">
        <st-campaign rail-label="Table side">
          <h1 slot="head">The Drowned Lantern</h1>
          <st-tab-list slot="tabs"><st-tab selected>Overview</st-tab><st-tab>Party</st-tab></st-tab-list>
          <st-tab-panel selected>Friday, seven o'clock.</st-tab-panel>
          <st-tab-panel>Four at the table.</st-tab-panel>
          <section slot="rail">Rook is here.</section>
        </st-campaign>
      </st-tabs>`
    },
    {
      state: 'in halves',
      markup: html`<st-campaign halves rail-label="Next session and people">
        <h1 slot="head">The Drowned Lantern</h1>
        <st-button slot="actions">Open the table</st-button>
        <nav slot="tabs" aria-label="Campaign"><a href="#overview">Overview</a> <a href="#party">Party</a></nav>
        <section slot="rail">Friday, seven o'clock. <a href="#rook">Rook</a> is coming.</section>
        <p>Last time, the lamp went out.</p>
      </st-campaign>`
    }
  ],
  'st-campaign-card': [
    {
      state: 'public',
      markup: html`<st-campaign-card .campaign=${CAMPAIGN}></st-campaign-card>
        <st-campaign-card .campaign=${{ ...CAMPAIGN, state: 'FORMING', next: null, slug: 'b', name: 'Hull Breach' }}></st-campaign-card>`
    },
    {
      state: 'public, the reader’s own',
      markup: html`<st-campaign-card by-label="" .campaign=${{ ...CAMPAIGN, lead: 'Ada Grey', mine: true }}></st-campaign-card>
        <st-campaign-card by-label="" .campaign=${{ ...CAMPAIGN, slug: 'c', asked: true }}></st-campaign-card>`
    },
    {
      state: 'member',
      markup: html`<st-campaign-card variant="member" .campaign=${MEMBER}></st-campaign-card>`
    },
    {
      state: 'member, a long name',
      markup: html`<st-campaign-card variant="member" .campaign=${{ ...MEMBER, name: 'The Extraordinarily Long Winter of the Drowned Lantern Caravan' }}></st-campaign-card>`
    },
    {
      state: 'the GM, nothing set up',
      markup: html`<st-campaign-card variant="member" .campaign=${{ ...CAMPAIGN, role: 'gm', next: null, channel: null }}></st-campaign-card>`
    },
    {
      state: 'the GM, concluded',
      markup: html`<st-campaign-card variant="member" .campaign=${{ ...CAMPAIGN, role: 'gm', next: null, channel: null, concluded: true }}></st-campaign-card>`
    },
    ...(
      [
        ['on now', { standing: 'now' }],
        ['a named session', { sessionName: 'Session 0' }],
        [
          'a session named with a link',
          { sessionName: `https://example.test/${'lantern'.repeat(12)}` }
        ],
        ['a note from its GM', { note: 'Level up before Saturday.' }],
        ['locked', { standing: 'locked', answer: undefined, said: 'maybe' }],
        ['on hold, one called off', { standing: 'hold', calledOff: [1_789_000_000] }],
        ['short', { standing: 'short', needs: 1 }],
        ['counted in', { countedIn: true, answer: null }]
      ] as const
    ).map(([state, extra]) => ({
      state: `member, ${state}`,
      markup: html`<st-campaign-card variant="member" .campaign=${{ ...MEMBER, ...extra }}></st-campaign-card>`
    })),
    ...Object.entries(PALETTES).flatMap(([palette, roles]) =>
      (['in', 'maybe', 'out'] as const).map(answer => ({
        state: `member, ${answer} picked, ${palette}`,
        markup: html`<div style="${roles}; background: var(--st-ground); color: var(--st-ink)"><st-campaign-card variant="member" .campaign=${{ ...MEMBER, answer }}></st-campaign-card></div>`
      }))
    ),
    ...(['loading', 'setup', 'away', 'unseated'] as const).map(waiting => ({
      state: `member, waiting: ${waiting}`,
      markup: html`<st-campaign-card variant="member" waiting=${waiting}></st-campaign-card>`
    }))
  ],
  'st-save-bar': [
    ...(['unsaved', 'saving', 'saved', 'failed'] as const).map(state => ({
      state,
      markup: html`<st-save-bar state=${state}><st-button variant="primary">Save</st-button></st-save-bar>`
    }))
  ],
  'st-inbox-item': [
    {
      state: 'every slot',
      markup: html`<st-inbox-item heading="Mira can't make Thursday" time="12 min ago" datetime="2026-12-12T05:23Z">
        <st-status slot="status" tone="danger">On hold</st-status>
        <span slot="source">The Drowned Lantern</span>
        Three of five are in.
        <st-button slot="actions" size="sm">Move it</st-button>
      </st-inbox-item>`
    },
    {
      state: 'quiet, from a long name',
      markup: html`<st-inbox-item quiet heading="Write the recap" time="Dec 13" datetime="2026-12-13">
        <span slot="source">The Extraordinarily Long Winter of the Drowned Lantern Caravan</span>
        <st-button slot="actions" size="sm">Write it</st-button>
      </st-inbox-item>`
    }
  ],
  'st-hand-over': [
    {
      state: 'picking a player',
      markup: html`<st-hand-over open campaign="The Salt Road" goes="The campaign, its party and its invite." stays="Your notes and encounters." players='[{"accountId":"a1","name":"Mira"},{"accountId":"a2","name":"Tomas"}]'></st-hand-over>`
    },
    {
      state: 'nobody to hand it to',
      markup: html`<st-hand-over open campaign="The Salt Road" goes="The campaign, its party and its invite." stays="Your notes and encounters."></st-hand-over>`
    },
    {
      state: 'being handed over',
      markup: html`<st-hand-over open campaign="The Salt Road" goes="The campaign, its party and its invite." stays="Your notes and encounters." busy players='[{"accountId":"a1","name":"Mira"},{"accountId":"a2","name":"Tomas"}]'></st-hand-over>`
    },
    {
      state: 'not handed over',
      markup: html`<st-hand-over open campaign="The Salt Road" goes="The campaign, its party and its invite." stays="Your notes and encounters." players='[{"accountId":"a1","name":"Mira"},{"accountId":"a2","name":"Tomas"}]' error="Kith.town can’t be reached, so nothing was changed. Try again in a few minutes."></st-hand-over>`
    }
  ],
  'st-hear-how': [
    {
      state: 'asked',
      markup: html`<st-hear-how .send=${() => Promise.resolve(HEARING)}></st-hear-how>`
    },
    {
      state: 'email, with no address to send it to',
      markup: html`<st-hear-how .send=${() => Promise.resolve({ ...HEARING, by: 'email' })}></st-hear-how>`
    }
  ],
  'st-after-session': [
    {
      state: 'nothing done yet, for its GM',
      markup: html`<st-after-session .session=${AFTER}></st-after-session>`
    },
    {
      state: 'the recap is written, for its GM',
      markup: html`<st-after-session .session=${{ ...AFTER, writeUrl: null }}></st-after-session>`
    },
    {
      state: 'for its players',
      markup: html`<st-after-session .session=${{ ...AFTER, writeUrl: null, dateUrl: null, recap: { body: 'We won.' }, next: NEXT / 1000 }}></st-after-session>`
    }
  ],
  'st-waiting': [
    {
      state: 'closed, and open',
      markup: html`<div style="display: flex; justify-content: flex-end; min-block-size: 16rem">
        <st-waiting .told=${WAITING} ${ref(opened)}></st-waiting>
      </div>`
    }
  ],
  'st-next-step': [
    {
      state: 'a character in no campaign',
      markup: html`<st-next-step start="#start" join="#join/"></st-next-step>`
    },
    {
      state: 'giving an invite link',
      markup: html`<st-next-step start="#start" join="#join/" .asking=${true} .failed=${'That isn’t an invite link.'}></st-next-step>`
    },
    {
      state: 'a campaign of one',
      markup: html`<st-next-step invite="https://lantern.example/campaigns/join/ab12cd34/"></st-next-step>`
    }
  ],
  'st-roll-list': [
    {
      state: 'two sessions, with older ones to read',
      markup: html`<st-roll-list more locale="en-GB" .rolls=${ROLLS}></st-roll-list>`
    },
    {
      state: 'reading older ones',
      markup: html`<st-roll-list more busy locale="en-GB" .rolls=${ROLLS.slice(0, 1)}></st-roll-list>`
    },
    {
      state: 'results of long words',
      markup: html`<st-roll-list locale="en-GB" .rolls=${LONG_ROLLS}></st-roll-list>`
    },
    { state: 'none yet', markup: html`<st-roll-list>No rolls yet.</st-roll-list>` }
  ],
  'st-gm-edits': [
    {
      state: 'a few changes',
      markup: html`<st-gm-edits changes='["HP","Stress"]'></st-gm-edits>`
    },
    {
      state: 'many, by what the game calls its GM',
      markup: html`<st-gm-edits runner="Keeper" changes='["HP","Stress","Notes","Gold","Inventory","Name"]'></st-gm-edits>`
    }
  ],
  'st-link-dialog': [
    {
      state: 'signed in',
      markup: html`<st-link-dialog open site="Lantern.example" keeps="Your account, your characters and everything that happens in play." returns="characters go back to their owners’ shelves"></st-link-dialog>`
    },
    {
      state: 'with tables to pick from',
      markup: html`<st-link-dialog open site="Lantern.example" keeps="Your account, your characters and everything that happens in play." returns="characters go back to their owners’ shelves" tables='[{"campaignId":"salt-road-1","name":"The Salt Road"},{"campaignId":"low-tide-2","name":"Low Tide"}]'></st-link-dialog>`
    },
    {
      state: 'linked already',
      markup: html`<st-link-dialog open linked site="Lantern.example" tables='[{"campaignId":"salt-road-1","name":"The Salt Road"},{"campaignId":"low-tide-2","name":"Low Tide"}]'></st-link-dialog>`
    },
    {
      state: 'a campaign the site already keeps',
      markup: html`<st-link-dialog open existing site="Lantern.example" keeps="Your account, your characters and everything that happens in play." returns="characters go back to their owners’ shelves"></st-link-dialog>`
    },
    {
      state: 'Kith.town away',
      markup: html`<st-link-dialog open away site="Lantern.example"></st-link-dialog>`
    },
    {
      state: 'signed out',
      markup: html`<st-link-dialog open signed-out site="Lantern.example" keeps="Your account, your characters and everything that happens in play." returns="characters go back to their owners’ shelves"></st-link-dialog>`
    },
    {
      state: 'not recorded',
      markup: html`<st-link-dialog open site="Lantern.example" keeps="Your account, your characters and everything that happens in play." returns="characters go back to their owners’ shelves" error="Kith.town couldn’t be reached. Try again in a moment."></st-link-dialog>`
    }
  ],
  'st-safety': [
    {
      state: 'before it is read',
      markup: html`<st-safety x-card></st-safety>`
    },
    {
      state: 'a campaign not on Kith.town',
      markup: html`<st-safety .send=${() => Promise.resolve(null)}></st-safety>`
    },
    {
      state: 'Kith.town away',
      markup: html`<st-safety .send=${() => Promise.reject(new Error('Kith.town can’t be reached just now. Try again soon.'))}></st-safety>`
    },
    {
      state: 'a player’s',
      markup: html`<st-safety x-card .send=${() => Promise.resolve(SAFETY)}></st-safety>`
    },
    {
      state: 'the GM’s',
      markup: html`<st-safety runs .send=${() => Promise.resolve({ ...SAFETY, runs: true })}></st-safety>`
    }
  ],
  'st-kith-tab': [
    { state: 'before it is read', markup: html`<st-kith-tab></st-kith-tab>` },
    { state: 'a player’s', markup: html`<st-kith-tab .reader=${kithSide(LINKED)}></st-kith-tab>` },
    {
      state: 'the GM’s',
      markup: html`<st-kith-tab runs .reader=${kithSide(LINKED)}></st-kith-tab>`
    },
    {
      state: 'hidden by its GM',
      markup: html`<st-kith-tab runs .reader=${kithSide({ table: null, hidden: true })}></st-kith-tab>`
    },
    {
      state: 'not on Kith.town yet',
      markup: html`<st-kith-tab .reader=${kithSide({ table: null, why: 'setup' })}></st-kith-tab>`
    },
    {
      state: 'not read',
      markup: html`<st-kith-tab .reader=${kithSide(new Error('This page can’t reach the site just now.'))}></st-kith-tab>`
    }
  ],
  'st-campaign-row': [
    {
      state: 'when it meets, and how one stands',
      markup: html`<st-campaign-row .campaign=${{ ...CAMPAIGN, mine: true }}></st-campaign-row>
        <st-campaign-row .campaign=${{ ...CAMPAIGN, mine: true, role: 'gm', players: 5 }}></st-campaign-row>
        <st-campaign-row .campaign=${{ ...CAMPAIGN, mine: true, state: 'HIATUS', name: 'The Extraordinarily Long Winter of the Drowned Lantern Caravan' }}></st-campaign-row>
        <st-campaign-row .campaign=${{ ...CAMPAIGN, mine: true, concluded: true, open: false, next: null, played: 14 }}></st-campaign-row>`
    }
  ],
  'st-month': [
    {
      state: 'with a session',
      markup: html`<st-month month="2026-12" today="2026-12-12" picked="2026-12-18" locale="en-GB">
        <a slot="2026-12-18" href="#session">The Drowned Lantern</a>
      </st-month>`
    }
  ],
  'st-status': [
    {
      state: 'every tone',
      markup: html`${(['neutral', 'success', 'warning', 'danger', 'brand'] as const).map(
        tone => html`<st-status tone=${tone}>A ${tone} word</st-status> `
      )}`
    }
  ],
  'st-citation': [
    {
      state: 'plain, linked and in two printings',
      markup: html`<p><st-citation book="Lanternfall SRD" page="12"></st-citation></p>
        <p><st-citation book="Lanternfall SRD" page="48" href="#p48"></st-citation></p>
        <p><st-citation printings="2"><span slot="printing-1">Core p.12</span><span slot="printing-2">Errata p.3</span></st-citation></p>`
    }
  ],
  'st-note': [
    {
      state: 'every tone, and inline',
      markup: html`${(['info', 'errata', 'warning'] as const).map(
        tone => html`<st-note tone=${tone}>Oil refills at a long rest.</st-note>
          <st-note tone=${tone} inline href="#errata">Oil refills at a long rest.</st-note>`
      )}`
    }
  ],
  'st-prose': [
    {
      state: 'every kind of text',
      markup: html`<st-prose>
        <h2>The Long Dark</h2>
        <p>Every creature drawn to light <strong>moves first</strong>. See <a href="#light">Light</a>.</p>
        <ul><li>Roll a <code>d6</code> for each lantern.</li></ul>
        <blockquote>Nobody lit it.</blockquote>
        <table><thead><tr><th>Roll</th><th>Light</th></tr></thead><tbody><tr><td>1</td><td>Out</td></tr></tbody></table>
      </st-prose>`
    }
  ]
}
