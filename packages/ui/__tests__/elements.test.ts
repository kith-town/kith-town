import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import '../src/account-menu'
import type { StBackupTools } from '../src/backup-tools'
import '../src/backup-tools'
import type { StDiscordReply } from '../src/discord-reply'
import '../src/discord-reply'
import type { StThemeToggle } from '../src/theme-toggle'
import { themeHeadScript } from '../src/theme-toggle'
import '../src/theme-toggle'
import '../src/tab'
import '../src/box'
import '../src/button'
import type { StCitation } from '../src/citation'
import '../src/citation'
import { confirmDialog } from '../src/confirm'
import type { StDialog } from '../src/dialog'
import '../src/dialog'
import type { StEntityCard } from '../src/entity-card'
import '../src/entity-card'
import type { StCheckbox } from '../src/checkbox'
import '../src/checkbox'
import type { StField } from '../src/field'
import '../src/field'
import type { StSelect } from '../src/select'
import '../src/select'
import '../src/footer'
import '../src/jrvs-works-stamp'
import '../src/tip-jar'
import '../src/kithtown-stamp'
import '../src/note'
import '../src/page'
import type { StPopover } from '../src/popover'
import type { StToaster } from '../src/toaster'
import '../src/popover'
import '../src/prose'
import type { StRadio } from '../src/radio'
import type { StRadioGroup } from '../src/radio-group'
import '../src/radio'
import '../src/radio-group'
import type { StTooltip } from '../src/tooltip'
import '../src/tooltip'
import type { StSearch } from '../src/search'
import { filterResults } from '../src/search'
import type { StSegmented } from '../src/segmented'
import '../src/segmented'
import '../src/stat-block'
import '../src/state'
import type { StSwitch } from '../src/switch'
import '../src/switch'
import type { StTabs } from '../src/tabs'
import '../src/tab-list'
import '../src/tabs'
import { toast } from '../src/toaster'
import '../src/toaster'

afterEach(() => {
  document.body.replaceChildren()
})

/** Mounts `markup`, waits for its first element to render, and returns it. */
async function mount<E extends LitElement>(markup: string): Promise<E> {
  document.body.innerHTML = markup
  const element = document.body.firstElementChild as E
  await element.updateComplete
  return element
}

const shadow = (element: Element): ShadowRoot => {
  if (element.shadowRoot === null) throw new Error(`${element.localName} has no shadow root`)
  return element.shadowRoot
}

const text = (element: Element): string =>
  (shadow(element).textContent ?? '').replace(/\s+/g, ' ').trim()

const nextEvent = <T extends Event>(target: EventTarget, type: string): Promise<T> =>
  new Promise(resolve =>
    target.addEventListener(type, event => resolve(event as T), { once: true })
  )

describe('layout', () => {
  test('st-box draws its label tab and slots its content', async () => {
    const box = await mount('<st-box label="Gear" tone="sunken" pad="2">Body</st-box>')
    expect(shadow(box).querySelector('[part="label"]')?.textContent).toBe('Gear')
    expect(shadow(box).querySelector('slot')).not.toBeNull()
    expect(box.getAttribute('tone')).toBe('sunken')
  })

  test('st-box native draws nothing but its slot, label tab included', async () => {
    const box = await mount(
      '<st-box native label="Gear"><div class="site-panel">Body</div></st-box>'
    )
    expect(shadow(box).querySelector('[part="label"]')).toBeNull()
    expect(shadow(box).querySelector('[part="body"]')).toBeNull()
    expect(shadow(box).querySelector('slot')).not.toBeNull()
    expect(box.hasAttribute('native')).toBe(true)
  })

  test('st-page draws the main column between its header and footer slots', async () => {
    const page = await mount('<st-page><p>Body</p></st-page>')
    expect(shadow(page).querySelector('main slot')).not.toBeNull()
    expect(shadow(page).querySelector('slot[name="footer"]')).not.toBeNull()
  })

  test("st-page native adds no landmark, so the site's <main> is the page's only one", async () => {
    const page = await mount(
      '<st-page native><header></header><main>Body</main><footer></footer></st-page>'
    )
    expect(shadow(page).querySelector('main')).toBeNull()
    // The named slots stay, so a header or footer slotted by name still shows.
    expect([...shadow(page).querySelectorAll('slot')].map(slot => slot.name)).toEqual([
      'header',
      '',
      'footer'
    ])
    expect(page.querySelectorAll('main')).toHaveLength(1)
  })
})

