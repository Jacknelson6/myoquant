"use client";

import { useEffect, useState } from "react";

// Set inputs carry data-set-input="<exercise>-<set>-<w|r>". Their document order
// is the typing order: weight, reps, then the next set's weight.
const SELECTOR = "[data-set-input]";

function setInputs(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(SELECTOR)).filter((el) => !el.disabled);
}

/** Move focus to the next set input; with none left, close the keyboard. */
export function focusNextSetInput(from: HTMLElement) {
  const all = setInputs();
  const next = all[all.indexOf(from as HTMLInputElement) + 1];
  if (next) {
    next.focus();
    next.scrollIntoView({ block: "center", behavior: "smooth" });
  } else {
    from.blur();
  }
}

const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();

/**
 * Next and Done above the keyboard while a set input has focus (the decimal and
 * number keypads have no return key). Sits on the visual viewport, so it rides
 * on top of the keyboard. Touch screens only.
 */
export function SetInputAccessory() {
  const [focused, setFocused] = useState<HTMLInputElement | null>(null);
  const [top, setTop] = useState<number | null>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const onIn = (e: FocusEvent) => {
      const el = e.target instanceof HTMLInputElement && e.target.matches(SELECTOR) ? e.target : null;
      setFocused(el);
    };
    const onOut = (e: FocusEvent) => {
      // Focus moving to another set input is handled by its focusin.
      const to = e.relatedTarget;
      if (!(to instanceof HTMLInputElement && to.matches(SELECTOR))) setFocused(null);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!focused || !vv) return;
    const place = () => setTop(vv.offsetTop + vv.height);
    place();
    vv.addEventListener("resize", place);
    vv.addEventListener("scroll", place);
    return () => {
      vv.removeEventListener("resize", place);
      vv.removeEventListener("scroll", place);
    };
  }, [focused]);

  if (!focused || top === null) return null;
  const all = setInputs();
  const hasNext = all.indexOf(focused) < all.length - 1;

  return (
    <div
      className="glass fixed inset-x-0 z-[var(--z-modal)] flex h-11 -translate-y-full items-center justify-end gap-1 border-t border-border px-2"
      style={{ top }}
    >
      {hasNext && (
        <button
          type="button"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={() => focusNextSetInput(focused)}
          className="h-11 min-w-[64px] rounded-[16px] px-3 text-base text-foreground"
        >
          Next
        </button>
      )}
      <button
        type="button"
        onPointerDown={keepFocus}
        onMouseDown={keepFocus}
        onClick={() => focused.blur()}
        className="h-11 min-w-[64px] rounded-[16px] px-3 text-base font-semibold text-foreground"
      >
        Done
      </button>
    </div>
  );
}
