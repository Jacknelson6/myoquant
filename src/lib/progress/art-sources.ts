// Which file of a piece of Ember art to download for its shown size. Its own module with no imports, so the small
// icons in the app shell do not pull the reward engine along.

/**
 * Widths each piece of Ember art exists at: `name.64.webp`, `name.128.webp`, `name.256.webp` beside the 512px master
 * (made by scripts/art-variants.mjs). The master keeps its plain name.
 */
export const ART_WIDTHS = [64, 128, 256, 512] as const;

/** The file for one width; the largest width is the master itself. */
export const artVariant = (src: string, width: number): string =>
  width >= ART_WIDTHS[ART_WIDTHS.length - 1] ? src : src.replace(/\.webp$/, `.${width}.webp`);

const coveringWidth = (px: number) => ART_WIDTHS.find((w) => w >= px) ?? ART_WIDTHS[ART_WIDTHS.length - 1];

/** `src` and `srcSet` for art shown at `size` CSS pixels: the smallest file covering it at 1x, and at 2x. */
export function artSources(src: string, size: number): { src: string; srcSet: string } {
  const one = artVariant(src, coveringWidth(size)), two = artVariant(src, coveringWidth(size * 2));
  return { src: one, srcSet: one === two ? `${one} 1x` : `${one} 1x, ${two} 2x` };
}
