import { cn } from "@/lib/utils";

/**
 * Loading placeholders: the same glass as real cards, with one slow sheen passing over them,
 * so a page loads in the shape it will have and never flashes a different surface.
 */
export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("skeleton", className)} />;
}

/**
 * A page title, then glass cards at the given heights (Tailwind height classes). It holds the page's space from the
 * first frame but stays invisible for a moment (`skeleton-delayed`), so a fast load never flashes it.
 */
export function PageSkeleton({ blocks, title = "w-44" }: { blocks: string[]; title?: string }) {
  return (
    <div className="skeleton-delayed px-4 pb-4 pt-6" role="status" aria-label="Loading">
      <SkeletonBlock className={cn("mb-6 h-8 rounded-full", title)} />
      <div className="space-y-4">
        {blocks.map((h, i) => (
          <SkeletonBlock key={i} className={cn("rounded-[20px]", h)} />
        ))}
      </div>
    </div>
  );
}
