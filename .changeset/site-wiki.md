---
'@kithtown/ui': minor
'@kithtown/worker': minor
'@kithtown/client': minor
'@kithtown/core': minor
---

A campaign's Kith.town wiki on a game site, to read and to write. `<st-wiki>` (`kithtown/kith/ui/wiki`) draws all of it: pages by kind, search, links, GM notes, pictures, history and the editor. Its `door` is `wikiDoor(url)`, which the site's Worker answers with `answerKithWiki` (`kithtown/kith/worker`). `startWikiPage` begins a page from something the site has, like an NPC. The client has the wiki's calls, and `fakeKith` keeps one.

`signOutHere` now also warns of a wiki page that isn't saved yet, and removes it.
