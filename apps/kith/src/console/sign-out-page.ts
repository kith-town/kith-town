import { DRAFT_PREFIX } from '../drafts-kept.ts'
import { escapeHtml, shell } from './login-link-page.ts'

/**
 * Before a game site's sign-out ends the Kith.town session too (`src/console/sign-out.ts`).
 * Only this browser knows whether it holds writing not saved yet, so the page looks: with
 * none, a visitor the site itself sent is signed out without a press. With some, it says so
 * and shows the signed-in person's own words, to save or copy first; anyone else's are only
 * mentioned.
 */
export function signOutPage(ask: {
  site: string
  action: string
  stay: string
  /** The site itself sent them: nothing to ask unless writing would be lost. */
  sent: boolean
  /** Whoever is signed in here: only their own words are shown. */
  person: string | undefined
}): string {
  return shell(
    `<h1>Sign out of Kith.town too?</h1>
<p>You signed out of ${escapeHtml(ask.site)}. This browser may still be signed in on Kith.town, which can sign you back in there.</p>
<div id="others" hidden>
<p>It also holds unsaved writing from ${ask.person ? 'another account' : 'somebody who was signed in here'}. Signing out removes it for good. If it’s yours, <a href="/">sign in to Kith.town</a> with that account and save it first.</p>
</div>
<div id="unsaved" hidden>
<p>It also holds writing of yours that isn’t saved on Kith.town. Signing out removes it for good. To keep it, copy it or <a href="/">save it on Kith.town</a> first.</p>
</div>
<form method="post" action="${escapeHtml(ask.action)}">
  <button type="submit">Sign out</button>
</form>
<p><a href="${escapeHtml(ask.stay)}">Go back to ${escapeHtml(ask.site)}</a></p>
<script>(${look})(${[DRAFT_PREFIX, ask.person ?? '', ask.sent].map(inScript).join(', ')})</script>`,
    'Sign out of Kith.town'
  )
}

const inScript = (value: string | boolean): string =>
  JSON.stringify(value).replaceAll('<', '\\u003c')

/** Runs in the page. Plain text rather than a function, which a build could rewrite. */
const look = `(prefix, person, sent) => {
  const kept = {}
  try {
    for (const store of [sessionStorage, localStorage])
      for (const key of Object.keys(store)) if (key.startsWith(prefix)) kept[key] = store.getItem(key)
  } catch {}
  const keys = Object.keys(kept)
  // A page, a survey, or the fields changed in a form (web/src/kept-edit.ts).
  const said = it =>
    'body' in it
      ? [it.title, it.body]
      : it.draft
        ? [it.draft.title, ...it.draft.questions.flatMap(q => [q.prompt, q.choices])]
        : Object.values(it).filter(field => field.now !== field.was).map(field => field.now)
  if (keys.length === 0) {
    if (!sent) return
    document.querySelector('main').hidden = true
    document.querySelector('form').submit()
    return
  }
  const own = person ? keys.filter(key => key.startsWith(prefix + encodeURIComponent(person) + '/')) : []
  const unsaved = document.getElementById('unsaved')
  unsaved.hidden = own.length === 0
  document.getElementById('others').hidden = own.length === keys.length
  for (const key of own) {
    let words = kept[key]
    if (!/[/](recap|suggestion)[/]/.test(key))
      try {
        words = said(JSON.parse(words)).filter(one => typeof one === 'string' && one).join('\\n\\n')
      } catch {}
    const box = document.createElement('textarea')
    box.readOnly = true
    box.rows = 5
    box.setAttribute('aria-label', 'Writing not saved yet')
    box.value = words
    unsaved.append(box)
  }
}`
