/**
 * What leaving Kith.town said, carried to the signed-out front page. Deleting
 * signs you out, and the signed-in shell sends a signed-out visitor to "/",
 * so the Account page is gone before it could show the receipt. Kept in
 * memory only: a reload has nothing to show, and nothing is written anywhere.
 */
let said: string | null = null

export function leaveFarewell(text: string): void {
  said = text
}

export function farewell(): string | null {
  return said
}

export function clearFarewell(): void {
  said = null
}