describe('controls', () => {
  test('st-button renders a button, or a link with an href', async () => {
    const button = await mount('<st-button variant="primary">Save</st-button>')
    expect(shadow(button).querySelector('button')?.getAttribute('type')).toBe('button')
    const link = await mount('<st-button href="/callings/">Callings</st-button>')
    expect(shadow(link).querySelector('a')?.getAttribute('href')).toBe('/callings/')
  })

  test("a native st-button keeps the site's own button in the page and draws no second", async () => {
    const host = await mount(
      '<st-button native size="sm"><button type="submit">Save</button></st-button>'
    )
    expect(shadow(host).querySelector('button, a')).toBeNull()
    expect(shadow(host).querySelector('slot')).not.toBeNull()
    expect(host.querySelector('button')?.textContent).toBe('Save')
    expect(host.hasAttribute('native')).toBe(true)
  })

  test.each([
    ['button.css', 5],
    ['field.css', 4],
    ['choice.css', 4]
  ] as const)('%s styles native controls at zero specificity', async (file, least) => {
    const sheet = await Bun.file(new URL(`../css/${file}`, import.meta.url)).text()
    const selectors = sheet
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map(rule => rule.split('{')[0]?.trim() ?? '')
      .filter(Boolean)
      .flatMap(list => list.split(/,(?![^()]*\))/).map(selector => selector.trim()))
    expect(selectors.length).toBeGreaterThan(least)
    for (const selector of selectors) {
      expect(selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').replace(/[\s>]/g, '')).toBe(
        ''
      )
    }
  })

  test('st-button is a toggle only when toggle is set, and announces pressed', async () => {
    const plain = await mount('<st-button pressed>Save</st-button>')
    expect(shadow(plain).querySelector('button')?.hasAttribute('aria-pressed')).toBe(false)
    const off = await mount<LitElement & { pressed: boolean }>('<st-button toggle>Mine</st-button>')
    expect(shadow(off).querySelector('button')?.getAttribute('aria-pressed')).toBe('false')
    off.pressed = true
    await off.updateComplete
    expect(off.hasAttribute('pressed')).toBe(true)
    expect(shadow(off).querySelector('button')?.getAttribute('aria-pressed')).toBe('true')
  })

  test('a link-style st-button takes its own rel, or noopener for a new tab', async () => {
    const blank = await mount('<st-button href="/a/" target="_blank">A</st-button>')
    expect(shadow(blank).querySelector('a')?.getAttribute('rel')).toBe('noopener')
    const own = await mount(
      '<st-button href="/a/" target="_blank" rel="noopener noreferrer">A</st-button>'
    )
    expect(shadow(own).querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer')
    const added = await mount('<st-button href="/a/" target="_blank" rel="external">A</st-button>')
    expect(shadow(added).querySelector('a')?.getAttribute('rel')).toBe('external noopener')
  })

  test('a busy st-button stops presses from reaching listeners', async () => {
    const button = await mount('<st-button busy>Save</st-button>')
    let pressed = 0
    button.addEventListener('click', () => {
      pressed++
    })
    shadow(button).querySelector('button')?.click()
    expect(pressed).toBe(0)
    expect(shadow(button).querySelector('button')?.getAttribute('aria-busy')).toBe('true')
    // Busy, never disabled: a disabled button would drop the keyboard's place.
    expect(shadow(button).querySelector('button')?.disabled).toBe(false)
  })

  test('st-field wires its label, hint and error to the input and tracks the value', async () => {
    const field = await mount<StField>(
      '<st-field label="Name" hint="As on the sheet" required></st-field>'
    )
    const input = shadow(field).querySelector('input') as HTMLInputElement
    expect(shadow(field).querySelector('label')?.getAttribute('for')).toBe(input.id)
    expect(input.getAttribute('aria-describedby')).toBe('hint')
    input.value = 'Rook'
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    expect(field.value).toBe('Rook')
    field.error = 'Too short'
    await field.updateComplete
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe('hint error')
    field.error = ''
    await field.updateComplete
    expect(input.classList.contains('invalid')).toBe(false)
    expect(field.hasAttribute('error')).toBe(false)
  })

  test("a native st-field keeps the site's own label and input in the page and joins no form", async () => {
    const form = document.createElement('form')
    form.innerHTML =
      '<st-field native><label for="n">Name</label><input id="n" name="n" value="Rook"></st-field>'
    document.body.append(form)
    const field = form.querySelector('st-field') as StField
    await field.updateComplete
    expect(shadow(field).querySelector('input, label')).toBeNull()
    expect(shadow(field).querySelector('slot')).not.toBeNull()
    expect([...new FormData(form).entries()]).toEqual([['n', 'Rook']])
  })

  test('st-select draws its options and tracks the pick', async () => {
    const form = document.createElement('form')
    form.innerHTML = '<st-select name="role" label="Role" hint="Who you are here"></st-select>'
    document.body.append(form)
    const pick = form.querySelector('st-select') as StSelect
    pick.options = [
      { value: 'gm', label: 'GM' },
      { value: 'player', label: 'Player' },
      { value: 'off', label: 'Off', disabled: true }
    ]
    pick.value = 'player'
    await pick.updateComplete
    const select = shadow(pick).querySelector('select') as HTMLSelectElement
    expect(shadow(pick).querySelector('label')?.getAttribute('for')).toBe(select.id)
    expect(select.getAttribute('aria-describedby')).toBe('hint')
    expect([...select.options].map(option => option.textContent)).toEqual(['GM', 'Player', 'Off'])
    expect(select.options[2]?.disabled).toBe(true)
    expect(select.value).toBe('player')
    const changed = nextEvent(pick, 'change')
    select.value = 'gm'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await changed
    expect(pick.value).toBe('gm')
    pick.error = 'Pick one'
    await pick.updateComplete
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(select.getAttribute('aria-describedby')).toBe('hint error')
  })

  test('st-select reads its options from JSON, as a server-rendered page writes them', async () => {
    const pick = await mount<StSelect>(
      `<st-select placeholder="Choose" options='[{"value":"a","label":"A"}]'></st-select>`
    )
    const select = shadow(pick).querySelector('select') as HTMLSelectElement
    expect([...select.options].map(option => option.textContent)).toEqual(['Choose', 'A'])
    expect(pick.value).toBe('')
  })

  test('st-select keeps a value set before its options arrive, and survives no options', async () => {
    const pick = await mount<StSelect>('<st-select></st-select>')
    pick.value = 'player'
    await pick.updateComplete
    expect(pick.value).toBe('player')
    pick.options = [
      { value: 'gm', label: 'GM' },
      { value: 'player', label: 'Player' }
    ]
    await pick.updateComplete
    expect((shadow(pick).querySelector('select') as HTMLSelectElement).value).toBe('player')
    pick.options = undefined as unknown as readonly []
    await pick.updateComplete
    expect(shadow(pick).querySelectorAll('option')).toHaveLength(0)
  })

  test("a native st-select keeps the site's own select in the page and joins no form", async () => {
    const form = document.createElement('form')
    form.innerHTML =
      '<st-select native><select name="s"><option value="x" selected>X</option></select></st-select>'
    document.body.append(form)
    const pick = form.querySelector('st-select') as StSelect
    await pick.updateComplete
    expect(shadow(pick).querySelector('select')).toBeNull()
    expect(shadow(pick).querySelector('slot')).not.toBeNull()
    expect([...new FormData(form).entries()]).toEqual([['s', 'x']])
  })

  test('st-checkbox checks on a press, fires change and submits its value', async () => {
    const form = document.createElement('form')
    form.innerHTML = '<st-checkbox name="pilot" value="yes">Pilot</st-checkbox>'
    document.body.append(form)
    const box = form.querySelector('st-checkbox') as StCheckbox
    await box.updateComplete
    const input = shadow(box).querySelector('input') as HTMLInputElement
    expect(input.type).toBe('checkbox')
    expect(shadow(box).querySelector('label')?.contains(input)).toBe(true)
    const changed = nextEvent(box, 'change')
    input.click()
    await changed
    await box.updateComplete
    expect(box.checked).toBe(true)
    expect(box.hasAttribute('checked')).toBe(true)
  })

  test('a click on the host (as a page label for it sends) presses st-checkbox', async () => {
    const box = await mount<StCheckbox>('<st-checkbox id="p"></st-checkbox>')
    box.click()
    await box.updateComplete
    expect(box.checked).toBe(true)
    box.click()
    await box.updateComplete
    expect(box.checked).toBe(false)
  })

  test('st-radio-group clears on reset, on an empty value and when the page unchecks its radio', async () => {
    const form = document.createElement('form')
    form.innerHTML =
      '<st-radio-group name="k"><st-radio value="a">A</st-radio><st-radio value="b">B</st-radio></st-radio-group>'
    document.body.append(form)
    const group = form.querySelector('st-radio-group') as StRadioGroup
    await group.updateComplete
    const radios = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all(radios.map(radio => radio.updateComplete))
    ;(shadow(radios[1] as StRadio).querySelector('[role="radio"]') as HTMLElement).click()
    // happy-dom's reset does not reach form-associated elements: call what the browser would.
    group.formResetCallback()
    await group.updateComplete
    expect(group.value).toBe('')
    expect(radios.map(radio => radio.checked)).toEqual([false, false])
    ;(shadow(radios[0] as StRadio).querySelector('[role="radio"]') as HTMLElement).click()
    await radios[0]?.updateComplete
    ;(radios[0] as StRadio).checked = false
    await radios[0]?.updateComplete
    await group.updateComplete
    expect(group.value).toBe('')
  })

  test('radios that share a value are told apart, and one arriving checked takes the choice', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group><st-radio>A</st-radio><st-radio>B</st-radio></st-radio-group>'
    )
    const radios = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all(radios.map(radio => radio.updateComplete))
    ;(shadow(radios[1] as StRadio).querySelector('[role="radio"]') as HTMLElement).click()
    expect(radios.map(radio => radio.checked)).toEqual([false, true])
    const late = document.createElement('st-radio') as StRadio
    late.setAttribute('value', 'late')
    late.setAttribute('checked', '')
    group.append(late)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(group.value).toBe('late')
    // A click on a radio's host presses it; removing the chosen radio clears the choice.
    ;(radios[0] as StRadio).click()
    expect(radios[0]?.checked).toBe(true)
    radios[0]?.remove()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(group.value).toBe('')
  })

  test('the host aria-label names the box, the radio and the group inside', async () => {
    const box = await mount<StCheckbox>('<st-checkbox aria-label="Select row"></st-checkbox>')
    expect(shadow(box).querySelector('input')?.getAttribute('aria-label')).toBe('Select row')
    const group = await mount<StRadioGroup>(
      '<st-radio-group aria-label="Class"><st-radio aria-label="Hacker"></st-radio></st-radio-group>'
    )
    const radio = group.querySelector('st-radio') as StRadio
    await radio.updateComplete
    expect(shadow(group).querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe(
      'Class'
    )
    expect(shadow(radio).querySelector('[role="radio"]')?.getAttribute('aria-label')).toBe('Hacker')
    // Checked by the page after it joined, before its first render: it takes the choice.
    const late = document.createElement('st-radio') as StRadio
    late.value = 'late'
    group.append(late)
    late.checked = true
    await late.updateComplete
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(group.value).toBe('late')
    expect(late.checked).toBe(true)
  })

  test("a native st-checkbox keeps the site's own input and draws none", async () => {
    const box = await mount<StCheckbox>(
      '<st-checkbox native><label><input type="checkbox" checked> Pilot</label></st-checkbox>'
    )
    expect(shadow(box).querySelector('input')).toBeNull()
    expect(box.querySelector('input')?.checked).toBe(true)
  })

  test('st-radio-group holds one choice, moves it with the arrows and fires change', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group name="kind" label="Kind"><st-radio value="a">A</st-radio><st-radio value="b" checked>B</st-radio><st-radio value="c" disabled>C</st-radio></st-radio-group>'
    )
    await group.updateComplete
    const radios = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all(radios.map(radio => radio.updateComplete))
    expect(group.value).toBe('b')
    expect(shadow(group).querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe(
      'Kind'
    )
    const inner = (radio: StRadio) => shadow(radio).querySelector('[role="radio"]') as HTMLElement
    expect(radios.map(radio => inner(radio).getAttribute('tabindex'))).toEqual(['-1', '0', null])

    const pressed = nextEvent(group, 'change')
    inner(radios[0] as StRadio).click()
    await pressed
    await Promise.all(radios.map(radio => radio.updateComplete))
    expect(group.value).toBe('a')
    expect(radios.map(radio => radio.checked)).toEqual([true, false, false])
    expect(inner(radios[0] as StRadio).getAttribute('aria-checked')).toBe('true')

    const arrowDown = (radio: StRadio) =>
      inner(radio).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true })
      )
    arrowDown(radios[0] as StRadio)
    expect(group.value).toBe('b')
    // From B, ArrowDown skips the disabled C and wraps round to A.
    arrowDown(radios[1] as StRadio)
    expect(group.value).toBe('a')

    // A radio the page checks takes the choice, with no change event.
    let changes = 0
    group.addEventListener('change', () => changes++)
    await group.updateComplete
    ;(radios[1] as StRadio).checked = true
    await radios[1]?.updateComplete
    expect(group.value).toBe('b')
    expect(changes).toBe(0)

    inner(radios[2] as StRadio).click()
    expect(group.value).toBe('b')

    // Renaming the chosen radio carries the group's value with it.
    ;(radios[1] as StRadio).setAttribute('value', 'b2')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(group.value).toBe('b2')
    expect(radios[1]?.checked).toBe(true)
    ;(radios[1] as StRadio).setAttribute('value', 'b')
    await new Promise(resolve => setTimeout(resolve, 0))

    // A group value written in code wins over a stale press on what was chosen.
    group.value = 'a'
    inner(radios[1] as StRadio).click()
    expect(group.value).toBe('b')
  })

  test('a disabled st-radio-group disables its radios and gives them back', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group disabled><st-radio value="a">A</st-radio></st-radio-group>'
    )
    const radio = group.querySelector('st-radio') as StRadio
    await radio.updateComplete
    expect(shadow(radio).querySelector('[role="radio"]')?.getAttribute('aria-disabled')).toBe(
      'true'
    )
    group.disabled = false
    await group.updateComplete
    await radio.updateComplete
    expect(radio.disabled).toBe(false)
    expect(shadow(radio).querySelector('[role="radio"]')?.hasAttribute('aria-disabled')).toBe(false)
  })

  test('st-radio-group moves its tab stop off a radio that becomes disabled, and ignores keys from elsewhere', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group><st-radio value="a">A</st-radio><st-radio value="b">B</st-radio><input id="other"></st-radio-group>'
    )
    const radios = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all(radios.map(radio => radio.updateComplete))
    expect(radios.map(radio => radio.tabbable)).toEqual([true, false])
    radios[0]?.setAttribute('disabled', '')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(radios.map(radio => radio.tabbable)).toEqual([false, true])
    const key = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    group.querySelector('#other')?.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(false)
    expect(group.value).toBe('')
  })

  test('a radio whose value is empty stays chosen and comes back on reset', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group><st-radio value="" checked>None</st-radio><st-radio value="a">A</st-radio></st-radio-group>'
    )
    const radios = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all(radios.map(radio => radio.updateComplete))
    expect(radios.map(radio => radio.checked)).toEqual([true, false])
    ;(radios[1] as StRadio).click()
    group.formResetCallback()
    expect(radios.map(radio => radio.checked)).toEqual([true, false])
    // A radio taken out of a disabled group is its own again.
    group.disabled = true
    await group.updateComplete
    const out = radios[1] as StRadio
    document.body.append(out)
    expect(out.groupDisabled).toBe(false)
    expect(out.tabbable).toBe(true)
  })

  test('the page unchecking one radio and checking another in one tick moves the choice', async () => {
    const group = await mount<StRadioGroup>(
      '<st-radio-group><st-radio value="a" checked>A</st-radio><st-radio value="b">B</st-radio></st-radio-group>'
    )
    const [a, b] = [...group.querySelectorAll('st-radio')] as StRadio[]
    await Promise.all([a?.updateComplete, b?.updateComplete])
    ;(a as StRadio).checked = false
    ;(b as StRadio).checked = true
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(group.value).toBe('b')
    expect([a?.checked, b?.checked]).toEqual([false, true])
  })

  test("a native st-radio keeps the site's own input and draws none", async () => {
    const radio = await mount<StRadio>(
      '<st-radio native><label><input type="radio" name="k" value="a"> A</label></st-radio>'
    )
    expect(shadow(radio).querySelector('[role="radio"]')).toBeNull()
    expect(radio.querySelector('input')?.value).toBe('a')
  })

  test('a fieldset disables a control without touching its own disabled', async () => {
    const button = await mount<
      LitElement & { disabled: boolean; formDisabledCallback(d: boolean): void }
    >('<st-button disabled>Save</st-button>')
    button.formDisabledCallback(true)
    button.formDisabledCallback(false)
    await button.updateComplete
    expect(button.disabled).toBe(true)
    expect(shadow(button).querySelector('button')?.disabled).toBe(true)
  })

  // A browser calls formDisabledCallback for the element's own attribute too, as Lit removes it mid-update.
  test.each([
    'st-button',
    'st-checkbox',
    'st-field',
    'st-select',
    'st-switch',
    'st-segmented options=\'[{"value":"a","label":"A"}]\''
  ])('a disabled <%s> that is enabled again is drawn enabled', async tag => {
    const control = await mount<
      LitElement & { disabled: boolean; formDisabledCallback(d: boolean): void }
    >(`<${tag} disabled>Save</${tag.split(' ')[0]}>`)
    control.formDisabledCallback(true)
    await control.updateComplete
    const remove = control.removeAttribute.bind(control)
    control.removeAttribute = name => {
      remove(name)
      if (name === 'disabled') control.formDisabledCallback(false)
    }
    const drawnOff = (): boolean => shadow(control).querySelector('[disabled]') !== null
    expect(drawnOff()).toBe(true)
    control.disabled = false
    await control.updateComplete
    // One more turn: the update asked for once that one was done.
    await new Promise(resolve => setTimeout(resolve))
    expect(drawnOff()).toBe(false)
  })

  test('a busy link-style st-button is a button, so a press does not navigate', async () => {
    const button = await mount('<st-button href="/save/" busy>Save</st-button>')
    expect(shadow(button).querySelector('a')).toBeNull()
    expect(shadow(button).querySelector('button')).not.toBeNull()
  })

  test('st-switch flips and fires change', async () => {
    const toggle = await mount<StSwitch>('<st-switch>Dark mode</st-switch>')
    const changed = nextEvent(toggle, 'change')
    shadow(toggle).querySelector('button')?.click()
    await changed
    await toggle.updateComplete
    expect(toggle.checked).toBe(true)
    expect(shadow(toggle).querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe(
      'true'
    )
  })

  test('st-switch goes back when its change is cancelled', async () => {
    const toggle = await mount<StSwitch>('<st-switch>Share</st-switch>')
    const seen: Array<{ checked: boolean; cancelable: boolean }> = []
    toggle.addEventListener('change', event => {
      seen.push({ checked: toggle.checked, cancelable: event.cancelable })
      event.preventDefault()
    })
    shadow(toggle).querySelector('button')?.click()
    await toggle.updateComplete
    expect(seen).toEqual([{ checked: true, cancelable: true }])
    expect(toggle.checked).toBe(false)
    expect(shadow(toggle).querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe(
      'false'
    )
    expect(shadow(toggle).querySelector('[part="thumb"]')).not.toBeNull()
  })

  test('st-tooltip describes its content and opens its bubble in the top layer', async () => {
    const tooltip = await mount<StTooltip>(
      '<st-tooltip text="Legal at the start" delay="10"><button>Mule</button></st-tooltip>'
    )
    expect(tooltip.querySelector('button')?.getAttribute('aria-description')).toBe(
      'Legal at the start'
    )
    const tip = shadow(tooltip).querySelector<HTMLElement>('[part="tip"]')
    if (tip === null) throw new Error('no tip')
    expect(tip.getAttribute('popover')).toBe('manual')
    const calls: string[] = []
    tip.showPopover = () => calls.push('show')
    tip.hidePopover = () => calls.push('hide')
    tooltip.dispatchEvent(new Event('pointerenter'))
    expect(calls).toEqual([])
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(calls).toEqual(['show'])
    expect(tip.style.top).not.toBe('')
    tooltip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    tooltip.dispatchEvent(new Event('pointerleave'))
    expect(calls).toEqual(['show', 'hide'])
  })

  test('st-tabs builds tabs from its panels and moves with the arrow keys', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs><st-tab-panel label="One" selected>1</st-tab-panel><st-tab-panel label="Two">2</st-tab-panel></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const buttons = shadow(tabs).querySelectorAll('[role="tab"]')
    expect([...buttons].map(button => button.textContent)).toEqual(['One', 'Two'])
    const changed = nextEvent<CustomEvent<{ index: number }>>(tabs, 'st-change')
    shadow(tabs)
      .querySelector('[role="tablist"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect((await changed).detail.index).toBe(1)
    await tabs.updateComplete
    const panels = tabs.querySelectorAll('st-tab-panel')
    expect(panels[0]?.hasAttribute('selected')).toBe(false)
    expect(panels[1]?.hasAttribute('selected')).toBe(true)
  })

  test('st-tab-list draws the tab row where it sits, for panels anywhere inside', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs><header><st-tab-list label="View"></st-tab-list></header><section><st-tab-panel label="One" selected>1</st-tab-panel><st-tab-panel label="Two">2</st-tab-panel></section></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const list = tabs.querySelector('st-tab-list') as LitElement
    await list.updateComplete
    expect(shadow(tabs).querySelector('[role="tablist"]')).toBeNull()
    const row = shadow(list).querySelector('[role="tablist"]')
    expect(row?.getAttribute('aria-label')).toBe('View')
    const buttons = shadow(list).querySelectorAll<HTMLButtonElement>('[role="tab"]')
    expect([...buttons].map(button => button.textContent)).toEqual(['One', 'Two'])
    const changed = nextEvent<CustomEvent<{ index: number }>>(tabs, 'st-change')
    buttons[1]?.click()
    expect((await changed).detail.index).toBe(1)
    await tabs.updateComplete
    await list.updateComplete
    const panels = tabs.querySelectorAll('st-tab-panel')
    expect(panels[1]?.hasAttribute('selected')).toBe(true)
    expect(shadow(list).querySelectorAll('[role="tab"]')[1]?.getAttribute('aria-selected')).toBe(
      'true'
    )
  })

  test('an st-tabs inside a panel keeps its panels out of the outer row', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs><st-tab-panel label="Outer" selected><st-tabs><st-tab-panel label="Inner A" selected>a</st-tab-panel><st-tab-panel label="Inner B">b</st-tab-panel></st-tabs></st-tab-panel><st-tab-panel label="Other">o</st-tab-panel></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const labels = [...shadow(tabs).querySelectorAll('[role="tab"]')].map(tab => tab.textContent)
    expect(labels).toEqual(['Outer', 'Other'])
  })

  test('st-tab-panel upgrades inside an st-tabs that has not upgraded yet', async () => {
    // An Astro page loads each element's script on its own, so a panel can
    // upgrade first. Its parent is then a plain element with no requestUpdate.
    const tabs = await mount<StTabs>('<st-tabs><st-tab-panel label="One"></st-tab-panel></st-tabs>')
    const panel = tabs.querySelector('st-tab-panel') as LitElement & { label: string }
    await panel.updateComplete
    Object.defineProperty(tabs, 'requestUpdate', { value: undefined, configurable: true })
    try {
      panel.label = 'Two'
      await panel.updateComplete
      expect(panel.getAttribute('aria-label')).toBe('Two')
    } finally {
      Reflect.deleteProperty(tabs, 'requestUpdate')
    }
  })

  test('st-segmented picks with a press and with the arrow keys', async () => {
    const segmented = await mount<StSegmented>(
      `<st-segmented label="View" options='[{"value":"list","label":"List"},{"value":"cards","label":"Cards"}]'></st-segmented>`
    )
    const radios = shadow(segmented).querySelectorAll<HTMLElement>('[role="radio"]')
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true')
    radios[1]?.click()
    expect(segmented.value).toBe('cards')
    shadow(segmented)
      .querySelector('[role="radiogroup"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(segmented.value).toBe('list')
  })
})

