/**
 * A piece of the brand's art in the mode the page is in: coal's drawing or paper's
 * (`/brand/<name>-coal.svg`, `-paper.svg`), shown by `<html data-st-mode>` in styles.css.
 * The `-auto.svg` files follow the device only, so they would miss a choice made in the header.
 */
export function ModeArt({
  name,
  className = '',
  height,
  width
}: {
  name: string
  className?: string
  height?: string
  /** With `height`, holds the picture's room before it arrives. */
  width?: string
}) {
  return (['coal', 'paper'] as const).map(mode => (
    <img
      key={mode}
      className={`${className} art-${mode}`.trim()}
      src={`/brand/${name}-${mode}.svg`}
      alt=""
      aria-hidden="true"
      height={height}
      width={width}
    />
  ))
}
