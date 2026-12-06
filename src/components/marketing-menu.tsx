"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { REPO_URL } from "@/components/landing/primitives";

const PAGES = [
  { href: "/#how", label: "How it works" },
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/auth", label: "Sign in" },
];

const ROW = "flex min-h-[52px] items-center justify-between text-md font-medium";

/** Phones only: a menu button that opens every marketing page in a sheet. Desktop shows the links inline. */
export function MarketingMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Menu"
        aria-expanded={open}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-foreground/80 md:hidden"
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={close} title="Menu">
        <nav aria-label="All pages" className="divide-y divide-white/[0.08]">
          {PAGES.map((p) => (
            <Link key={p.href} href={p.href} onClick={close} className={ROW}>
              {p.label}
            </Link>
          ))}
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" onClick={close} className={ROW}>
            GitHub <ArrowUpRight size={18} className="text-text-muted" aria-hidden="true" />
          </a>
        </nav>
      </Sheet>
    </>
  );
}