describe('kit additions', () => {
  test('st-segmented multiple presses any number of options and submits each', async () => {
    const form = document.createElement('form')
    form.innerHTML = `<st-segmented multiple name="kind" label="Kinds" values='["b"]' options='[{"value":"a","label":"A"},{"value":"b","label":"B"},{"value":"c","label":"C"}]'></st-segmented>`
    document.body.append(form)
    const segmented = form.firstElementChild as StSegmented
    await segmented.updateComplete
    const group = shadow(segmented).querySelector('[role="group"]')
    expect(group?.getAttribute('aria-label')).toBe('Kinds')
    const options = shadow(segmented).querySelectorAll<HTMLButtonElement>('[aria-pressed]')
    expect([...options].map(option => option.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false'
    ])
    let changes = 0
    segmented.addEventListener('change', () => {
      changes += 1
    })
    options[2]?.click()
    options[0]?.click()
    expect(segmented.values).toEqual(['a', 'b', 'c'])
    options[1]?.click()
    expect(segmented.values).toEqual(['a', 'c'])
    expect(changes).toBe(3)
    await segmented.updateComplete
    expect(shadow(segmented).querySelectorAll('[part~="pressed"]').length).toBe(2)
  })

  test('st-segmented with no options is the named group around the site’s own buttons', async () => {
    const segmented = await mount<StSegmented>(
      '<st-segmented label="View"><button aria-pressed="true">List</button><button aria-pressed="false">Cards</button></st-segmented>'
    )
    expect(segmented.getAttribute('role')).toBe('group')
    expect(segmented.getAttribute('aria-label')).toBe('View')
    expect(shadow(segmented).querySelector('[role]')).toBeNull()
    expect(shadow(segmented).querySelector('slot')).not.toBeNull()
    expect(segmented.querySelectorAll('button').length).toBe(2)
  })

  test('written st-tabs and their panels name each other by id', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs><st-tab-list label="View"><st-tab>One</st-tab><st-tab id="second">Two <b>3</b></st-tab></st-tab-list><st-tab-panel label="One" selected>1</st-tab-panel><st-tab-panel id="p2" label="Two">2</st-tab-panel></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const written = [...tabs.querySelectorAll<LitElement>('st-tab')]
    const panels = [...tabs.querySelectorAll('st-tab-panel')]
    await Promise.all(written.map(tab => tab.updateComplete))
    expect(written.map(tab => tab.getAttribute('role'))).toEqual(['tab', 'tab'])
    expect(written[1]?.getAttribute('aria-controls')).toBe('p2')
    expect(panels[1]?.getAttribute('aria-labelledby')).toBe('second')
    expect(panels[1]?.hasAttribute('aria-label')).toBe(false)
    expect(panels[0]?.getAttribute('aria-labelledby')).toBe(written[0]?.id)
    expect(written[0]?.getAttribute('aria-controls')).toBe(panels[0]?.id)
    expect(written.map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(shadow(tabs).querySelector('[role="tablist"]')).toBeNull()
    const list = tabs.querySelector('st-tab-list') as LitElement
    await list.updateComplete
    expect(shadow(list).querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('View')
    const changed = nextEvent<CustomEvent<{ index: number }>>(tabs, 'st-change')
    written[1]?.click()
    expect((await changed).detail.index).toBe(1)
    await tabs.updateComplete
    expect(panels[1]?.hasAttribute('selected')).toBe(true)
    await written[1]?.updateComplete
    expect(written[1]?.getAttribute('aria-selected')).toBe('true')
    expect(written[1]?.tabIndex).toBe(0)
    written[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true })
    )
    await tabs.updateComplete
    expect(tabs.selected).toBe(0)
  })

  test('a panel whose written tab goes names itself again', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs><st-tab-list><st-tab>One</st-tab><st-tab>Two</st-tab></st-tab-list><st-tab-panel label="One" selected>1</st-tab-panel><st-tab-panel label="Two">2</st-tab-panel></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const second = tabs.querySelectorAll('st-tab')[1]
    second?.remove()
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const panel = tabs.querySelectorAll('st-tab-panel')[1]
    expect(panel?.hasAttribute('aria-labelledby')).toBe(false)
    expect(panel?.getAttribute('aria-label')).toBe('Two')
    expect(second?.hasAttribute('aria-controls')).toBe(false)
  })

  test('written st-tabs with no panels stand alone and keep the page’s aria-controls', async () => {
    const tabs = await mount<StTabs>(
      '<st-tabs selected="1"><st-tab-list label="Play"><st-tab aria-controls="pane-a">A</st-tab><st-tab aria-controls="pane-b">B</st-tab><st-tab aria-controls="pane-c">C</st-tab></st-tab-list></st-tabs>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await tabs.updateComplete
    const written = [...tabs.querySelectorAll<LitElement>('st-tab')]
    await Promise.all(written.map(tab => tab.updateComplete))
    expect(written.map(tab => tab.getAttribute('aria-controls'))).toEqual([
      'pane-a',
      'pane-b',
      'pane-c'
    ])
    expect(written.map(tab => tab.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false'
    ])
    expect(written.map(tab => tab.tabIndex)).toEqual([-1, 0, -1])
    const changed = nextEvent<CustomEvent<{ index: number; label: string }>>(tabs, 'st-change')
    written[2]?.click()
    const detail = (await changed).detail
    expect(detail).toEqual({ index: 2, label: 'C' })
    written[2]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true })
    )
    await tabs.updateComplete
    expect(tabs.selected).toBe(0)
    await written[0]?.updateComplete
    expect(written[0]?.getAttribute('aria-selected')).toBe('true')
    expect(written[0]?.getAttribute('aria-controls')).toBe('pane-a')
    // A panel that comes and goes hands the page's aria-controls back.
    const panel = document.createElement('st-tab-panel')
    panel.id = 'kit-panel'
    tabs.append(panel)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(written[0]?.getAttribute('aria-controls')).toBe('kit-panel')
    panel.remove()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(written[0]?.getAttribute('aria-controls')).toBe('pane-a')
  })

  test('an inline st-note is a line with a tag, linked when given an href', async () => {
    const note = await mount<LitElement>(
      '<st-note inline tone="errata" heading="Errata applied" href="/changelog/#e1">Fixed.</st-note>'
    )
    const tag = shadow(note).querySelector('[part="tag"]')
    expect(tag?.localName).toBe('a')
    expect(tag?.getAttribute('href')).toBe('/changelog/#e1')
    expect(tag?.textContent).toBe('Errata applied')
    expect(shadow(note).querySelector('aside')).toBeNull()
  })

  test('st-theme-toggle cycles light, dark and system, and keeps the choice', async () => {
    localStorage.clear()
    document.head.innerHTML =
      '<meta name="color-scheme" content="light" /><meta name="theme-color" content="#000" />'
    const toggle = await mount<StThemeToggle>(
      '<st-theme-toggle storage-key="t" fallback="light" light-color="#111111" dark-color="#222222"></st-theme-toggle>'
    )
    await toggle.updateComplete
    const button = () => shadow(toggle).querySelector('button') as HTMLButtonElement
    expect(button().getAttribute('aria-label')).toBe('Theme: Light. Switch to Dark')
    expect(document.documentElement.dataset.theme).toBe('light')
    const changed = nextEvent<CustomEvent<{ choice: string; theme: string }>>(toggle, 'st-theme')
    button().click()
    expect((await changed).detail).toEqual({ choice: 'dark', theme: 'dark' })
    expect(localStorage.getItem('t')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe(
      'dark'
    )
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#222222'
    )
    button().click()
    expect(localStorage.getItem('t')).toBe('system')
    button().click()
    expect(localStorage.getItem('t')).toBe('light')
    await toggle.updateComplete
    expect(button().getAttribute('title')).toBe('Theme: Light')
    // Picked in another tab: this one's button and page follow.
    localStorage.setItem('t', 'dark')
    window.dispatchEvent(new StorageEvent('storage', { key: 't' }))
    await toggle.updateComplete
    expect(button().getAttribute('title')).toBe('Theme: Dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    document.head.innerHTML = ''
  })

  test('themeHeadScript sets the theme the toggle would', () => {
    localStorage.setItem('k', 'dark')
    delete document.documentElement.dataset.theme
    document.head.innerHTML = '<meta name="theme-color" content="#000" />'
    const script = themeHeadScript({
      storageKey: 'k',
      fallback: 'light',
      lightColor: '#111111',
      darkColor: '</script>'
    })
    expect(script).not.toContain('</script>')
    new Function(script)()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '</script>'
    )
    localStorage.removeItem('k')
    new Function(themeHeadScript({ storageKey: 'k', fallback: 'light' }))()
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    document.head.innerHTML = ''
  })

  test('st-discord-reply draws the command, the card and its markdown as one image', async () => {
    const reply = await mount<StDiscordReply>(
      '<st-discord-reply author="Bot" label="A roll"></st-discord-reply>'
    )
    reply.reply = {
      command: '/game roll',
      accent: 0xe8c26a,
      blocks: [
        { kind: 'text', content: '## Hit\n-# Rowan\n\n**17** and `9` [rules](https://x)' },
        { kind: 'separator' },
        { kind: 'section', content: ['a', 'b'], thumbnail: '/t.png' },
        {
          kind: 'buttons',
          buttons: [
            { label: 'Again', primary: true },
            { label: 'Open', link: true }
          ]
        },
        { kind: 'select', placeholder: 'Pick' }
      ]
    }
    await reply.updateComplete
    const root = shadow(reply)
    const figure = root.querySelector('figure')
    expect(figure?.getAttribute('role')).toBe('img')
    expect(figure?.getAttribute('aria-label')).toBe('A roll')
    expect(root.querySelector('[part="slash"]')?.textContent).toBe('/game roll')
    expect(root.querySelector('[part~="heading"]')?.textContent).toBe('Hit')
    expect(root.querySelector('[part~="small"]')?.textContent).toBe('Rowan')
    expect(root.querySelectorAll('[part~="line"]').length).toBe(6)
    expect(root.querySelector('strong')?.textContent).toBe('17')
    expect(root.querySelector('[part="code"]')?.textContent).toBe('9')
    expect(root.querySelector('[part="link"]')?.textContent).toBe('rules')
    expect(root.querySelectorAll('[part="section-text"] [part="text"]').length).toBe(2)
    expect(root.querySelector('[part~="primary"]')?.textContent).toBe('Again')
    expect(root.querySelector('[part="select"]')?.textContent).toBe('Pick')
    reply.reply = {
      command: '/x',
      accent: 0xe8c26a,
      blocks: [{ kind: 'text', content: 'Total: 2 * 3 * 4' }]
    }
    await reply.updateComplete
    expect(root.querySelector('em')).toBeNull()
    reply.reply = {
      command: '/x',
      accent: 0xe8c26a,
      blocks: [{ kind: 'text', content: '# Big\n~~1~~ **6 *and* 5**\n```\nA | B\n```' }]
    }
    await reply.updateComplete
    expect(root.querySelector('[part~="h1"]')?.textContent).toBe('Big')
    expect(root.querySelector('s')?.textContent).toBe('1')
    expect(root.querySelector('strong em')?.textContent).toBe('and')
    expect(root.querySelector('[part="pre"]')?.textContent).toBe('A | B')
    expect(
      (root.querySelector('[part="card"]') as HTMLElement).style.getPropertyValue('--_dc-accent')
    ).toBe('#e8c26a')
  })

  test('st-backup-tools wires the site’s own buttons in its slots', async () => {
    const tools = await mount<StBackupTools>(
      '<st-backup-tools count="1"><button slot="import" class="mine">Import</button><st-button native slot="export"><button class="mine">Export all</button></st-button></st-backup-tools>'
    )
    let picked = 0
    tools.pick = () => {
      picked += 1
    }
    tools.querySelector<HTMLButtonElement>('[slot="import"]')?.click()
    expect(picked).toBe(1)
    tools.querySelector('[slot="import"]')?.setAttribute('aria-disabled', 'true')
    tools.querySelector<HTMLButtonElement>('[slot="import"]')?.click()
    expect(picked).toBe(1)
    const exported = nextEvent(tools, 'st-export')
    tools.querySelector<HTMLButtonElement>('st-button button')?.click()
    await exported
    tools.count = Number.NaN
    await tools.updateComplete
    expect(shadow(tools).querySelector('slot[name="export"]')?.hasAttribute('hidden')).toBe(true)
  })

  test('st-backup-tools imports a file, says what happened, and exports', async () => {
    const tools = await mount<StBackupTools>(
      '<st-backup-tools noun="characters" count="0"></st-backup-tools>'
    )
    expect(shadow(tools).querySelector('slot[name="export"]')?.hasAttribute('hidden')).toBe(true)
    tools.count = 2
    await tools.updateComplete
    const exported = nextEvent(tools, 'st-export')
    shadow(tools).querySelector<HTMLButtonElement>('[part="export"]')?.click()
    await exported
    const input = shadow(tools).querySelector('input') as HTMLInputElement
    const choose = async (body: string): Promise<void> => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File([body], 'a.json', { type: 'application/json' })]
      })
      input.dispatchEvent(new Event('change'))
      await new Promise(resolve => setTimeout(resolve, 10))
      await tools.updateComplete
    }
    tools.importer = text => `Added ${JSON.parse(text).length}.`
    await choose('[1,2]')
    expect(shadow(tools).querySelector('[role="status"]')?.textContent).toBe('Added 2.')
    tools.importer = () => {
      throw Object.assign(new Error('Not a backup.'), { name: 'ImportError' })
    }
    await choose('{}')
    expect(shadow(tools).querySelector('[part~="bad"]')?.textContent).toBe('Not a backup.')
    const faults: unknown[] = []
    tools.addEventListener('st-import-error', event =>
      faults.push((event as CustomEvent).detail.error)
    )
    tools.importer = () => {
      throw new TypeError('boom')
    }
    await choose('{}')
    expect(shadow(tools).querySelector('[part~="bad"]')?.textContent).toBe(
      'This file could not be imported.'
    )
    expect(faults.length).toBe(1)
  })
})

