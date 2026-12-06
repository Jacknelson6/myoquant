import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/**
 * The one empty state: Ember or the section's ember icon, a short headline and at most one ember button.
 * The optional body line shows from tablet width up; phones get the headline and the action only.
 * `bare` drops the card when the empty state already sits inside one (a sheet, a settings group).
 */
export function EmptyState({
  art,
  title,
  body,
  action,
  bare,
  className,
}: {
  art: ReactNode;
  title: string;
  body?: string;
  action?: { label: string; onClick: () => void };
  bare?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center text-center", bare ? "px-4 py-6" : "card p-6", className)}>
      {art}
      <h2 className="mt-3 text-xl font-normal">{title}</h2>
      {body && <p className="mt-1 hidden max-w-[40ch] text-sm text-text-muted md:block">{body}</p>}
      {action && (
        <Button block size="lg" className="mt-5" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
