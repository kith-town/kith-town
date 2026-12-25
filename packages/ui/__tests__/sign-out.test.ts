import { afterEach, describe, expect, test } from 'bun:test'
import '../src/account-menu'
import type { StAccountMenu } from '../src/account-menu'
import type { StConfirm } from '../src/confirm'
import { signOutHere, unsavedMessage } from '../src/sign-out'
import type { KeptHere } from '../src/sign-out'

afterEach(() => {
  document.body.replaceChildren()
})

/** A kept list, and what happened to it, in order. */
function shelf(unsaved: string[], send?: () => Promise<unknown>) {
  const log: string[] = []
  const kept: KeptHere = {
    unsaved: () => unsaved,
    ...(send === undefined ? {} : { send }),
    clear: () => {
      log.push('clear')
    }
  }
  const end = async (): Promise<void> => {
    log.push('end')
  }
  return { log, kept, end }
}

const dialog = async (): Promise<StConfirm> => {
  for (let tries = 0; tries < 50; tries++) {
    const found = document.querySelector<StConfirm>('st-confirm')
    if (found?.open) return found
    await Bun.sleep(1)
  }
  throw new Error('no dialog opened')
}

describe('signOutHere', () => {
  test('all saved: ends the session, then clears, and asks nothing', async () => {
    const { log, kept, end } = shelf([])
    expect(await signOutHere({ kept: [kept], end })).toBe('signed-out')
    expect(log).toEqual(['end', 'clear'])
  })

  test('sends what is waiting first, and asks nothing once it has gone', async () => {
    const waiting = ['Rook']
    const { log, kept, end } = shelf(waiting, async () => waiting.splice(0))
    const ask = async (): Promise<boolean> => {
      throw new Error('asked')
    }
    expect(await signOutHere({ kept: [kept], end, ask })).toBe('signed-out')
    expect(log).toEqual(['end', 'clear'])
  })

  test('still unsaved: the dialog names it, and staying changes nothing', async () => {
    const { log, kept, end } = shelf(['Rook'], () => Promise.reject(new Error('offline')))
    const answer = signOutHere({ kept: [kept], end })
    const asked = await dialog()
    expect(asked.message).toContain('Rook')
    asked.dispatchEvent(new CustomEvent('st-cancel'))
    expect(await answer).toBe('stayed')
    expect(log).toEqual([])
  })

  test('signing out anyway ends the session and clears', async () => {
    const { log, kept, end } = shelf(['Rook'])
    const answer = signOutHere({ kept: [kept], end })
    ;(await dialog()).dispatchEvent(new CustomEvent('st-confirm'))
    expect(await answer).toBe('signed-out')
    expect(log).toEqual(['end', 'clear'])
  })

  test('a dialog the page took away is a no, and the next press asks again', async () => {
    const { log, kept, end } = shelf(['Rook'])
    const first = signOutHere({ kept: [kept], end })
    ;(await dialog()).remove()
    expect(await first).toBe('stayed')
    const second = signOutHere({ kept: [kept], end })
    ;(await dialog()).dispatchEvent(new CustomEvent('st-confirm'))
    expect(await second).toBe('signed-out')
    expect(log).toEqual(['end', 'clear'])
  })

  test('the page takes no input while the session ends, and does again after', async () => {
    const { kept } = shelf([])
    const held: boolean[] = []
    const fail = async (): Promise<never> => {
      held.push(document.body.inert)
      throw new Error('500')
    }
    await expect(signOutHere({ kept: [kept], end: fail })).rejects.toThrow('500')
    expect(held).toEqual([true])
    expect(document.body.inert).toBeFalsy()
  })

  test('focus goes to the account menu’s button once its row has gone', async () => {
    document.body.innerHTML = '<st-account-menu name="Rook" open></st-account-menu>'
    const menu = document.querySelector('st-account-menu') as StAccountMenu
    await menu.updateComplete
    const row = menu.shadowRoot?.querySelector<HTMLElement>('.signout')
    row?.focus()
    expect(menu.shadowRoot?.activeElement).toBe(row ?? null)
    const { kept } = shelf([])
    const end = async (): Promise<never> => {
      row?.remove()
      throw new Error('500')
    }
    await expect(signOutHere({ kept: [kept], end })).rejects.toThrow('500')
    expect(menu.shadowRoot?.activeElement?.classList.contains('control')).toBe(true)
  })

  test('a server that never answers is given up, and nothing is removed', async () => {
    const { log, kept } = shelf([])
    const end = (): Promise<void> => new Promise(() => undefined)
    await expect(signOutHere({ kept: [kept], end, endWithinMs: 5 })).rejects.toThrow()
    expect(log).toEqual([])
    expect(document.body.inert).toBeFalsy()
  })

  test('a copy that never finishes clearing lets the page go, and says so', async () => {
    const { end } = shelf([])
    const stuck: KeptHere = { unsaved: () => [], clear: () => new Promise(() => undefined) }
    await expect(signOutHere({ kept: [stuck], end, endWithinMs: 5 })).rejects.toThrow('too long')
    expect(document.body.inert).toBeFalsy()
  })

  test('work that turns up while the player is asked is asked about too', async () => {
    const waiting = ['Rook', 'Ash']
    const { log, kept, end } = shelf(waiting)
    const asked: string[][] = []
    const ask = async (names: readonly string[]): Promise<boolean> => {
      asked.push([...names])
      if (asked.length === 1) waiting[1] = 'Rook'
      return true
    }
    expect(await signOutHere({ kept: [kept], end, ask })).toBe('signed-out')
    expect(asked).toEqual([
      ['Rook', 'Ash'],
      ['Rook', 'Rook']
    ])
    expect(log).toEqual(['end', 'clear'])
  })

  test('a send that never answers does not hold the sign-out', async () => {
    const { kept, end } = shelf(['Rook'], () => new Promise(() => undefined))
    const asked: string[][] = []
    const ask = async (names: readonly string[]): Promise<boolean> => {
      asked.push([...names])
      return true
    }
    expect(await signOutHere({ kept: [kept], end, ask, sendWithinMs: 5 })).toBe('signed-out')
    expect(asked).toEqual([['Rook']])
  })

  test('a session the server would not end keeps everything here', async () => {
    const { log, kept } = shelf([])
    const end = (): Promise<never> => Promise.reject(new Error('sign-out answered 500'))
    await expect(signOutHere({ kept: [kept], end })).rejects.toThrow('500')
    expect(log).toEqual([])
  })

  test('one copy that cannot be removed does not keep the others', async () => {
    const { log, kept, end } = shelf([])
    const stuck: KeptHere = {
      unsaved: () => [],
      clear: () => {
        throw new Error('blocked')
      }
    }
    await expect(signOutHere({ kept: [stuck, kept], end })).rejects.toThrow('blocked')
    expect(log).toEqual(['end', 'clear'])
  })

  test('a second press while one is under way signs out once', async () => {
    const { log, kept, end } = shelf([])
    const options = { kept: [kept], end }
    await Promise.all([signOutHere(options), signOutHere(options)])
    expect(log).toEqual(['end', 'clear'])
  })
})

test('the warning names the first three, and counts the rest', () => {
  expect(unsavedMessage(['Rook'])).toContain('account: Rook. ')
  expect(unsavedMessage(['Rook', 'Wren'])).toContain('account: Rook and Wren. ')
  expect(unsavedMessage(['a', 'b', 'c', 'd', 'e'])).toContain('account: a, b, c and 2 more. ')
})