describe('overlays', () => {
  test('st-dialog closes with a reason', async () => {
    const dialog = await mount<StDialog>('<st-dialog heading="Rename" open>Body</st-dialog>')
    expect(shadow(dialog).querySelector('h2')?.textContent).toBe('Rename')
    const closed = nextEvent<CustomEvent<{ reason: string }>>(dialog, 'st-close')
    shadow(dialog).querySelector<HTMLButtonElement>('.close')?.click()
    expect((await closed).detail.reason).toBe('button')
    expect(dialog.open).toBe(false)
  })

  test('st-dialog follows a close the browser makes on its own', async () => {
    const dialog = await mount<StDialog>('<st-dialog heading="Rename" open>Body</st-dialog>')
    const closed = nextEvent<CustomEvent<{ reason: string }>>(dialog, 'st-close')
    const native = shadow(dialog).querySelector('dialog') as HTMLDialogElement
    native.close()
    if (native.open === false) native.dispatchEvent(new Event('close'))
    expect((await closed).detail.reason).toBe('escape')
    expect(dialog.open).toBe(false)
  })

  test("st-dialog native drives the site's dialog; the site owns open", async () => {
    document.body.innerHTML = '<button id="opener">Open</button>'
    const opener = document.getElementById('opener') as HTMLButtonElement
    opener.focus()
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><h2>Rename</h2><button id="first">×</button><input /></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    expect(host.shadowRoot?.querySelector('header')).toBeNull()
    expect(dialog.open).toBe(true)
    expect(document.activeElement?.id).toBe('first')

    // Escape asks; it stays open until the site says otherwise.
    const asked = nextEvent<CustomEvent<{ reason: string }>>(host, 'st-close')
    const escPress = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    })
    dialog.querySelector('input')?.dispatchEvent(escPress)
    expect((await asked).detail.reason).toBe('escape')
    expect(escPress.defaultPrevented).toBe(true)
    expect(dialog.open).toBe(true)

    host.open = false
    await host.updateComplete
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(opener)
  })

  test('st-dialog native leaves an Escape the page already took', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><input /></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const input = host.querySelector('input') as HTMLInputElement
    input.addEventListener('keydown', event => event.preventDefault())
    let asked = 0
    host.addEventListener('st-close', () => asked++)
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(asked).toBe(0)
  })

  test('st-dialog native: a backdrop press closes it, but not an alert', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog role="alertdialog"><p>Sure?</p></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    const reasons: string[] = []
    host.addEventListener('st-close', event => reasons.push((event as CustomEvent).detail.reason))
    const press = (): void => {
      dialog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: -10, clientY: -10 }))
    }
    press()
    expect(reasons).toEqual(['backdrop'])
    host.alert = true
    await host.updateComplete
    press()
    expect(reasons).toEqual(['backdrop'])
  })

  test('st-dialog native moves the toaster in front with it and back', async () => {
    document.body.innerHTML = '<st-toaster></st-toaster><main></main>'
    const main = document.querySelector('main') as HTMLElement
    const toaster = document.querySelector('st-toaster') as HTMLElement
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><p>One</p></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    expect(toaster.parentElement).toBe(host.querySelector('dialog'))

    const inner = document.createElement('st-dialog') as StDialog
    inner.native = true
    inner.innerHTML = '<dialog><p>Two</p></dialog>'
    document.body.append(inner)
    inner.open = true
    await inner.updateComplete
    expect(toaster.parentElement).toBe(inner.querySelector('dialog'))

    inner.remove()
    expect(toaster.parentElement).toBe(host.querySelector('dialog'))
    host.open = false
    await host.updateComplete
    expect(toaster.parentElement).toBe(document.body)
    expect(toaster.nextElementSibling).toBe(main)
    expect(document.documentElement.style.overflowY + document.body.style.overflowY).toBe('')
  })

  test('a toaster made while a modal is open is made in it', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><p>One</p></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    toast('Saved')
    const toaster = document.querySelector('st-toaster') as HTMLElement
    expect(toaster.parentElement).toBe(host.querySelector('dialog'))
    host.remove()
    expect(toaster.parentElement).toBe(document.body)
  })

  test('st-dialog native: Escape in a dialog inside another closes only the inner one', async () => {
    const outer = document.createElement('st-dialog') as StDialog
    outer.native = true
    outer.innerHTML = '<dialog><st-dialog native><dialog><input /></dialog></st-dialog></dialog>'
    document.body.append(outer)
    outer.open = true
    await outer.updateComplete
    const inner = outer.querySelector('st-dialog') as StDialog
    inner.open = true
    await inner.updateComplete
    const reasons: string[] = []
    outer.addEventListener('st-close', event => {
      if (event.target === outer) reasons.push('outer')
    })
    inner.addEventListener('st-close', () => reasons.push('inner'))
    inner
      .querySelector('input')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    expect(reasons).toEqual(['inner'])
  })

  test('st-dialog native contained: Tab comes round and a press outside closes it', async () => {
    document.body.innerHTML = '<button id="away">Away</button>'
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.contained = true
    host.innerHTML = '<dialog><button id="a">A</button><button id="b">B</button></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    expect(document.documentElement.style.overflowY).toBe('')
    expect(document.activeElement?.id).toBe('a')
    const b = document.getElementById('b') as HTMLButtonElement
    b.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    b.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('a')
    const reasons: string[] = []
    host.addEventListener('st-close', event => reasons.push((event as CustomEvent).detail.reason))
    document
      .getElementById('away')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(reasons).toEqual(['backdrop'])
  })

  test('st-dialog native takes a dialog that arrives open, and lets go when it goes', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog open><st-button>Yes</st-button></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    expect(dialog.open).toBe(true)
    // The kit button's own <button> is where focus starts.
    const button = host.querySelector('st-button') as LitElement
    await button.updateComplete
    expect(document.documentElement.style.overflowY).toBe('hidden')
    dialog.remove()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.documentElement.style.overflowY).toBe('')
  })

  test('st-dialog native locks the scroller, and makes no new scroll box', async () => {
    const html = document.documentElement
    const { body } = document
    const locks = async (): Promise<[string, string]> => {
      const host = document.createElement('st-dialog') as StDialog
      host.native = true
      host.innerHTML = '<dialog><p>One</p></dialog>'
      body.append(host)
      try {
        host.open = true
        await host.updateComplete
        return [html.style.overflowY, body.style.overflowY]
      } finally {
        host.remove()
      }
    }
    try {
      // Both visible: <html> only, so <body> never becomes a box and sticky bars stay stuck.
      expect(await locks()).toEqual(['hidden', ''])
      expect(html.style.overflowY + body.style.overflowY).toBe('')
      // <html> visible, <body> clipping: <body>'s overflow was the viewport's;
      // <html> takes the lock and <body> goes visible, so it makes no box.
      body.style.overflowX = 'hidden'
      expect(await locks()).toEqual(['hidden', 'visible'])
      expect([body.style.overflowX, body.style.overflowY]).toEqual(['hidden', ''])
      body.style.overflowX = ''
      // <html> clipping, <body> scrolling itself: both.
      html.style.overflowY = 'hidden'
      body.style.overflowY = 'auto'
      expect(await locks()).toEqual(['hidden', 'hidden'])
      expect(body.style.overflowY).toBe('auto')
      // <html> clipping, <body> clipping without scrolling (`clip` makes no box): <html> only.
      body.style.overflowY = 'clip'
      expect(await locks()).toEqual(['hidden', 'clip'])
    } finally {
      html.style.overflowY = ''
      body.style.overflowX = ''
      body.style.overflowY = ''
    }
  })

  test("st-dialog native keeps a removed scrollbar's room, whichever element holds it", async () => {
    const html = document.documentElement
    const { body } = document
    const supports = CSS.supports
    CSS.supports = () => true
    const stub = (element: HTMLElement, key: string, value: number): void => {
      Object.defineProperty(element, key, { configurable: true, value })
    }
    // While open, the gutters on <html> and <body>; after, both are put back.
    const gutters = async (): Promise<[string, string]> => {
      const host = document.createElement('st-dialog') as StDialog
      host.native = true
      host.innerHTML = '<dialog><p>One</p></dialog>'
      body.append(host)
      try {
        host.open = true
        await host.updateComplete
        return [html.style.scrollbarGutter, body.style.scrollbarGutter]
      } finally {
        host.remove()
      }
    }
    try {
      // None to keep: no gutter.
      stub(html, 'clientWidth', window.innerWidth)
      expect(await gutters()).toEqual(['', ''])
      // The viewport's scrollbar, whether <html> or <body> is locked.
      stub(html, 'clientWidth', window.innerWidth - 15)
      html.style.overflowX = 'hidden'
      expect(await gutters()).toEqual(['stable', ''])
      html.style.overflowX = ''
      body.style.overflowX = 'hidden'
      expect(await gutters()).toEqual(['stable', ''])
      body.style.overflowX = ''
      // <body>'s own, where it scrolls itself (the viewport has none).
      stub(html, 'clientWidth', window.innerWidth)
      html.style.overflowY = 'hidden'
      body.style.overflowY = 'auto'
      stub(body, 'offsetWidth', 400)
      stub(body, 'clientWidth', 385)
      expect(await gutters()).toEqual(['', 'stable'])
      expect(html.style.scrollbarGutter + body.style.scrollbarGutter).toBe('')
    } finally {
      CSS.supports = supports
      for (const key of ['clientWidth', 'offsetWidth']) {
        Reflect.deleteProperty(html, key)
        Reflect.deleteProperty(body, key)
      }
      for (const element of [html, body]) {
        element.style.overflowX = ''
        element.style.overflowY = ''
      }
    }
  })

  test('st-dialog native locks a contained <body> as its own scroll box', async () => {
    const { body } = document
    body.style.overflowX = 'hidden'
    try {
      for (const [property, value] of [
        ['contain', 'style'],
        ['container-type', 'inline-size'],
        ['content-visibility', 'auto']
      ] as const) {
        body.style.setProperty(property, value)
        const host = document.createElement('st-dialog') as StDialog
        host.native = true
        host.innerHTML = '<dialog><p>One</p></dialog>'
        body.append(host)
        try {
          host.open = true
          await host.updateComplete
          expect([document.documentElement.style.overflowY, body.style.overflowY]).toEqual([
            'hidden',
            'hidden'
          ])
        } finally {
          host.remove()
          body.style.removeProperty(property)
        }
      }
    } finally {
      body.style.overflowX = ''
    }
  })

  test('st-dialog native leaves a toaster a framework placed in its own tree', async () => {
    document.body.innerHTML = '<div id="app"><st-toaster></st-toaster></div>'
    const toaster = document.querySelector('st-toaster') as HTMLElement
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><p>One</p></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    expect(toaster.parentElement?.id).toBe('app')
  })

  test("st-dialog native: Escape in a drawn dialog inside it is that one's", async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><st-dialog heading="Pick" open>Body</st-dialog></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const inner = host.querySelector('st-dialog') as StDialog
    await inner.updateComplete
    let outer = 0
    host.addEventListener('st-close', event => {
      if (event.target === host) outer++
    })
    const close = shadow(inner).querySelector('.close') as HTMLButtonElement
    close.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true
      })
    )
    expect(outer).toBe(0)
  })

  test("st-dialog native: a form that closes it is an answer; a press on its opener is the opener's", async () => {
    document.body.innerHTML = '<button id="toggle">Toggle</button>'
    const toggle = document.getElementById('toggle') as HTMLButtonElement
    toggle.focus()
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.contained = true
    host.innerHTML = '<dialog><form method="dialog"><button>OK</button></form></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const reasons: string[] = []
    host.addEventListener('st-close', event => {
      reasons.push((event as CustomEvent).detail.reason)
      if ((event as CustomEvent).detail.reason === 'action') host.open = false
    })
    toggle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    expect(reasons).toEqual([])
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    dialog
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    dialog.close()
    if (reasons.length === 0) dialog.dispatchEvent(new Event('close'))
    expect(reasons).toEqual(['action'])
    expect(host.open).toBe(false)
  })

  test('st-dialog native: a site that closes its own dialog hears one st-close', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><input /></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    let heard = 0
    host.addEventListener('st-close', () => {
      heard++
      host.open = false
      dialog.close()
      // A browser fires `close` as a task of its own, after the handler.
      setTimeout(() => dialog.dispatchEvent(new Event('close')), 0)
    })
    host
      .querySelector('input')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(heard).toBe(1)
    expect(host.open).toBe(false)
  })

  test('st-dialog native: closed by the browser, it stays closed until the site answers', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><input /></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    const reasons: string[] = []
    host.addEventListener('st-close', event => reasons.push((event as CustomEvent).detail.reason))
    dialog.close()
    dialog.dispatchEvent(new Event('close'))
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(reasons).toEqual(['escape'])
    expect(dialog.open).toBe(false)
    host.open = false
    await host.updateComplete
    host.open = true
    await host.updateComplete
    expect(dialog.open).toBe(true)
  })

  test('st-dialog native: a form sent after the site kept it open still reports its close', async () => {
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><form method="dialog"><input /><button>OK</button></form></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    const dialog = host.querySelector('dialog') as HTMLDialogElement
    const reasons: string[] = []
    host.addEventListener('st-close', event => reasons.push((event as CustomEvent).detail.reason))
    host
      .querySelector('input')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    await new Promise(resolve => setTimeout(resolve, 10))
    dialog
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    dialog.close()
    if (reasons.length === 1) dialog.dispatchEvent(new Event('close'))
    expect(reasons).toEqual(['escape', 'action'])
  })

  test('st-dialog native opens again when moved while open', async () => {
    document.body.innerHTML = '<section></section>'
    const host = document.createElement('st-dialog') as StDialog
    host.native = true
    host.innerHTML = '<dialog><p>One</p></dialog>'
    document.body.append(host)
    host.open = true
    await host.updateComplete
    document.querySelector('section')?.append(host)
    expect(host.querySelector('dialog')?.open).toBe(true)
  })

  test('confirmDialog resolves to the answer and cleans up', async () => {
    const answer = confirmDialog({ heading: 'Delete it?', confirmLabel: 'Delete', danger: true })
    const element = document.querySelector('st-confirm') as LitElement
    await element.updateComplete
    const dialog = shadow(element).querySelector('st-dialog') as LitElement
    await dialog.updateComplete
    const buttons = [...shadow(element).querySelectorAll('st-button')]
    expect(buttons.map(button => button.textContent?.trim())).toEqual(['Cancel', 'Delete'])
    const confirm = buttons[1] as LitElement
    await confirm.updateComplete
    shadow(confirm).querySelector('button')?.click()
    expect(await answer).toBe(true)
    expect(document.querySelector('st-confirm')).toBeNull()
  })

  test('st-popover toggles, marks its trigger and closes on Escape', async () => {
    const popover = await mount<StPopover>(
      '<st-popover label="Filters"><button slot="trigger">Filter</button><p>Panel</p></st-popover>'
    )
    const trigger = popover.querySelector('button') as HTMLButtonElement
    trigger.click()
    await popover.updateComplete
    expect(popover.open).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await popover.updateComplete
    expect(popover.open).toBe(false)
  })

  /** happy-dom has no popover API: give it one for a test, as a browser would. */
  const withPopovers = async (run: () => Promise<void>): Promise<void> => {
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>
    const had = 'showPopover' in proto
    if (!had) {
      proto.showPopover = () => undefined
      proto.hidePopover = () => undefined
    }
    try {
      await run()
    } finally {
      if (!had) {
        delete proto.showPopover
        delete proto.hidePopover
      }
    }
  }

  test("st-popover around a native st-button marks the site's own button", async () => {
    const popover = await mount<StPopover>(
      '<st-popover><st-button native slot="trigger"><button>More</button></st-button><p>Panel</p></st-popover>'
    )
    const button = popover.querySelector('button') as HTMLButtonElement
    button.click()
    await popover.updateComplete
    expect(popover.open).toBe(true)
    expect(button.getAttribute('aria-expanded')).toBe('true')
  })

  test("st-popover finds a native st-button's own button inside a slot holder", async () => {
    const popover = await mount<StPopover>(
      '<st-popover><span slot="trigger" style="display: contents"><st-button native><button>More</button></st-button></span><p>Panel</p></st-popover>'
    )
    const button = popover.querySelector('button') as HTMLButtonElement
    button.click()
    await popover.updateComplete
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(popover.querySelector('st-button')?.hasAttribute('aria-expanded')).toBe(false)
  })

  test('st-popover opens its panel in the top layer, on its side and alignment', () =>
    withPopovers(async () => {
      const popover = await mount<StPopover>(
        '<st-popover side="top" align="center" offset="6"><button slot="trigger">Max Grit</button><p>Ledger</p></st-popover>'
      )
      const panel = shadow(popover).querySelector<HTMLElement>('[part="panel"]')
      if (panel === null) throw new Error('no panel')
      expect(panel.getAttribute('popover')).toBe('manual')
      let shown = false
      panel.showPopover = () => {
        shown = true
      }
      panel.hidePopover = () => {
        shown = false
      }
      Reflect.set(panel, 'matches', (selector: string) =>
        selector === ':popover-open' ? shown : false
      )
      const trigger = popover.querySelector('button') as HTMLButtonElement
      trigger.getBoundingClientRect = () => new DOMRect(100, 300, 40, 20)
      panel.getBoundingClientRect = () => new DOMRect(0, 0, 120, 50)
      trigger.click()
      await popover.updateComplete
      expect(shown).toBe(true)
      expect(panel.dataset.side).toBe('top')
      // Above the trigger by the offset, centred on it.
      expect(panel.style.top).toBe(`${300 - 6 - 50}px`)
      expect(panel.style.left).toBe(`${100 + (40 - 120) / 2}px`)
      trigger.click()
      await popover.updateComplete
      expect(shown).toBe(false)
    }))

  test('st-popover with hover opens under the pointer and a click keeps it open', async () => {
    const popover = await mount<StPopover>(
      '<st-popover hover><button slot="trigger">Supplies</button><p>Meaning</p></st-popover>'
    )
    const trigger = popover.querySelector('button') as HTMLButtonElement
    const over = () => trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    const out = () =>
      trigger.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })
      )
    // A pointer's click (a key's has no detail, and toggles as ever).
    const press = () => trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    const settle = async (ms = 0) => {
      await new Promise(resolve => setTimeout(resolve, ms))
      await popover.updateComplete
    }
    over()
    await settle()
    expect(popover.open).toBe(true)
    // It waits a moment after the pointer leaves, so the pointer can cross the gap to the panel.
    out()
    await settle()
    expect(popover.open).toBe(true)
    await settle(200)
    expect(popover.open).toBe(false)
    over()
    press()
    out()
    await settle(200)
    expect(popover.open).toBe(true)
    // A click closes it; hovering inside again does not reopen it until the pointer has left.
    over()
    press()
    over()
    await settle()
    expect(popover.open).toBe(false)
  })

  test('st-popover without the popover API shows its panel in place', async () => {
    const popover = await mount<StPopover>(
      '<st-popover open><button slot="trigger">More</button><p>Panel</p></st-popover>'
    )
    expect(popover.live).toBe(false)
    expect(shadow(popover).querySelector('[part="panel"]')?.hasAttribute('popover')).toBe(false)
  })

  test('st-popover puts its panel in the top layer only once script runs', () =>
    withPopovers(async () => {
      const popover = await mount<StPopover>(
        '<st-popover open><button slot="trigger">More</button><p>Panel</p></st-popover>'
      )
      await popover.updateComplete
      expect(popover.live).toBe(true)
      const panel = shadow(popover).querySelector('[part="panel"]')
      expect(panel?.getAttribute('popover')).toBe('manual')
    }))

  test('st-toaster replaces a notice by id, carries a line, an action and icons', async () => {
    const toaster = await mount<StToaster>('<st-toaster position="bottom-right"></st-toaster>')
    toaster.icons = { success: '<svg data-icon="ok"></svg>', close: '<svg data-icon="x"></svg>' }
    const closed: string[] = []
    toaster.post('Saved', { id: 'save', tone: 'success', duration: 0 })
    toaster.post('Deleted Wren', {
      id: 'save',
      tone: 'success',
      description: 'From your table.',
      duration: 0,
      action: { label: 'Undo', onClick: () => closed.push('undo') },
      onDismiss: toast => closed.push(`gone ${toast.id}`)
    })
    await toaster.updateComplete
    expect(toaster.list().map(item => item.message)).toEqual(['Deleted Wren'])
    const root = shadow(toaster)
    expect(root.querySelector('[part="description"]')?.textContent).toBe('From your table.')
    expect(root.querySelector('[part="icon"] [data-icon="ok"]')).not.toBeNull()
    expect(root.querySelector('[part="close"] [data-icon="x"]')).not.toBeNull()
    ;(root.querySelector('[part="action"]') as HTMLButtonElement).click()
    await toaster.updateComplete
    expect(closed).toEqual(['undo', 'gone save'])
    expect(toaster.list()).toEqual([])
    toaster.post('Plain', { icon: false, closable: false, duration: 0 })
    await toaster.updateComplete
    expect(root.querySelector('[part="icon"]')).toBeNull()
    expect(root.querySelector('[part="close"]')).toBeNull()
    toaster.dismiss()
    await toaster.updateComplete
    expect(toaster.list()).toEqual([])
  })

  test('st-toaster native draws its notices in the page', async () => {
    const toaster = await mount<StToaster>('<st-toaster native></st-toaster>')
    toaster.post('Copied', { duration: 0, description: 'The link is yours.' })
    await toaster.updateComplete
    expect(toaster.shadowRoot).toBeNull()
    expect(toaster.querySelector('[part="title"]')?.textContent).toBe('Copied')
    expect(toaster.querySelector('[part="description"]')?.textContent).toBe('The link is yours.')
  })

  test('st-toaster waits while the pointer is on it, then times out', async () => {
    const toaster = await mount<StToaster>('<st-toaster></st-toaster>')
    const why: string[] = []
    toaster.post('Copied', { duration: 40, onAutoClose: () => why.push('timeout') })
    toaster.dispatchEvent(new Event('pointerenter'))
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(toaster.list()).toHaveLength(1)
    toaster.dispatchEvent(new Event('pointerleave'))
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(toaster.list()).toEqual([])
    expect(why).toEqual(['timeout'])
  })

  test('st-toaster waits while the page is hidden, then times out', async () => {
    const own = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    let state: DocumentVisibilityState = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    const shown = (next: DocumentVisibilityState) => {
      state = next
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const gone = async (toaster: StToaster) => {
      for (let tries = 0; tries < 60 && toaster.list().length > 0; tries++) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      return toaster.list()
    }
    try {
      const toaster = await mount<StToaster>('<st-toaster></st-toaster>')
      toaster.post('Deleted', { duration: 40 })
      shown('hidden')
      await new Promise(resolve => setTimeout(resolve, 80))
      expect(toaster.list()).toHaveLength(1)
      // Posted while hidden, a notice waits too.
      toaster.post('Saved', { id: 'saved', duration: 40 })
      await new Promise(resolve => setTimeout(resolve, 80))
      expect(toaster.list()).toHaveLength(2)
      shown('visible')
      // Shown again, they stay long enough to be read, then go.
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(toaster.list()).toHaveLength(2)
      expect(await gone(toaster)).toEqual([])
      toaster.remove()
      // A toaster that arrives on a hidden page holds from the start.
      shown('hidden')
      const late = await mount<StToaster>('<st-toaster></st-toaster>')
      late.post('Saved', { duration: 40 })
      await new Promise(resolve => setTimeout(resolve, 80))
      expect(late.list()).toHaveLength(1)
      shown('visible')
      expect(await gone(late)).toEqual([])
    } finally {
      // Back to what the document had: its own property, or the prototype's getter.
      if (own === undefined) delete (document as { visibilityState?: unknown }).visibilityState
      else Object.defineProperty(document, 'visibilityState', own)
    }
  }, 10_000)

  test('st-toaster lets go when the notice holding the focus is taken away', async () => {
    const toaster = await mount<StToaster>('<st-toaster native></st-toaster>')
    toaster.post('Deleted', {
      id: 'deleted',
      duration: 0,
      action: { label: 'Undo', onClick: () => {} }
    })
    await toaster.updateComplete
    const undo = toaster.querySelector<HTMLButtonElement>('[part="action"]')
    undo?.focus()
    undo?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    toaster.post('Saved', { id: 'saved', duration: 40 })
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(toaster.list()).toHaveLength(2)
    // Its button leaves with it, and no focusout comes (as in Firefox).
    toaster.dismiss('deleted')
    await toaster.updateComplete
    expect(document.activeElement).not.toBe(undo)
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(toaster.list()).toEqual([])
  })

  test('toast() adds a toaster and posts to it', async () => {
    const dismiss = toast('Copied', { tone: 'success', duration: 0 })
    const toaster = document.querySelector('st-toaster') as LitElement
    // A new toaster goes in empty and gets the message a moment later, so it is read out.
    await toaster.updateComplete
    expect(text(toaster)).not.toContain('Copied')
    await new Promise(resolve => setTimeout(resolve, 150))
    await toaster.updateComplete
    expect(text(toaster)).toContain('Copied')
    expect(
      shadow(toaster).querySelector('section[aria-live="polite"]')?.getAttribute('aria-label')
    ).toBe('Notifications')
    dismiss()
    await toaster.updateComplete
    expect(text(toaster)).not.toContain('Copied')
  })

  test('toasts posted before a new toaster settles show in call order', async () => {
    toast('First', { duration: 0 })
    toast('Second', { duration: 0 })
    const toaster = document.querySelector('st-toaster') as LitElement
    await new Promise(resolve => setTimeout(resolve, 150))
    await toaster.updateComplete
    expect(text(toaster).indexOf('First')).toBeLessThan(text(toaster).indexOf('Second'))
    expect(text(toaster).indexOf('First')).toBeGreaterThanOrEqual(0)
  })
})

