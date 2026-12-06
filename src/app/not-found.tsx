"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { MyoquantMark } from "@/components/brand";

export default function NotFound() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center"
    >
      <div className="card flex w-full max-w-sm flex-col items-center px-6 py-10">
        <MyoquantMark size={48} />
        <h1 className="num-display mt-6 text-display-lg">404</h1>
        <p className="mt-2 mb-8 text-lg md:mb-0">Page not found</p>
        <p className="mt-2 mb-8 hidden max-w-xs text-sm text-text-muted md:block">
          The page you&apos;re looking for doesn&apos;t exist. Let&apos;s get you back to training.
        </p>
        <Link
          href="/"
          className="flex h-12 items-center justify-center rounded-[16px] btn-ember px-8 text-sm font-semibold transition-transform active:scale-[0.98]"
        >
          Back to home
        </Link>
      </div>
    </motion.div>
  );
}
