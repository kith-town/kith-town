// <LinkDialog>: <st-link-dialog> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../../internal/vue'
import type { VueWrapper } from '../../internal/vue'
import type { LinkTable } from '../link-dialog'
import '../link-dialog'

export type LinkDialogProps = {
  readonly open?: boolean | undefined
  readonly site?: string | undefined
  readonly keeps?: string | undefined
  readonly returns?: string | undefined
  readonly signedOut?: boolean | undefined
  readonly linked?: boolean | undefined
  readonly away?: boolean | undefined
  readonly tables?: readonly LinkTable[] | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
}

export const LinkDialog: VueWrapper<LinkDialogProps> = wrapVue<LinkDialogProps>(
  'StLinkDialog',
  'st-link-dialog',
  ['open', 'site', 'keeps', 'returns', 'signedOut', 'linked', 'away', 'tables', 'busy', 'error']
)
