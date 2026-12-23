import { html } from 'lit'
import { toast } from '../../src/toaster'
import type { Specimens } from './specimen'

export const LAYOUT: Specimens = {
  'st-page': [
    {
      state: 'whole',
      place: 'page',
      markup: html`<st-page>
        <header slot="header"><a href="#home">Lanternfall</a></header>
        <h1>Callings</h1>
        <p>Every calling keeps a light.</p>
        <st-footer slot="footer" label="Site links"><a href="#about">About</a></st-footer>
      </st-page>`
    },
    {
      state: 'native',
      place: 'page',
      markup: html`<st-page native>
        <header><a href="#home">Lanternfall</a></header>
        <main><h1>Callings</h1></main>
        <footer>An invented game.</footer>
      </st-page>`
    }
  ],
  'st-footer': [
    {
      state: 'with links, a note and the stamps',
      place: 'after',
      markup: html`<st-footer label="Site links">
        <a href="#reference">Reference</a>
        <a href="#build">Build</a>
        <span slot="note">Lanternfall is an invented game.</span>
      </st-footer>`
    }
  ],
  'st-jrvs-works-stamp': [
    {
      state: 'framed and open',
      markup: html`<st-jrvs-works-stamp></st-jrvs-works-stamp>
        <st-jrvs-works-stamp variant="open"></st-jrvs-works-stamp>`
    }
  ],
  'st-kithtown-stamp': [
    {
      state: 'whole and mark only',
      markup: html`<st-kithtown-stamp></st-kithtown-stamp>
        <st-kithtown-stamp mark-only></st-kithtown-stamp>`
    }
  ],
  'st-tip-jar': [{ state: 'as it stands', markup: html`<st-tip-jar></st-tip-jar>` }],
  'st-box': [
    {
      state: 'in every tone',
      markup: html`${(['raised', 'sunken', 'ground', 'brand'] as const).map(
        tone =>
          html`<st-box label=${`The ${tone} box`} tone=${tone} pad="4">A box holds one group.</st-box>`
      )}`
    }
  ],
  'st-stack': [
    { state: 'filled', markup: html`<st-stack gap="3"><p>One</p><p>Two</p></st-stack>` }
  ],
  'st-cluster': [
    {
      state: 'filled',
      markup: html`<st-cluster gap="2" justify="between"><a href="#1">One</a><a href="#2">Two</a></st-cluster>`
    }
  ],
  'st-sheet': [
    {
      state: 'every region',
      markup: html`<st-sheet rail-label="At the table">
        <h2 slot="head">Wren Ashby</h2>
        <nav slot="pages" aria-label="Sheet pages"><a href="#sheet">Sheet</a> <a href="#log">Log</a></nav>
        <st-button slot="actions">Share</st-button>
        <st-stat-row slot="stats" label="Traits"><span>Grit 3</span><span>Wick 2</span></st-stat-row>
        <div slot="bar">Grit 3, Wick 2</div>
        <st-sheet-columns><section><h3>Gear</h3><p>A long knife.</p></section></st-sheet-columns>
        <section slot="rail"><h3>Party</h3><p>Rook is here.</p></section>
      </st-sheet>`
    },
    {
      state: 'in halves',
      markup: html`<st-sheet halves>
        <h2 slot="head">Wren Ashby</h2>
        <nav slot="pages" aria-label="Sheet pages"><a href="#play">Play</a> <a href="#story">Story</a></nav>
        <st-button slot="actions">Share</st-button>
        <st-stat-row slot="stats" label="Traits"><span>Grit 3</span><span>Wick 2</span></st-stat-row>
        <st-button slot="stats">Rest</st-button>
        <st-button slot="stats" variant="primary">Mark a wound</st-button>
        <st-button slot="stats" variant="danger">Clear the sheet</st-button>
        <p slot="stats">Carrying <a href="#knife">a long knife</a></p>
        <p>Rook owes Wren a light.</p>
      </st-sheet>`
    },
    {
      state: 'in halves, on paper',
      markup: html`<st-sheet
        halves
        style="--st-side-ground: #fbfaf7; --st-side-ink: #282019; --st-side-ink-muted: #5b5145; --st-side-raised: #ffffff; --st-side-line: #d8d2c8; --st-side-brand: #2f5d46; --st-side-on-brand: #ffffff; --st-side-scheme: light"
      >
        <h2 slot="head">Wren Ashby</h2>
        <st-button slot="stats" variant="primary">Rest</st-button>
        <p>Rook owes Wren a light.</p>
      </st-sheet>`
    }
  ],
  'st-sheet-columns': [
    {
      state: 'two sections',
      markup: html`<st-sheet-columns>
        <section><h2>Gear</h2><p>A long knife.</p></section>
        <section><h2>Bonds</h2><p>Rook owes Wren a light.</p></section>
      </st-sheet-columns>`
    }
  ],
  'st-stat-row': [
    {
      state: 'a strip and tiles',
      markup: html`<st-stat-row label="Trackers">
          <span>Grit 3</span><span>Dread 1</span>
          <button slot="end" type="button" title="2d6">Roll</button>
        </st-stat-row>
        <st-stat-row label="Traits" tiles><span>Wick 2</span><span>Ward +1</span></st-stat-row>`
    }
  ],
  'st-live': [
    {
      state: 'playing',
      markup: html`<st-live main-label="Opposition" side-label="Table" bottom-label="Feed" waiting="bottom" waiting-label="New roll">
        <div slot="bar">The Drowned Lantern</div>
        <div slot="strip">Rook is away tonight.</div>
        <div slot="pinned">Grit 3</div>
        <section><h2>Opposition</h2><p>Two ember moths.</p></section>
        <section slot="side"><h2>Table</h2><p>Three of four here.</p></section>
        <section slot="bottom"><h2>Feed</h2><p>Wren rolled 9.</p></section>
        <div slot="foot">Live</div>
      </st-live>`
    },
    {
      state: 'flat on the table',
      markup: html`<st-live mode="table">
        <section>Opposition</section>
        <div slot="focus"><h2>Grit</h2><p>3</p></div>
      </st-live>`
    }
  ],
  'st-state': (['empty', 'loading', 'not-found', 'offline', 'sign-in-unavailable'] as const).map(
    kind => ({
      state: kind,
      markup: html`<st-state kind=${kind}><st-button slot="actions">Try again</st-button></st-state>`
    })
  ),
  'st-dialog': [
    {
      state: 'open',
      markup: html`<st-dialog open heading="Share this character">
        <p>Anyone with the link can read the sheet.</p>
        <st-button slot="actions">Copy link</st-button>
      </st-dialog>`
    },
    {
      state: 'open, native',
      markup: html`<st-dialog native open>
        <dialog aria-labelledby="dialog-heading">
          <h2 id="dialog-heading">Share this character</h2>
          <button type="button">Close</button>
        </dialog>
      </st-dialog>`
    }
  ],
  'st-confirm': [
    {
      state: 'open',
      markup: html`<st-confirm open heading="Retire Wren Ashby?" message="The sheet moves to your retired characters." confirm-label="Retire" danger></st-confirm>`
    }
  ],
  'st-stop-sign': [
    { state: 'floating', markup: html`<st-stop-sign game="The Hollow Crown"></st-stop-sign>` },
    { state: 'x-card', markup: html`<st-stop-sign x-card game="The Hollow Crown"></st-stop-sign>` }
  ],
  'st-stop-notice': [
    {
      state: 'as a player sees it',
      markup: html`<st-stop-notice game="The Hollow Crown"></st-stop-notice>`
    },
    {
      state: 'as the GM sees it',
      markup: html`<st-stop-notice may-lift by="Wren Ashby" error="Couldn’t resume play. Try again."></st-stop-notice>`
    }
  ],
  'st-popover': [
    {
      state: 'open',
      markup: html`<st-popover open arrow label="More">
        <st-button slot="trigger" variant="quiet">More</st-button>
        <a href="#copy">Copy link</a>
      </st-popover>`
    },
    {
      state: 'closed',
      markup: html`<st-popover label="More">
        <st-button slot="trigger" variant="quiet">More</st-button>
        <a href="#copy">Copy link</a>
      </st-popover>`
    }
  ],
  'st-toaster': [
    {
      state: 'a notice in every tone',
      place: 'after',
      markup: html`<st-toaster></st-toaster>`,
      act: () => {
        for (const tone of ['info', 'success', 'warning', 'danger'] as const)
          toast(`A ${tone} notice.`, {
            tone,
            duration: 0,
            description: 'Your table sees the change.',
            action: { label: 'Undo', onClick: () => undefined }
          })
      }
    }
  ],
  'st-rolling': [{ state: 'dice in the air', markup: html`<st-rolling></st-rolling>` }],
  'st-install-prompt': [
    {
      state: 'offered',
      markup: html`<st-install-prompt></st-install-prompt>`,
      act: () => {
        dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }))
      }
    }
  ]
}
