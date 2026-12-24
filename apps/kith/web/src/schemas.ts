import type { components } from '@kithtown/client'

/**
 * What Kith's API answers, from the contract its routes are written out to
 * (`bun run --filter kith contract`). A type the contract has is named from
 * here, never written out again; types only, so none of it is in the bundle.
 */
export type Schemas = components['schemas']
