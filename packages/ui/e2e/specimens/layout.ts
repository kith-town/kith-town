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
  'st-split': [
    {
      state: 'every region',
      markup: html`<st-split side-label="About weapons">
        <h1 slot="head">Weapons</h1>
        <nav slot="tabs" aria-label="Weapons"><a href="#melee">Melee</a> <a href="#ranged">Ranged</a></nav>
        <st-button slot="actions">Add one</st-button>
        <p slot="side">Forty-two weapons, by <a href="#tier">tier</a>.</p>
        <st-button slot="more">Clear the filters</st-button>
        <p>A long knife, and a longer one.</p>
      </st-split>`
    },
    {
      state: 'the page alone',
      markup: html`<st-split><h1 slot="head">Weapons</h1><p>None yet.</p></st-split>`
    }
  ],
  'st-sheet': [
    {
      state: 'every region',
      markup: html`<st-sheet rail-label="At the table">
        <h2 slot="head">Wren Ashby</h2>
        <nav slot="pages" aria-label="Sheet pages"><a href="#sheet">Sheet</a> <a href="#log">Log</a></nav>
        <st-button slot="actions">Share</st-button>
        <p slot="stats">Grit 3, Wick 2</p>
        <div slot="bar">Grit 3, Wick 2</div>
        <section><h3>Gear</h3><p>A long knife.</p></section>
        <section slot="rail"><h3>Party</h3><p>Rook is here.</p></section>
      </st-sheet>`
    },
    {
      state: 'in halves',
      markup: html`<st-sheet halves>
        <h2 slot="head">Wren Ashby</h2>
        <nav slot="pages" aria-label="Sheet pages"><a href="#play">Play</a> <a href="#story">Story</a></nav>
        <st-button slot="actions">Share</st-button>
        <p slot="stats">Grit 3, Wick 2</p>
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
  'st-state': (
    ['empty', 'loading', 'not-found', 'offline', 'error', 'sign-in-unavailable'] as const
  ).map(kind => ({
    state: kind,
    markup: html`<st-state kind=${kind}><st-button slot="actions">Try again</st-button></st-state>`
  })),
  'st-dialog': [
    {
      state: 'open',
      markup: html`<st-dialog open heading="Share this character">
        <p>Anyone with the link can read the sheet.</p>
        <st-button slot="actions">Copy link</st-button>
      </st-dialog>`
    },
    {
      state: 'open, a step in, with more than fits',
      markup: html`<st-dialog open heading="Choose a trade" about="What Wren did before." back="Name">
        ${Array.from({ length: 40 }, (_, row) => html`<p>Trade ${row + 1}</p>`)}
        <st-button slot="actions">Skip</st-button>
        <st-button slot="actions" variant="primary">Choose</st-button>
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
    },
    {
      state: 'with something to do first',
      markup: html`<st-confirm open heading="Delete Wren Ashby?" gone="Deleted: the sheet and its notes." kept="Kept: the campaign." confirm-label="Delete" danger .first=${{ label: 'Export a copy first', does: () => undefined }}></st-confirm>`
    }
  ],
  'st-save-ask': [
    {
      state: 'open',
      markup: html`<st-save-ask open heading="Hit Points changed in two places" message="Wren Ashby was changed here and somewhere else. Which one should it keep?" mine="3" theirs="5"></st-save-ask>`
    }
  ],
  'st-offline': [
    {
      state: 'offline',
      markup: html`<st-offline>You’re offline. The rules still work.</st-offline>`,
      act: element => {
        ;(element as HTMLElement & { offline: boolean }).offline = true
      }
    }
  ],
  'st-ghost': [
    { state: 'a heading and lines', markup: html`<st-ghost lines="3" heading></st-ghost>` },
    {
      state: 'a box beside a line',
      markup: html`<st-ghost box style="--st-ghost-width: 8rem"></st-ghost><st-ghost label=""></st-ghost>`
    }
  ],
  'st-menu': [
    {
      state: 'closed',
      markup: html`<st-menu label="More for Wren Ashby"><button type="button">Edit</button></st-menu>`
    },
    {
      state: 'open',
      markup: html`<st-menu open label="More for Wren Ashby">
        <button type="button">Edit</button>
        <a href="#print">Print</a>
        <button type="button" data-danger>Remove</button>
      </st-menu>`
    },
    {
      state: 'native, open',
      markup: html`<st-menu native label="Condition of the lantern" align="start">
        <button slot="trigger" type="button">Lit</button>
        <div role="menuitemradio" aria-checked="true">Lit</div>
        <div role="menuitemradio" aria-checked="false">Spent</div>
        <div role="separator"></div>
        <div role="menuitem" aria-disabled="true">Refill</div>
      </st-menu>`,
      act: element => element.querySelector('button')?.click()
    }
  ],
  'st-stop-sign': [
    { state: 'floating', markup: html`<st-stop-sign game="The Hollow Crown"></st-stop-sign>` },
    {
      state: 'in its strip on a phone',
      markup: html`<st-stop-sign strip game="The Hollow Crown"></st-stop-sign>`
    },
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
    },
    {
      state: 'as a band under the header',
      markup: html`<st-stop-notice band may-lift by="Wren Ashby" game="The Hollow Crown"></st-stop-notice>`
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
