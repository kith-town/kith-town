// A React page that the browser translates. Chrome's translator puts a <font>
// with the translation before each text node, then takes the text node out.
// React still holds that node, so its next removeChild or insertBefore throws
// and the whole page falls to its error screen (facebook/react#11538).
//
//   survivesTranslation()   // once, before React's first render
//
// It remembers which <font> stands for which text. When React takes the text
// away, puts something before it, moves it or changes its words, the <font>
// answers for it. Any other wrong parent still throws, as a bug should.

/**
 * Keeps React working on a page the browser translates. Call it once, before
 * the first render. Returns a stop, for tests.
 */
export function survivesTranslation(): () => void {
  const fonts = new WeakMap<Node, HTMLElement>()
  const taken = new WeakSet<Node>()
  const { appendChild, insertBefore, removeChild } = Node.prototype

  const learn = (records: readonly MutationRecord[]): void => {
    for (const { type, target, removedNodes, previousSibling: font } of records) {
      if (type === 'characterData') {
        // The new words go in as they are, and the translator translates them.
        const font = fonts.get(target)
        if (target.parentNode || !font?.parentNode) continue
        insertBefore.call(font.parentNode, target, font)
        font.remove()
        continue
      }
      if (!(font instanceof HTMLElement) || font.localName !== 'font' || taken.has(font)) continue
      const text = removedNodes[0]
      if (!(text instanceof Text) || text.parentNode) continue
      fonts.set(text, font)
      taken.add(font)
      observer.observe(text, { characterData: true })
    }
  }
  const observer = new MutationObserver(learn)
  observer.observe(document, { childList: true, subtree: true })

  /** What stands in `parent` for `node`, a text the translator took out of it. */
  const standIn = (parent: Node, node: Node): HTMLElement | undefined => {
    learn(observer.takeRecords())
    const font = fonts.get(node)
    return font?.parentNode === parent ? font : undefined
  }

  /** A text put back leaves no translation of itself behind. */
  const putBack = (node: Node): void => {
    if (node instanceof Text) fonts.get(node)?.remove()
  }

  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    // A translator that shows the original again puts the text back, then takes out a <font> already gone.
    if (taken.has(child) && !child.parentNode) return child
    const font = child instanceof Text && child.parentNode !== this && standIn(this, child)
    if (!font) return removeChild.call(this, child) as T
    font.remove()
    return child
  }
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    node: T,
    before: Node | null
  ): T {
    const font = before instanceof Text && before.parentNode !== this && standIn(this, before)
    insertBefore.call(this, node, font || before)
    putBack(node)
    return node
  }
  Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
    appendChild.call(this, node)
    putBack(node)
    return node
  }

  return () => {
    observer.disconnect()
    Object.assign(Node.prototype, { appendChild, insertBefore, removeChild })
  }
}