describe('states and reference', () => {
  test('st-state has plain defaults per kind, and takes the site’s words', async () => {
    const missing = await mount('<st-state kind="not-found"></st-state>')
    expect(text(missing)).toContain('Page not found')
    const loading = await mount('<st-state kind="loading" heading="Fetching sheets"></st-state>')
    expect(text(loading)).toContain('Fetching sheets')
    expect(shadow(loading).querySelector('[role="status"]')).not.toBeNull()
  })

  test('st-state with an empty heading and message is just its slots', async () => {
    const bare = await mount(
      '<st-state kind="offline" heading="" message=""><p>Lost.</p><a slot="actions" href="/">Home</a></st-state>'
    )
    expect(shadow(bare).querySelector('h2')).toBeNull()
    expect(shadow(bare).querySelector('.status')).toBeNull()
    expect(shadow(bare).querySelector('[part="actions"] slot[name="actions"]')).not.toBeNull()
    const none = await mount('<st-state heading="" message=""><p>Lost.</p></st-state>')
    expect(shadow(none).querySelector('[part="actions"]')?.hasAttribute('hidden')).toBe(true)
    const titled = await mount('<st-state kind="offline" heading=""></st-state>')
    expect(shadow(titled).querySelector('h2')).toBeNull()
    expect(text(titled)).toContain('Pages you have opened before still work')
  })

  test('st-state loading with no words still says it is loading', async () => {
    const loading = await mount('<st-state kind="loading" heading="" message=""></st-state>')
    expect(shadow(loading).querySelector('[role="status"]')?.textContent).toContain('Loading')
  })

  test('st-citation prints the core citation format', async () => {
    const citation = await mount('<st-citation book="SRD 2.0" page="12"></st-citation>')
    expect(shadow(citation).querySelector('[aria-hidden="true"]')?.textContent).toBe('SRD 2.0 p.12')
    expect(text(citation)).toContain('Source: SRD 2.0, page 12')
  })

  test('st-citation with no page names the book alone, never a made-up page', async () => {
    const citation = await mount('<st-citation book="Core"></st-citation>')
    expect(shadow(citation).querySelector('[aria-hidden="true"]')?.textContent).toBe('Core')
  })

  test('st-citation with printings sets them on one line, a bold separator between two', async () => {
    const line = await mount<StCitation>(
      '<st-citation printings="3"><a slot="printing-1" href="/core/">Core p.12</a><span slot="printing-2">Errata p.3</span><span slot="printing-3">Zine p.1</span></st-citation>'
    )
    const root = shadow(line)
    expect([...root.querySelectorAll('slot')].map(slot => slot.name)).toEqual([
      'printing-1',
      'printing-2',
      'printing-3'
    ])
    expect([...root.querySelectorAll('[part="separator"]')].map(s => s.textContent)).toEqual([
      '//',
      '//'
    ])
    // No chip: the words are the page's own children.
    expect(root.querySelector('.chip')).toBeNull()
    expect(root.textContent?.replace(/\s+/g, ' ').trim()).toBe('// //')
    line.separator = '·'
    await line.updateComplete
    expect(root.querySelector('[part="separator"]')?.textContent).toBe('·')
  })

  test('st-citation with one printing draws no separator', async () => {
    const line = await mount(
      '<st-citation printings="1"><span slot="printing-1">Core p.12</span></st-citation>'
    )
    expect(shadow(line).querySelector('[part="separator"]')).toBeNull()
    expect(shadow(line).querySelectorAll('slot')).toHaveLength(1)
  })

  test('st-stat-block draws a definition list', async () => {
    const block = await mount(
      `<st-stat-block stats='[{"label":"HP","value":6},{"label":"Range","value":"Close"}]'></st-stat-block>`
    )
    expect([...shadow(block).querySelectorAll('dt')].map(dt => dt.textContent)).toEqual([
      'HP',
      'Range'
    ])
    expect([...shadow(block).querySelectorAll('dd')].map(dd => dd.textContent)).toEqual([
      '6',
      'Close'
    ])
    // A site restyles each label and value through its parts.
    expect(shadow(block).querySelectorAll('[part="stat-label"]')).toHaveLength(2)
    expect(shadow(block).querySelectorAll('[part="stat-value"]')).toHaveLength(2)
  })

  test('st-entity-card is a link with no content, and expands with content', async () => {
    const link = await mount<StEntityCard>(
      '<st-entity-card name="Tinker" href="/callings/tinker/"></st-entity-card>'
    )
    expect(shadow(link).querySelector('a.head')?.getAttribute('href')).toBe('/callings/tinker/')

    const card = await mount<StEntityCard>(
      '<st-entity-card name="Tinker" kicker="Calling" href="/callings/tinker/"><p>Details</p></st-entity-card>'
    )
    await new Promise(resolve => setTimeout(resolve, 0))
    await card.updateComplete
    expect(card.expandable).toBe(true)
    const head = shadow(card).querySelector('button.head') as HTMLButtonElement
    expect(head.getAttribute('aria-expanded')).toBe('false')
    const toggled = nextEvent<CustomEvent<{ open: boolean }>>(card, 'st-toggle')
    head.click()
    expect((await toggled).detail.open).toBe(true)
    await card.updateComplete
    expect(shadow(card).querySelector('#body')?.hasAttribute('hidden')).toBe(false)
    expect(shadow(card).querySelector('.open-link')?.getAttribute('href')).toBe('/callings/tinker/')
  })

  test('st-entity-card with no content and no page is not a button', async () => {
    const card = await mount('<st-entity-card name="Tinker"></st-entity-card>')
    expect(shadow(card).querySelector('button')).toBeNull()
    expect(shadow(card).querySelector('a')).toBeNull()
  })

  test('a nested card opening does not reach its parent card’s st-toggle', async () => {
    const parent = await mount<StEntityCard>(
      '<st-entity-card name="Tinker" open><st-entity-card name="Gearwork"><p>More</p></st-entity-card></st-entity-card>'
    )
    const child = parent.querySelector('st-entity-card') as StEntityCard
    await child.updateComplete
    let heard = 0
    parent.addEventListener('st-toggle', () => {
      heard++
    })
    child.toggle(true)
    expect(child.open).toBe(true)
    expect(heard).toBe(0)
  })

  test('st-note defaults its heading by tone', async () => {
    const note = await mount('<st-note tone="errata">Changed in 2.1.</st-note>')
    expect(shadow(note).querySelector('strong')?.textContent).toBe('Errata')
  })
})

