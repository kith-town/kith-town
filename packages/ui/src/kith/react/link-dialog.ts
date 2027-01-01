// <LinkDialog>: <st-link-dialog> for React. Props are the element's properties; see ../link-dialog.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { LinkChoice, LinkTable } from '../link-dialog'
import '../link-dialog'

export type { LinkChoice, LinkTable } from '../link-dialog'

export interface LinkDialogProps {
  readonly open?: boolean | undefined
  readonly site?: string | undefined
  readonly keeps?: string | undefined
  readonly returns?: string | undefined
  readonly signedOut?: boolean | undefined
  readonly linked?: boolean | undefined
  /** A campaign the site already keeps, to be put on Kith.town as it is. */
  readonly existing?: boolean | undefined
  readonly away?: boolean | undefined
  readonly tables?: readonly LinkTable[] | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
  readonly onStLink?: ((event: CustomEvent<LinkChoice>) => void) | undefined
  readonly onStRetry?: ((event: CustomEvent<null>) => void) | undefined
  readonly onStCancel?: ((event: CustomEvent<null>) => void) | undefined
}

export const LinkDialog: Wrapper<LinkDialogProps> = wrap<LinkDialogProps>('st-link-dialog', {
  onStLink: 'st-link',
  onStRetry: 'st-retry',
  onStCancel: 'st-cancel'
})
