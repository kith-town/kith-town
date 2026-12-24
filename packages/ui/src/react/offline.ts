// <Offline>: <st-offline> for React. Props are the element's properties; see ../offline.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../offline'

export interface OfflineProps {
  /** Whether the line shows. The browser says so and the element sets it. */
  readonly offline?: boolean | undefined
  /** The browser went offline or came back. */
  readonly onStConnection?: ((event: CustomEvent<{ readonly online: boolean }>) => void) | undefined
}

export const Offline: Wrapper<OfflineProps> = wrap<OfflineProps>('st-offline', {
  onStConnection: 'st-connection'
})