describe('search', () => {
  const results = [
    { id: 'tinker', label: 'Tinker', kicker: 'Calling', href: '/callings/tinker/' },
    { id: 'tide', label: 'Tide-caller', kicker: 'Calling' },
    { id: 'hound', label: 'Moss Hound', kicker: 'Creature' }
  ]

  test('filterResults matches every word, any case', () => {
    expect(filterResults(results, 'i').map(result => result.id)).toEqual(['tinker', 'tide'])
    expect(filterResults(results, 'MOSS h').map(result => result.id)).toEqual(['hound'])
    expect(filterResults(results, '  ')).toEqual([])
  })

  test('st-search with autoactive highlights the first suggestion, so Enter picks it', async () => {
    const search = await mount<StSearch>('<st-search autoactive></st-search>')
    const input = shadow(search).querySelector('input') as HTMLInputElement
    input.value = 'wiz'
    input.dispatchEvent(new Event('input'))
    await search.updateComplete
    expect(search.active).toBe(-1)
    search.results = [
      { id: 'a', label: 'Wizard', kicker: 'Class', href: '/classes/wizard/' },
      { id: 'b', label: 'Wizened', href: '/w/' }
    ]
    await search.updateComplete
    expect(search.active).toBe(0)
    expect(shadow(search).querySelector('[part~="active"]')?.id).toBe('result-0')
    expect(shadow(search).querySelector('[part="kicker"]')?.textContent).toBe('Class')
    const picked = nextEvent<CustomEvent<{ result: { id: string } }>>(search, 'st-select')
    search.addEventListener('st-select', event => event.preventDefault())
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect((await picked).detail.result.id).toBe('a')
  })

  test('st-search with autoactive and filter highlights as it narrows, and says none', async () => {
    const search = await mount<StSearch>('<st-search autoactive filter></st-search>')
    search.results = [
      { id: 'a', label: 'Wizard', href: '/a/' },
      { id: 'b', label: 'Ranger', href: '/b/' }
    ]
    await search.updateComplete
    const input = shadow(search).querySelector('input') as HTMLInputElement
    input.value = 'rang'
    input.dispatchEvent(new Event('input'))
    await search.updateComplete
    expect(search.active).toBe(0)
    expect(search.shown.map(result => result.id)).toEqual(['b'])
    input.value = 'zzz'
    input.dispatchEvent(new Event('input'))
    await search.updateComplete
    expect(shadow(search).querySelector('[part="none"]')).not.toBeNull()
  })

  test('typing fires st-search; arrows and Enter pick; cancelling stays put', async () => {
    const search = await mount<StSearch>('<st-search filter></st-search>')
    search.results = results
    const input = shadow(search).querySelector('input') as HTMLInputElement
    const searched = nextEvent<CustomEvent<{ query: string }>>(search, 'st-search')
    input.value = 'tide'
    input.dispatchEvent(new Event('input'))
    expect((await searched).detail.query).toBe('tide')
    await search.updateComplete
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(shadow(search).querySelectorAll('[role="option"]').length).toBe(1)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    await search.updateComplete
    expect(input.getAttribute('aria-activedescendant')).toBe('result-0')
    search.addEventListener('st-select', event => event.preventDefault(), { once: true })
    const selected = nextEvent<CustomEvent<{ result: { id: string } }>>(search, 'st-select')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect((await selected).detail.result.id).toBe('tide')
  })

  test('ArrowUp with nothing highlighted goes to the last suggestion', async () => {
    const search = await mount<StSearch>('<st-search filter></st-search>')
    search.results = [
      { id: 'a', label: 'Tide a' },
      { id: 'b', label: 'Tide b' },
      { id: 'c', label: 'Tide c' }
    ]
    const input = shadow(search).querySelector('input') as HTMLInputElement
    input.value = 'tide'
    input.dispatchEvent(new Event('input'))
    await search.updateComplete
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(search.active).toBe(2)
  })

  test('Enter that picks nothing fires st-submit with the query', async () => {
    const search = await mount<StSearch>('<st-search></st-search>')
    const input = shadow(search).querySelector('input') as HTMLInputElement
    input.value = 'moss'
    input.dispatchEvent(new Event('input'))
    const submitted = nextEvent<CustomEvent<{ query: string }>>(search, 'st-submit')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect((await submitted).detail.query).toBe('moss')
  })

  test('Enter does not pick from results that belong to an earlier query', async () => {
    const search = await mount<StSearch>('<st-search></st-search>')
    search.results = [results[0] as (typeof results)[number]]
    await search.updateComplete
    const input = shadow(search).querySelector('input') as HTMLInputElement
    let picked = 0
    search.addEventListener('st-select', event => {
      event.preventDefault()
      picked++
    })
    input.value = 'tins'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(picked).toBe(0)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    await search.updateComplete
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
    search.results = [{ id: 'tinsmith', label: 'Tinsmith' }]
    await search.updateComplete
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(picked).toBe(1)
  })
})

