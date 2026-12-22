/**
 * Who is in a room now: the members whose open socket says they are here,
 * held on the socket (its hibernation attachment), never stored. A socket
 * that only watches (a landing page's card) does not count as here.
 */

/** What a socket carries across hibernation: whether its member is here. */
export interface SocketPresence {
  here: boolean
}

/** A socket's presence, from its attachment: none is not here. */
export function isHere(attachment: unknown): boolean {
  return (attachment as Partial<SocketPresence> | null)?.here === true
}

/** The member ids here, once each and sorted. */
export function presentMembers(
  sockets: readonly { member: string | undefined; here: boolean }[]
): string[] {
  const here = new Set<string>()
  for (const socket of sockets)
    if (socket.member !== undefined && socket.here) here.add(socket.member)
  return [...here].sort()
}
