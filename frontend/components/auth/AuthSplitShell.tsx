'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Check } from 'lucide-react';
import RecallLogo from '@/components/ui/RecallLogo';

const VALUE_PROPS = [
  'Short lessons with real-world examples',
  'Reviews at Day 1, 3 and 7 so it sticks',
  'Zikora, an AI tutor for every topic',
];

interface AuthSplitShellProps {
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
  mobileHeaderTitle?: string;
  showMobileLogo?: boolean;
}

/**
 * Shared 2-column desktop split shell and crisp mobile container for auth routes
 * (login, register, school student access, admin sign in).
 */
export function AuthSplitShell({
  children,
  backHref = '/',
  backLabel = 'Back to home',
  mobileHeaderTitle,
  showMobileLogo = true,
}: AuthSplitShellProps) {
  const router = useRouter();

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push(backHref);
    }
  };

  return (
    <div className="min-h-screen bg-bg-0 lg:grid lg:grid-cols-[44%_56%] xl:grid-cols-[42%_58%]">
      {/* ── Desktop Left Brand Panel ── */}
      <aside className="hidden lg:flex flex-col justify-between bg-[#14201B] dark:bg-[#111513] dark:border-r dark:border-border px-10 xl:px-14 py-9 text-white">
        <Link href="/" aria-label="Recall home" className="inline-flex items-center self-start">
          <RecallLogo variant="light" className="h-[26px] w-auto" />
        </Link>

        <div className="max-w-md my-auto py-8">
          <h2 className="text-[36px] xl:text-[42px] font-bold tracking-tight leading-[1.12] text-white">
            Study smarter.
            <br />
            Remember longer.
          </h2>

          <ul className="mt-7 space-y-3.5">
            {VALUE_PROPS.map((item) => (
              <li key={item} className="flex items-center gap-3 text-[15px] text-white/80">
                <Check size={16} strokeWidth={2.4} className="text-brand-light flex-shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[12.5px] font-medium text-white/45 tracking-wide">
          SS1 to SS3 · WAEC · NECO · JAMB
        </p>
      </aside>

      {/* ── Right Form Panel (full-screen on mobile) ── */}
      <div className="flex min-h-screen flex-col bg-bg-0 px-5 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-8 sm:px-8 lg:px-12 lg:py-9">
        {/* Top bar */}
        <div className="flex items-center justify-between lg:justify-start">
          <Link
            href={backHref}
            className="hidden lg:inline-flex items-center gap-2 text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
          >
            <ArrowLeft size={15} strokeWidth={2} />
            <span>{backLabel}</span>
          </Link>

          <div className="flex items-center gap-3 lg:hidden w-full">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-ink shadow-2xs active:scale-95 transition-transform"
            >
              <ArrowLeft size={18} strokeWidth={2} />
            </button>
            {mobileHeaderTitle && (
              <span className="text-[16px] font-bold text-ink tracking-tight">
                {mobileHeaderTitle}
              </span>
            )}
          </div>
        </div>

        {/* Centered content */}
        <div className="flex flex-1 flex-col justify-center py-6 lg:py-8">
          <div className="w-full max-w-[400px] mx-auto">
            {showMobileLogo && (
              <div className="mb-5 lg:hidden">
                <RecallLogo variant="dark" className="h-[24px] w-auto" />
              </div>
            )}
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