describe('st-search own', () => {
  const markup = `<st-search own><input aria-label="Search">
    <div role="listbox"><a role="option" href="#a">Alpha</a><div><a role="option" href="#b">Beta</a></div></div>
  </st-search>`

  test('wires the site’s field to its list, and arrows mark the options', async () => {
    const search = await mount<StSearch>(markup)
    const input = search.querySelector('input') as HTMLInputElement
    const list = search.querySelector('[role="listbox"]') as HTMLElement
    const options = [...search.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(shadow(search).querySelector('input')).toBeNull()
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe(list.id)
    expect(options.map(option => option.getAttribute('aria-selected'))).toEqual(['false', 'false'])

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(options.map(option => option.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1]?.id ?? 'missing')
    // Past the last, back to the field; then round again.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(search.active).toBe(-1)
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(search.active).toBe(0)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(search.active).toBe(-1)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(search.active).toBe(1)
  })

  test('Enter fires st-option and clicks the option; with none, st-submit', async () => {
    const search = await mount<StSearch>(markup)
    const input = search.querySelector('input') as HTMLInputElement
    const options = [...search.querySelectorAll<HTMLElement>('[role="option"]')]
    let clicked = 0
    options[0]?.addEventListener('click', event => {
      event.preventDefault()
      clicked++
    })
    const submitted = nextEvent<CustomEvent<{ query: string }>>(search, 'st-submit')
    input.value = 'al'
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    search.addEventListener('st-submit', event => event.preventDefault(), { once: true })
    input.dispatchEvent(enter)
    expect((await submitted).detail.query).toBe('al')
    expect(enter.defaultPrevented).toBe(true)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    const chosen = nextEvent<CustomEvent<{ index: number; option: HTMLElement }>>(
      search,
      'st-option'
    )
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect((await chosen).detail.option).toBe(options[0] as HTMLElement)
    expect(clicked).toBe(1)
    search.addEventListener('st-option', event => event.preventDefault(), { once: true })
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(clicked).toBe(1)
  })

  test('autoactive keeps the first option highlighted as the reader types', async () => {
    const search = await mount<StSearch>(
      markup.replace('<st-search own>', '<st-search own autoactive>')
    )
    const input = search.querySelector('input') as HTMLInputElement
    expect(search.active).toBe(0)
    input.value = 'al'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(search.active).toBe(0)
  })

  test('rows the site hid are not options', async () => {
    const search = await mount<StSearch>(markup)
    const input = search.querySelector('input') as HTMLInputElement
    const [alpha, beta] = [...search.querySelectorAll<HTMLElement>('[role="option"]')]
    if (alpha) alpha.hidden = true
    await new Promise(resolve => setTimeout(resolve, 0))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(input.getAttribute('aria-activedescendant')).toBe(beta?.id ?? 'missing')
  })

  test('a hidden wrapper closes the list, and a hidden input is not the field', async () => {
    const search = await mount<StSearch>(
      `<st-search own><input type="hidden" name="scope"><input aria-label="Search"><div hidden><div role="listbox"><a role="option" href="#a">A</a></div></div></st-search>`
    )
    const [scope, field] = [...search.querySelectorAll('input')]
    expect(scope?.hasAttribute('role')).toBe(false)
    expect(field?.getAttribute('aria-expanded')).toBe('false')
  })

  test('typing and a new list reset the highlight; a hidden list closes the field', async () => {
    const search = await mount<StSearch>(markup)
    const input = search.querySelector('input') as HTMLInputElement
    const list = search.querySelector('[role="listbox"]') as HTMLElement
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(search.active).toBe(0)
    const searched = nextEvent<CustomEvent<{ query: string }>>(search, 'st-search')
    input.value = 'be'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect((await searched).detail.query).toBe('be')
    expect(search.active).toBe(-1)
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    list.innerHTML = '<a role="option" href="#c">Gamma</a>'
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(search.active).toBe(-1)
    expect(list.querySelector('[role="option"]')?.getAttribute('aria-selected')).toBe('false')

    list.hidden = true
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.hasAttribute('aria-controls')).toBe(false)
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    input.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
  })
})

