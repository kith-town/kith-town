/**
 * `/robots.txt`: search engines may read the site, crawlers that gather text to
 * train AI models may not, and the addresses a site closes are closed to all.
 */

/**
 * Crawlers that say they gather training data, by the name each reads in
 * robots.txt. Search engines, link previews and agents reading a page for a
 * person are not on it.
 */
const TRAINING_CRAWLERS = [
  'Amazonbot',
  'anthropic-ai',
  'Applebot-Extended',
  'Bytespider',
  'CCBot',
  'Claude-Web',
  'ClaudeBot',
  'cohere-ai',
  'Diffbot',
  'Google-CloudVertexBot',
  'Google-Extended',
  'GoogleOther',
  'GPTBot',
  'meta-externalagent',
  'MistralAI-Training',
  'omgili'
] as const

export interface RobotsTxt {
  /** The sitemap's whole address. */
  sitemap: string
  /** Paths closed to every crawler, each with all that starts with it: `/sign-in`. */
  closed?: readonly string[] | undefined
}

export function robotsTxt({ sitemap, closed = [] }: RobotsTxt): string {
  return [
    'User-agent: *',
    'Content-Signal: search=yes,ai-train=no',
    ...closed.map(path => `Disallow: ${path}`),
    'Allow: /',
    '',
    ...TRAINING_CRAWLERS.map(name => `User-agent: ${name}`),
    'Disallow: /',
    '',
    `Sitemap: ${sitemap}`,
    ''
  ].join('\n')
}
