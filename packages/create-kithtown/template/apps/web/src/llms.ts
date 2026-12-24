/** `/llms.txt` (llmstxt.org): what the site is, its licence, and where things are. */
import type { LlmsTxt } from 'kithtown/api'

const site = 'https://{{domain}}'

export const llms: LlmsTxt = {
  title: '{{name}}',
  summary: 'Rules, builders and campaigns for a tabletop game, built on the Kith Framework.',
  text: ['Say here whose game this is and the licence its rules text is used under.'],
  sections: [
    {
      heading: 'Pages',
      links: [
        { title: 'Reference', url: `${site}/rules/` },
        { title: 'Builder', url: `${site}/build/` },
        { title: 'Campaigns', url: `${site}/campaigns/` },
        { title: 'License', url: `${site}/license/` }
      ]
    }
  ]
}
