import { cn } from "@/lib/utils";
import { iconSrc, type IconName } from "@/lib/progress/icons";
import { artSources } from "@/lib/progress/art-sources";

/**
 * An ember icon: the glowing ember picture for a page or concept, decorative (the label beside it names it).
 * `dim` greys it for locked or inactive states.
 */
export function EmberIcon({ name, size = 28, dim = false, className }: { name: IconName; size?: number; dim?: boolean; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static art, already optimized
    <img {...artSources(iconSrc(name), size)} alt="" aria-hidden="true" width={size} height={size} draggable={false} loading="lazy" decoding="async"
      className={cn("shrink-0 select-none object-contain", className)}
      style={{ width: size, height: size, ...(dim ? { filter: "grayscale(1) brightness(1.15)", opacity: 0.7 } : null) }} />
  );
}
