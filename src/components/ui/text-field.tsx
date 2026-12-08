import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** The kit's single-line text field: 48px tall, 16px corners, 16px text so iOS never zooms on focus. */
export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: string }>(
  function TextField({ label, className, id, ...props }, ref) {
    const input = (
      <input
        ref={ref}
        id={id}
        type="text"
        {...props}
        className={cn(
          "h-12 w-full rounded-[16px] border border-white/[0.1] bg-white/[0.04] px-4 text-base text-foreground outline-none transition-colors placeholder:text-text-muted focus-visible:border-white/30 focus-visible:ring-2 focus-visible:ring-white/20",
          className,
        )}
      />
    );
    if (!label) return input;
    return (
      <label className="block" htmlFor={id}>
        <span className="mb-2 block text-sm font-medium">{label}</span>
        {input}
      </label>
    );
  },
);
