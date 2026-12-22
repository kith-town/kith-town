// What a campaign, a table and a reference page show. Lanternfall is an invented game.
import { html } from 'lit'
import type { CampaignCardData } from '../../src/campaign-card'
import type { DiscordReplySample } from '../../src/discord-reply'
import type { ReportQueueData } from '../../src/report-queue'
import type { Specimens } from './specimen'

const HOUR = 3_600_000
const NEXT = Date.UTC(2099, 0, 16, 19)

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
const QUEUE: ReportQueueData = {
  reported: [
    {
      id: 'p1',
      name: 'Tide Callings',
      madeBy: 'Dev',
      reportCount: 2,
      reasons: ['Copied from a book'],
      hiddenAt: null
    }
  ],
  hidden: [
    {
      id: 'p2',
      name: 'Salt Creatures',
      madeBy: 'Mira',
      reportCount: 1,
      reasons: [],
      hiddenAt: NEXT
    }
  ]
}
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
const STATS = [
  { label: 'Grit', value: 3 },
  { label: 'Ward', value: '+1' }
]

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
  'st-sign-in': (['sign-in', 'sign-up', 'forgot', 'reset', 'verify'] as const).map(view => ({
    state: view,
    markup: html`<st-sign-in view=${view} methods="email google discord" site="Lanternfall" token="t"></st-sign-in>`
  })),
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
          <st-campaign-head slot="head" heading="The Drowned Lantern"></st-campaign-head>
          <st-tab-list slot="tabs"><st-tab selected>Overview</st-tab><st-tab>Party</st-tab></st-tab-list>
          <st-tab-panel selected>Friday, seven o'clock.</st-tab-panel>
          <st-tab-panel>Four at the table.</st-tab-panel>
          <section slot="rail">Rook is here.</section>
        </st-campaign>
      </st-tabs>`
    }
  ],
  'st-campaign-head': [
    {
      state: 'every slot',
      markup: html`<st-campaign-head heading="The Drowned Lantern">
        <a slot="back" href="#campaigns">Campaigns</a>
        <span slot="chip">You run this</span>
        A lighthouse nobody lit.
        <span slot="meta">Four players</span>
        <st-button slot="actions">Settings</st-button>
      </st-campaign-head>`
    }
  ],
  'st-campaign-card': [
    {
      state: 'public',
      markup: html`<st-campaign-card .campaign=${CAMPAIGN}></st-campaign-card>
        <st-campaign-card closed .campaign=${{ ...CAMPAIGN, state: 'FORMING', next: null, slug: 'b', name: 'Hull Breach' }}></st-campaign-card>`
    },
    {
      state: 'member',
      markup: html`<st-campaign-card variant="member" .campaign=${MEMBER}></st-campaign-card>`
    },
    {
      state: 'member, closed',
      markup: html`<st-campaign-card variant="member" closed .campaign=${MEMBER}></st-campaign-card>`
    },
    {
      state: 'the GM, nothing set up',
      markup: html`<st-campaign-card variant="member" .campaign=${{ ...CAMPAIGN, role: 'gm', next: null, channel: null }}></st-campaign-card>`
    }
  ],
  'st-seat': [
    {
      state: 'yours and one away',
      markup: html`<st-seat name="Rook" player="Dev" detail="Lantern Keeper" you><p>Grit 3 of 6</p></st-seat>
        <st-seat name="Wren" player="Mira" detail="Moth Singer" away>
          <p>Grit 2 of 5</p>
          <st-button slot="actions">Stand in</st-button>
        </st-seat>`
    }
  ],
  'st-visibility': [
    {
      state: 'GM only and shared',
      markup: html`<st-visibility audience="gm"></st-visibility>
        <st-visibility audience="shared"></st-visibility>`
    }
  ],
  'st-pack-editor': [
    {
      state: 'unsaved, refused',
      markup: html`<st-pack-editor status="unsaved" .refusals=${['Give it a name.']}>
        <h2 slot="heading">Tide Callings</h2>
        <st-field slot="meta" label="Name"></st-field>
        <section>One calling so far.</section>
        <st-licence-tick slot="licence" licence="CC BY 4.0"></st-licence-tick>
        <st-button slot="actions">Save</st-button>
      </st-pack-editor>`
    },
    {
      state: 'saved',
      markup: html`<st-pack-editor status="saved"><h2 slot="heading">Tide Callings</h2></st-pack-editor>`
    }
  ],
  'st-report-queue': [
    {
      state: 'reported and hidden',
      markup: html`<st-report-queue noun="pack" .queue=${QUEUE}></st-report-queue>`
    },
    {
      state: 'clear',
      markup: html`<st-report-queue noun="pack" .queue=${{ reported: [], hidden: [] }}></st-report-queue>`
    }
  ],
  'st-feed': [
    {
      state: 'filled',
      markup: html`<st-feed label="Table log"><p>Wren rolled 9.</p><p>Rook lit the lamp.</p></st-feed>`
    },
    {
      state: 'empty',
      markup: html`<st-feed label="Table log"><p slot="empty">Nothing yet.</p></st-feed>`
    }
  ],
  'st-data-table': [
    {
      state: 'sortable, sorted',
      markup: html`<st-data-table><table>
        <thead><tr><th data-sort="text">Table</th><th data-sort="number">Seats</th><th>Next</th></tr></thead>
        <tbody>
          <tr><td><a href="#a">Hull Breach</a></td><td>4</td><td>Friday</td></tr>
          <tr><td><a href="#b">The Drowned Lantern</a></td><td>3</td><td>Sunday</td></tr>
        </tbody>
      </table></st-data-table>`,
      act: element => element.querySelector('button')?.click()
    }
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
    }
  ],
  'st-managed-by': [
    {
      state: 'linked and inviting',
      markup: html`<p><st-managed-by name="The Drowned Lantern" href="#kith"></st-managed-by></p>
        <p><st-managed-by></st-managed-by></p>`
    }
  ],
  'st-managed-panel': [
    {
      state: 'every slot',
      markup: html`<st-managed-panel heading="The Drowned Lantern" href="#kith" when="Fri 16 Jan, 7pm" datetime="2099-01-16T19:00Z">
        <st-status slot="status" tone="success">On</st-status>
        Three of five are in.
        <st-button slot="actions" size="sm">I'm in</st-button>
      </st-managed-panel>`
    }
  ],
  'st-month': [
    {
      state: 'with a session',
      markup: html`<st-month month="2026-12" today="2026-12-12" locale="en-GB">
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
  'st-entity-card': [
    {
      state: 'open',
      markup: html`<st-entity-card name="Lantern Keeper" kicker="Calling" href="#keeper" open>
        <st-citation slot="meta" book="Lanternfall SRD" page="12"></st-citation>
        <p>Keepers carry the last light.</p>
      </st-entity-card>`
    },
    {
      state: 'closed',
      markup: html`<st-entity-card name="Ember Moth" kicker="Creature">
        <p>Drawn to any flame.</p>
      </st-entity-card>`
    }
  ],
  'st-stat-block': [
    {
      state: 'a block and a line',
      markup: html`<st-stat-block label="Lantern Keeper" .stats=${STATS}></st-stat-block>
        <st-stat-block label="Ember Moth" inline .stats=${STATS}></st-stat-block>`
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
