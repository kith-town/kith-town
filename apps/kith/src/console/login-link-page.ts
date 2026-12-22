/**
 * The page a `/console` sign-in link opens. It names the account and signs in
 * only when that person presses the button (a POST). Opening the link alone
 * does nothing: a link preview, a prefetch, or a link passed to somebody else
 * cannot quietly sign a browser in as anyone.
 *
 * `same-origin` referrers, never `no-referrer`: under that policy a browser sends
 * `Origin: null` with the form, and the POST checks the origin.
 *
 * Plain HTML from the Worker rather than an SPA route: it has one job, and it
 * must work before the site's own script knows who anybody is.
 */
/** "Something broken?" on every error page the Worker draws. Nobody is signed in here, so it is the address, not Jrvs's number (2026-12-22). */
export const GET_JARVIS =
  '<p class="muted">Something broken? Write to <a href="mailto:admin@kith.town">admin@kith.town</a>.</p>'

/** A plain page for something that went wrong on the way in, with who to write to. */
export function errorPage(title: string, words: string): string {
  return shell(`<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(words)} <a href="/">Back to the front page</a></p>
${GET_JARVIS}`)
}

export function loginLinkPage(
  link: { token: string; name: string; next?: string | undefined } | undefined
): string {
  const body = link
    ? `<h1>Sign in to Kith.town</h1>
<p>You’re signing in as <strong>${escapeHtml(link.name)}</strong>, from your Discord.</p>
<form method="post" action="/console/login/discord">
  <input type="hidden" name="t" value="${escapeHtml(link.token)}">
  ${link.next ? `<input type="hidden" name="next" value="${escapeHtml(link.next)}">` : ''}
  <button type="submit">Sign in</button>
</form>
<p class="muted">Not you? Close this page.</p>`
    : `<h1>That sign-in link has run out</h1>
<p>Type <strong>/console</strong> in the Kith.town Discord server for a fresh one, or <a href="/">sign in from the front page</a>.</p>
${GET_JARVIS}`
  return shell(body)
}

/** Asks before a game site's sign-out ends the Kith.town session too (`src/console/sign-out.ts`). */
export function signOutPage(ask: { site: string; action: string; stay: string }): string {
  return shell(
    `<h1>Sign out of Kith.town too?</h1>
<p>You signed out of ${escapeHtml(ask.site)}. This browser may still be signed in on Kith.town, which can sign you back in there.</p>
<form method="post" action="${escapeHtml(ask.action)}">
  <button type="submit">Sign out</button>
</form>
<p><a href="${escapeHtml(ask.stay)}">Go back to ${escapeHtml(ask.site)}</a></p>`,
    'Sign out of Kith.town'
  )
}

function shell(body: string, title = 'Sign in to Kith.town'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="same-origin">
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: #160f0b; color: #fff6ec;
    font: 17px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 26rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.6rem; margin: 0 0 .75rem; }
  .muted { color: #c4b8ad; font-size: .9rem; }
  a { color: #ff9a66; }
  button { margin: 1rem 0; font: inherit; font-weight: 600; padding: .8rem 2.2rem; border: 0; border-radius: 8px;
    background: #ff6a2b; color: #160f0b; cursor: pointer; }
</style>
</head>
<body><main>${body}</main></body>
</html>`
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`)
}
