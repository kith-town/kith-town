// Reference entries for an invented game, Lanternfall: Kith.town ships no game text.
import '@kithtown/ui/citation'
import '@kithtown/ui/note'
import '@kithtown/ui/prose'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { html } from 'lit'

export default { title: 'Reference' } satisfies Meta

export const Citation: StoryObj = {
  args: { book: 'Lanternfall SRD', page: 48 },
  render: ({ book, page }) => html`<st-citation book=${book} page=${page}></st-citation>`
}

export const Note: StoryObj = {
  args: { tone: 'errata' },
  argTypes: { tone: { control: 'inline-radio', options: ['info', 'errata', 'warning'] } },
  render: ({ tone }) =>
    html`<st-note tone=${tone}>Oil now refills at a long rest, not a short one.</st-note>`
}

export const Prose: StoryObj = {
  render: () => html`<st-prose>
    <h2>The Long Dark</h2>
    <p>When the last lantern goes out, every creature drawn to light <strong>moves first</strong>.</p>
    <ul><li>Roll a d6 for each lit lantern.</li><li>On a 1, it gutters.</li></ul>
  </st-prose>`
}
