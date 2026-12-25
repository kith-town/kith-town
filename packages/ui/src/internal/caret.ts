// Where a place in a text area's words is on the screen. Not a public entry.

/** What decides where a text area breaks its lines. */
const SAME = [
  'boxSizing',
  'width',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'tabSize'
] as const

/**
 * Where a place in a text area's words is drawn, from the box's top left corner: the browser tells
 * nobody, so the same words are laid out in a copy that is measured and thrown away.
 */
export function caretAt(area: HTMLTextAreaElement, index: number): { x: number; y: number } {
  const copy = document.createElement('div')
  const style = getComputedStyle(area)
  for (const name of SAME) copy.style[name] = style[name]
  Object.assign(copy.style, {
    position: 'absolute',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    borderStyle: 'solid'
  })
  copy.textContent = area.value.slice(0, index)
  const mark = document.createElement('span')
  mark.textContent = area.value.slice(index) || '.'
  copy.append(mark)
  document.body.append(copy)
  const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5
  const spot = { x: mark.offsetLeft, y: mark.offsetTop + line - area.scrollTop }
  copy.remove()
  return spot
}
