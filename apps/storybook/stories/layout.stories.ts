import '@kithtown/ui/box'
import '@kithtown/ui/cluster'
import '@kithtown/ui/stack'
import '@kithtown/ui/tab-panel'
import '@kithtown/ui/tabs'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { html } from 'lit'

export default { title: 'Layout' } satisfies Meta

export const Box: StoryObj = {
  args: { label: 'Fields', tone: 'raised' },
  argTypes: { tone: { control: 'inline-radio', options: ['raised', 'sunken', 'ground', 'brand'] } },
  render: ({ label, tone }) =>
    html`<st-box label=${label} tone=${tone} pad="5">A box holds one group of things.</st-box>`
}

export const Tabs: StoryObj = {
  render: () => html`<st-tabs label="Lantern Keeper">
    <st-tab-panel label="Overview" selected>The Keeper holds the light so others can work in it.</st-tab-panel>
    <st-tab-panel label="Abilities">Push the Dark, Steady Flame, Last Wick.</st-tab-panel>
    <st-tab-panel label="Gear">A hooded lantern, a flask of oil, a long knife.</st-tab-panel>
  </st-tabs>`
}
