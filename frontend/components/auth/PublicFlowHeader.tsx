'use client';

import Link from 'next/link';
import RecallLogo from '@/components/ui/RecallLogo';
import { NAV_LINKS } from '@/components/landing/navLinks';

/**
 * Clean light/dark-aware top navigation bar for desktop pricing and payment
 * confirmation routes matching the public Recall header layout.
 */
export function PublicFlowHeader() {
  return (
    <header className="hidden lg:block border-b border-border/70 bg-bg-0">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-7 py-4">
        <Link href="/" aria-label="Recall home" className="inline-flex items-center">
          <RecallLogo variant="dark" className="h-[24px] w-auto" />
        </Link>

        <nav className="flex items-center gap-7" aria-label="Public links">
          <Link
            href="/"
            className="text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
          >
            Home
          </Link>
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={`/${link.href}`}
              className="text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="text-[13.5px] font-semibold text-ink hover:text-brand transition-colors"
          >
            Log in
          </Link>
          <Link
            href="/pay/individual"
            className="rounded-full bg-bg-2 border border-border px-4 py-2 text-[13px] font-semibold text-ink hover:bg-bg-3 transition-colors"
          >
            Get access
          </Link>
        </div>
      </div>
    </header>
  );
}
