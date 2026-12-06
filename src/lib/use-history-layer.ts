"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Lets an in-page view (a detail screen, a creation flow) own one browser history entry, so the
 * system back gesture closes the view instead of leaving the page.
 *
 * - While `active`, one entry is pushed. Back fires `onPop`; return true to stay (the entry is
 *   pushed again), e.g. to step back inside a flow or ask before discarding a draft.
 * - `release()` removes the entry without calling `onPop`. Call it before closing the view yourself.
 */
interface Layer {
  pop: () => void;
}

const stack: Layer[] = [];
let pendingPops = 0;
let waiters: Array<() => void> = [];
let installed = false;

function onPopState() {
  if (pendingPops > 0) {
    pendingPops -= 1;
    if (pendingPops === 0) {
      const run = waiters;
      waiters = [];
      run.forEach((fn) => fn());
    }
    return;
  }
  stack[stack.length - 1]?.pop();
}

function install() {
  if (installed) return;
  installed = true;
  window.addEventListener("popstate", onPopState);
}

function pushEntry() {
  window.history.pushState(window.history.state, "");
}

function whenIdle(fn: () => void) {
  if (pendingPops === 0) fn();
  else waiters.push(fn);
}

export function useHistoryLayer(active: boolean, onPop: () => boolean | void) {
  const onPopRef = useRef(onPop);
  useEffect(() => { onPopRef.current = onPop; });
  const pushed = useRef(false);

  useEffect(() => {
    if (!active) return;
    install();
    let cancelled = false;
    const path = window.location.pathname;
    const layer: Layer = {
      pop: () => {
        pushed.current = false;
        const stay = onPopRef.current();
        if (stay && !cancelled) {
          pushEntry();
          pushed.current = true;
        }
      },
    };
    stack.push(layer);
    whenIdle(() => {
      if (cancelled) return;
      pushEntry();
      pushed.current = true;
    });
    return () => {
      cancelled = true;
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      // Closed by the app (not by back): drop our entry so back does not hit a dead step.
      // Not when the app has moved to another page (a link out of the view): going back would undo that move.
      if (pushed.current && window.location.pathname === path) {
        pushed.current = false;
        pendingPops += 1;
        window.history.back();
      }
    };
  }, [active]);

  /** Remove the entry without calling onPop; the caller then closes the view. */
  const release = useCallback(() => {
    if (!pushed.current) return;
    pushed.current = false;
    pendingPops += 1;
    window.history.back();
  }, []);

  return { release };
}