describe('account, app and footer', () => {
  test('st-jrvs-works-stamp opens where its target says', async () => {
    const same = await mount('<st-jrvs-works-stamp></st-jrvs-works-stamp>')
    expect(shadow(same).querySelector('a')?.hasAttribute('target')).toBe(false)
    const away = await mount('<st-jrvs-works-stamp target="_blank"></st-jrvs-works-stamp>')
    const link = shadow(away).querySelector('a')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener')
    const footer = await mount('<st-footer stamp-target="_blank"></st-footer>')
    for (const tag of ['st-kithtown-stamp', 'st-jrvs-works-stamp']) {
      const stamp = shadow(footer).querySelector(tag) as LitElement
      await stamp.updateComplete
      expect(shadow(stamp).querySelector('a')?.getAttribute('target')).toBe('_blank')
    }
  })

  test('st-tip-jar links to the Ko-fi with a mug and its words, and hides with no address', async () => {
    const plain = await mount('<st-tip-jar></st-tip-jar>')
    expect(shadow(plain).querySelector('a')?.getAttribute('href')).toBe(
      'https://ko-fi.com/C3Z82382ZC'
    )
    const unset = await mount('<st-tip-jar href=""></st-tip-jar>')
    expect(unset.hasAttribute('unset')).toBe(true)
    expect(shadow(unset).querySelector('a')).toBeNull()
    const set = await mount(
      '<st-tip-jar href="https://ko-fi.com/example" target="_blank"></st-tip-jar>'
    )
    expect(set.hasAttribute('unset')).toBe(false)
    const link = shadow(set).querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://ko-fi.com/example')
    expect(link?.getAttribute('rel')).toBe('noopener')
    expect(link?.textContent?.trim()).toBe('Tip jar')
    expect(shadow(set).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const named = await mount(
      '<st-tip-jar href="https://ko-fi.com/example" label="Buy me a coffee"></st-tip-jar>'
    )
    expect(shadow(named).querySelector('a')?.textContent?.trim()).toBe('Buy me a coffee')
  })

  test('st-footer carries the Kith.town stamp, between the slotted stamps and JRVS.works', async () => {
    const footer = await mount('<st-footer><a href="/about/">About</a></st-footer>')
    const row = shadow(footer).querySelector('.stamps')
    expect([...(row?.children ?? [])].map(child => child.localName)).toEqual([
      'st-tip-jar',
      'slot',
      'st-kithtown-stamp',
      'st-jrvs-works-stamp'
    ])
    const stamp = shadow(footer).querySelector('st-kithtown-stamp') as LitElement
    await stamp.updateComplete
    const link = shadow(stamp).querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://kith.town')
    expect(link?.getAttribute('aria-label')).toBe('Kith.town')
    expect(shadow(stamp).querySelector('svg')?.getAttribute('fill-rule')).toBe('evenodd')
    // One path: the sign, with the round table as its dot.
    expect(shadow(stamp).querySelectorAll('path').length).toBe(1)
    expect(shadow(stamp).querySelector('svg')?.getAttribute('viewBox')).not.toBe('0 0 64 64')
  })

  test('st-kithtown-stamp mark-only shows the round table alone', async () => {
    const stamp = await mount('<st-kithtown-stamp mark-only></st-kithtown-stamp>')
    expect(shadow(stamp).querySelectorAll('path').length).toBe(1)
    expect(shadow(stamp).querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 64 64')
    expect(shadow(stamp).querySelector('a')?.getAttribute('aria-label')).toBe('Kith.town')
  })

  test('st-account-menu offers sign-in when signed out, and a menu when signed in', async () => {
    const out = await mount('<st-account-menu sign-in-href="/auth/discord"></st-account-menu>')
    expect(shadow(out).querySelector('a')?.getAttribute('href')).toBe('/auth/discord')
    expect(shadow(out).querySelectorAll('a')).toHaveLength(1)
    const both = await mount(
      '<st-account-menu sign-in-href="/sign-in/" sign-up-href="/sign-up/"></st-account-menu>'
    )
    expect(
      [...shadow(both).querySelectorAll('a')].map(a => [
        a.textContent?.trim(),
        a.getAttribute('href')
      ])
    ).toEqual([
      ['Sign in', '/sign-in/'],
      ['Create account', '/sign-up/']
    ])
    const down = await mount('<st-account-menu unavailable></st-account-menu>')
    expect(text(down)).toBe('Sign-in unavailable')
    const signedIn = await mount<LitElement & { open: boolean }>(
      '<st-account-menu name="Rook"><a href="/me/">My sheets</a></st-account-menu>'
    )
    const button = shadow(signedIn).querySelector('button.control') as HTMLButtonElement
    expect(button.textContent).toContain('Rook')
    button.click()
    await signedIn.updateComplete
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(shadow(signedIn).querySelector('form')?.getAttribute('action')).toBe('/auth/sign-out')
  })

  test('st-account-menu takes its sign-in words from a slot, and a cancelled st-sign-out keeps the form', async () => {
    const out = await mount(
      '<st-account-menu><span slot="sign-in">Sign in <b>with Discord</b></span></st-account-menu>'
    )
    expect(shadow(out).querySelector('a slot[name="sign-in"]')).not.toBeNull()
    const signedIn = await mount<LitElement & { open: boolean }>(
      '<st-account-menu name="Rook" avatar="/a.png" open></st-account-menu>'
    )
    expect(shadow(signedIn).querySelector('[part="avatar"]')).not.toBeNull()
    expect(shadow(signedIn).querySelector('[part="name"]')?.textContent).toBe('Rook')
    signedIn.addEventListener('st-sign-out', event => event.preventDefault())
    const form = shadow(signedIn).querySelector('form') as HTMLFormElement
    const submit = new Event('submit', { cancelable: true })
    form.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)
    await signedIn.updateComplete
    expect(signedIn.open).toBe(false)
  })

  describe('st-account-menu native', () => {
    type Menu = LitElement & { open: boolean }
    const MARKUP = `<st-account-menu native label="Account for Rook">
      <button slot="trigger" type="button">Rook</button>
      <div role="menuitem" tabindex="-1">Your games</div>
      <div role="menuitem" tabindex="-1">Training bay</div>
      <div role="separator"></div>
      <div role="menuitem" tabindex="-1" aria-disabled="true">Nothing yet</div>
      <div role="menuitem" tabindex="-1">Sign out</div>
    </st-account-menu>`
    const key = (target: Element, name: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        composed: true,
        cancelable: true
      })
      target.dispatchEvent(event)
      return event
    }
    const settle = async (menu: Menu): Promise<void> => {
      await menu.updateComplete
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    const parts = async () => {
      const menu = await mount<Menu>(MARKUP)
      const trigger = menu.querySelector('button') as HTMLButtonElement
      const rows = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      const panel = shadow(menu).querySelector('[part="panel"]') as HTMLElement
      return { menu, trigger, rows, panel }
    }
    const lit = (rows: HTMLElement[]): string[] =>
      rows.filter(row => row.hasAttribute('data-highlighted')).map(row => row.textContent ?? '')

    test('the trigger says it opens a menu, and the panel is a named menu of the rows', async () => {
      const { menu, trigger, panel } = await parts()
      expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      expect(panel.getAttribute('role')).toBe('menu')
      expect(panel.getAttribute('aria-label')).toBe('Account for Rook')
      expect(panel.hidden).toBe(true)
      trigger.click()
      await settle(menu)
      expect(menu.open).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      expect(panel.hidden).toBe(false)
    })

    test('keys open it on the first or last row, move, loop, type ahead and close', async () => {
      const { menu, trigger, rows } = await parts()
      key(trigger, 'ArrowDown')
      await settle(menu)
      expect(lit(rows)).toEqual(['Your games'])
      key(rows[0] as HTMLElement, 'ArrowUp')
      expect(lit(rows)).toEqual(['Sign out'])
      key(rows[3] as HTMLElement, 'ArrowDown')
      expect(lit(rows)).toEqual(['Your games'])
      key(rows[0] as HTMLElement, 'End')
      key(rows[3] as HTMLElement, 'Home')
      key(rows[0] as HTMLElement, 't')
      expect(lit(rows)).toEqual(['Training bay'])
      // A new word once the last one lapses.
      await new Promise(resolve => setTimeout(resolve, 550))
      key(rows[1] as HTMLElement, 'y')
      expect(lit(rows)).toEqual(['Your games'])
      const esc = key(rows[1] as HTMLElement, 'Escape')
      await settle(menu)
      expect(esc.defaultPrevented).toBe(true)
      expect(menu.open).toBe(false)
      expect(lit(rows)).toEqual([])
      key(trigger, 'ArrowUp')
      await settle(menu)
      expect(lit(rows)).toEqual(['Sign out'])
    })

    test('choosing a row runs its click and closes; a disabled row does nothing', async () => {
      const { menu, trigger, rows } = await parts()
      const chosen: string[] = []
      for (const row of rows)
        row.addEventListener('click', () => chosen.push(row.textContent ?? ''))
      const toggles: boolean[] = []
      menu.addEventListener('st-toggle', event =>
        toggles.push((event as CustomEvent<{ open: boolean }>).detail.open)
      )
      key(trigger, 'Enter')
      await settle(menu)
      key(rows[0] as HTMLElement, 'ArrowDown')
      key(rows[1] as HTMLElement, 'ArrowDown')
      key(rows[2] as HTMLElement, 'Enter')
      await settle(menu)
      expect(menu.open).toBe(true)
      ;(rows[2] as HTMLElement).click()
      await settle(menu)
      expect(menu.open).toBe(true)
      ;(rows[3] as HTMLElement).click()
      await settle(menu)
      expect(menu.open).toBe(false)
      expect(chosen).toEqual(['Sign out'])
      expect(toggles).toEqual([true, false])
    })

    test('a click outside closes it', async () => {
      const { menu, trigger } = await parts()
      trigger.click()
      await settle(menu)
      document.body.click()
      await settle(menu)
      expect(menu.open).toBe(false)
    })
  })

  test('st-footer always carries the JRVS.works stamp, linking to jrvs.works', async () => {
    const footer = await mount('<st-footer><a href="/about/">About</a></st-footer>')
    const stamp = shadow(footer).querySelector('st-jrvs-works-stamp') as LitElement
    expect(stamp).not.toBeNull()
    await stamp.updateComplete
    const link = shadow(stamp).querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://jrvs.works')
    expect(link?.getAttribute('aria-label')).toBe('JRVS.works')
    expect(shadow(stamp).querySelectorAll('path').length).toBeGreaterThan(0)
  })

  test('st-prose keeps its content in the page and adopts the prose sheet', async () => {
    document.body.innerHTML = '<st-prose><h2>Rules</h2><p>Text</p></st-prose>'
    const prose = document.querySelector('st-prose') as HTMLElement
    expect(prose.shadowRoot).toBeNull()
    expect(prose.querySelector('h2')?.textContent).toBe('Rules')
    expect(document.adoptedStyleSheets.length).toBeGreaterThan(0)
  })
})
