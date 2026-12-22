import { html } from 'lit'
import type { Specimens } from './specimen'

const VIEWS = [
  { value: 'list', label: 'List' },
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' }
]
const ROLES = [
  { value: 'gm', label: 'GM' },
  { value: 'player', label: 'Player' }
]
const RESULTS = [
  { id: 'keeper', label: 'Lantern Keeper', kicker: 'Calling', href: '#keeper' },
  { id: 'moth', label: 'Ember Moth', kicker: 'Creature', href: '#moth' }
]

/** Types into a search box, so its suggestions open. */
function type(element: HTMLElement, words: string): void {
  const input = element.shadowRoot?.querySelector('input')
  if (!input) throw new Error('st-search drew no input')
  input.focus()
  input.value = words
  input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
}

export const CONTROLS: Specimens = {
  'st-button': [
    {
      state: 'every variant and size',
      markup: html`<st-button variant="primary">Save</st-button>
        <st-button variant="secondary">Preview</st-button>
        <st-button variant="quiet">Cancel</st-button>
        <st-button variant="danger">Retire</st-button>
        <st-button size="sm">Add</st-button>
        <st-button href="#sheet">Open the sheet</st-button>
        <st-button label="Close"><span aria-hidden="true">×</span></st-button>`
    },
    {
      state: 'toggled, busy and disabled',
      markup: html`<st-button toggle pressed>In</st-button>
        <st-button toggle>Out</st-button>
        <st-button busy>Saving</st-button>
        <st-button disabled>Save</st-button>`
    },
    {
      state: 'native',
      markup: html`${(['primary', 'secondary', 'quiet', 'danger'] as const).map(
        variant =>
          html`<st-button native variant=${variant}><button type="button">A ${variant} one</button></st-button> `
      )}
        <st-button native size="sm"><a href="#sheet">Open the sheet</a></st-button>
        <st-button native disabled><button type="button" disabled>Save</button></st-button>`
    }
  ],
  'st-field': [
    {
      state: 'with a hint',
      markup: html`<st-field label="Character name" hint="Players see it." placeholder="Wren Ashby" required></st-field>`
    },
    {
      state: 'with an error',
      markup: html`<st-field label="Email" type="email" value="wren" error="That is not an email address."></st-field>`
    },
    {
      state: 'multiline and disabled',
      markup: html`<st-field label="Notes" multiline value="The lamp is out."></st-field>
        <st-field label="Player" value="Dev" disabled></st-field>`
    },
    {
      state: 'native',
      markup: html`<st-field native><label>Character name <input name="name" /></label></st-field>`
    }
  ],
  'st-select': [
    {
      state: 'with a hint',
      markup: html`<st-select label="Role" hint="GM or player." placeholder="Choose" .options=${ROLES}></st-select>`
    },
    {
      state: 'with an error, and disabled',
      markup: html`<st-select label="Role" error="Choose one." required .options=${ROLES}></st-select>
        <st-select label="Seat" value="gm" disabled .options=${ROLES}></st-select>`
    },
    {
      state: 'native',
      markup: html`<st-select native><label>Role <select><option>GM</option></select></label></st-select>`
    }
  ],
  'st-checkbox': [
    {
      state: 'on, off and disabled',
      markup: html`<st-checkbox checked>Show my notes</st-checkbox>
        <st-checkbox>Email me</st-checkbox>
        <st-checkbox disabled>Archived</st-checkbox>
        <st-checkbox aria-label="Pick Wren Ashby"></st-checkbox>`
    },
    {
      state: 'native',
      markup: html`<st-checkbox native><label><input type="checkbox" checked /> Show my notes</label></st-checkbox>`
    }
  ],
  'st-radio': [
    {
      state: 'native',
      markup: html`<fieldset>
        <legend>Who can see it</legend>
        <st-radio native><label><input type="radio" name="see" checked /> Everyone</label></st-radio>
        <st-radio native><label><input type="radio" name="see" /> Only me</label></st-radio>
      </fieldset>`
    },
    {
      state: 'in a group',
      markup: html`<st-radio-group label="Who can see it" value="all">
        <st-radio value="all">Everyone</st-radio>
        <st-radio value="me">Only me</st-radio>
      </st-radio-group>`
    }
  ],
  'st-radio-group': [
    {
      state: 'chosen, inline',
      markup: html`<st-radio-group label="Pace" value="slow" inline required>
        <st-radio value="slow">Slow</st-radio>
        <st-radio value="fast">Fast</st-radio>
        <st-radio value="none" disabled>None</st-radio>
      </st-radio-group>`
    },
    {
      state: 'disabled',
      markup: html`<st-radio-group label="Pace" disabled>
        <st-radio value="slow">Slow</st-radio>
        <st-radio value="fast">Fast</st-radio>
      </st-radio-group>`
    }
  ],
  'st-switch': [
    {
      state: 'on, off and disabled',
      markup: html`<st-switch checked>Show the GM's notes</st-switch>
        <st-switch>Open to new players</st-switch>
        <st-switch disabled>Archived</st-switch>`
    }
  ],
  'st-segmented': [
    {
      state: 'one of a few',
      markup: html`<st-segmented label="View" value="list" .options=${VIEWS}></st-segmented>`
    },
    {
      state: 'any number',
      markup: html`<st-segmented label="Show" multiple .values=${['list', 'table']} .options=${VIEWS}></st-segmented>`
    },
    {
      state: "around the site's own buttons",
      markup: html`<st-segmented label="Sort">
        <button type="button" aria-pressed="true">Name</button>
        <button type="button" aria-pressed="false">Level</button>
      </st-segmented>`
    }
  ],
  'st-tabs': [
    {
      state: 'drawn from its panels',
      markup: html`<st-tabs label="Lantern Keeper" .selected=${1}>
        <st-tab-panel label="Overview">The Keeper holds the light.</st-tab-panel>
        <st-tab-panel label="Abilities">Push the Dark, Steady Flame.</st-tab-panel>
      </st-tabs>`
    }
  ],
  'st-tab-panel': [
    {
      state: 'selected, beside one that is not',
      markup: html`<st-tabs label="Gear">
        <st-tab-panel label="Carried" selected>A hooded lantern. <a href="#oil">Oil</a></st-tab-panel>
        <st-tab-panel label="Stowed">A long knife.</st-tab-panel>
      </st-tabs>`
    }
  ],
  'st-tab-list': [
    {
      state: 'drawing the row elsewhere',
      markup: html`<st-tabs label="Campaign">
        <st-tab-list label="Campaign pages"></st-tab-list>
        <st-tab-panel label="Overview">Friday, seven o'clock.</st-tab-panel>
        <st-tab-panel label="Party">Four at the table.</st-tab-panel>
      </st-tabs>`
    }
  ],
  'st-tab': [
    {
      state: 'written by the site',
      markup: html`<st-tabs label="Campaign">
        <st-tab-list><st-tab selected>Overview</st-tab><st-tab>Party</st-tab></st-tab-list>
        <st-tab-panel selected>Friday, seven o'clock.</st-tab-panel>
        <st-tab-panel>Four at the table.</st-tab-panel>
      </st-tabs>`
    }
  ],
  'st-theme-toggle': [{ state: 'on System', markup: html`<st-theme-toggle></st-theme-toggle>` }],
  'st-tooltip': [
    {
      state: 'showing',
      markup: html`<st-tooltip text="Roll 2d6" delay="0"><button type="button">Roll</button></st-tooltip>`,
      act: element => element.querySelector('button')?.focus({ focusVisible: true } as FocusOptions)
    }
  ],
  'st-search': [
    {
      state: 'at rest',
      markup: html`<st-search label="Search Lanternfall" placeholder="Callings, creatures…"></st-search>`
    },
    {
      state: 'suggesting',
      markup: html`<st-search variant="hero" label="Search Lanternfall" filter autoactive .results=${RESULTS}></st-search>`,
      act: element => type(element, 'e')
    },
    {
      state: 'with no match',
      markup: html`<st-search label="Search Lanternfall" filter .results=${RESULTS}></st-search>`,
      act: element => type(element, 'zzz')
    }
  ],
  'st-share': [
    {
      state: 'private',
      markup: html`<st-share value="private" url="https://example.test/s/1"></st-share>`
    },
    {
      state: 'by link',
      markup: html`<st-share value="link" url="https://example.test/s/1"></st-share>`
    }
  ],
  'st-licence-tick': [
    {
      state: 'ticked, clear and disabled',
      markup: html`<st-licence-tick licence="CC BY 4.0" checked></st-licence-tick>
        <st-licence-tick licence="CC BY 4.0"></st-licence-tick>
        <st-licence-tick licence="CC BY 4.0" disabled></st-licence-tick>`
    }
  ],
  'st-track': [
    {
      state: 'read and set',
      markup: html`<st-track label="Dread" max="6" value="4"></st-track>
        <st-track label="Oil" max="5" value="2" shape="pip" editable></st-track>`
    }
  ],
  'st-clock': [
    {
      state: 'read and set',
      markup: html`<st-clock label="Reinforcements" segments="6" value="2"></st-clock>
        <st-clock label="Ritual" segments="4" value="0" value-text="Not begun" editable></st-clock>`
    }
  ]
}
