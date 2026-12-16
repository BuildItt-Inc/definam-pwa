'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  House,
  BookOpen,
  RefreshCw,
  Activity,
  Settings,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { getStudentProfile, type StudentProfile } from '@/lib/utils/studentProfile';
import { getCachedHomeData, getHomeData } from '@/lib/api/topics';
import { getMe } from '@/lib/api/auth';
import RecallLogo from '@/components/ui/RecallLogo';
import { useFloatingChat } from '@/components/student/FloatingChat/FloatingChatContext';
import { useRecallCount } from '@/hooks/useRecallCount';

const NAV_ITEMS = [
  { label: 'Home',     icon: House,     href: '/student' },
  { label: 'Subjects', icon: BookOpen,  href: '/student/learn' },
  { label: 'Review',   icon: RefreshCw, href: '/student/review' },
  { label: 'Progress', icon: Activity,  href: '/student/progress' },
  { label: 'Settings', icon: Settings,  href: '/student/settings' },
];

function matchesNav(pathname: string, href: string): boolean {
  return href === '/student' ? pathname === '/student' : pathname.startsWith(href);
}

function isFocusMode(pathname: string | null, viewParam: string | null): boolean {
  if (!pathname) return false;
  const isReviewSession = pathname === '/student/review/session';
  const isChatPage = pathname === '/student/chat';
  const isTopicRoute = pathname.startsWith('/student/learn/') && pathname !== '/student/learn';
  const isInsideActiveLesson = isTopicRoute && !viewParam;
  return isReviewSession || isChatPage || isInsideActiveLesson;
}

function DesktopSidebarInner() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isOpen: isChatOpen, openChat, closeChat, sidebarCollapsed, toggleSidebar } =
    useFloatingChat();
  const recallCount = useRecallCount();
  const [profile, setProfile] = useState<StudentProfile | null>(() => getStudentProfile());
  const [resolvedName, setResolvedName] = useState<string>(() => {
    const p = getStudentProfile();
    const cachedHome = getCachedHomeData();
    return p?.name || cachedHome?.student_name || '';
  });
  const [resolvedSub, setResolvedSub] = useState<string>('');
  const [hydrated, setHydrated] = useState(false);

  // Eagerly prefetch all student routes so desktop tab switches resolve without delay
  useEffect(() => {
    NAV_ITEMS.forEach((item) => router.prefetch(item.href));
    router.prefetch('/student/chat');
  }, [router]);

  useEffect(() => {
    let active = true;

    const syncFromProfileAndApi = async () => {
      const p = getStudentProfile();
      const cachedHome = getCachedHomeData();
      if (active) setProfile(p);

      let homeName = cachedHome?.student_name || '';
      let schoolName = cachedHome?.school_name || '';

      try {
        const [me, home] = await Promise.all([
          getMe().catch(() => null),
          cachedHome ? Promise.resolve(cachedHome) : getHomeData().catch(() => null),
        ]);
        if (!active) return;

        if (home) {
          homeName = home.student_name || homeName;
          schoolName = home.school_name || schoolName;
        }

        const apiName = me?.name && me.name !== 'Student' ? me.name : '';
        const finalName =
          apiName ||
          (homeName && homeName !== 'Student' ? homeName : '') ||
          p?.name ||
          me?.username ||
          '';
        setResolvedName(finalName);

        const roleLabel = me?.role === 'student_individual' ? 'Independent learner' : schoolName;
        const subParts = [p?.class_level, roleLabel].filter(Boolean);
        setResolvedSub(subParts.join(' · '));
      } finally {
        if (active) setHydrated(true);
      }
    };

    void syncFromProfileAndApi();

    const handler = () => {
      const p = getStudentProfile();
      setProfile(p);
      if (p?.name) setResolvedName(p.name);
      void syncFromProfileAndApi();
    };
    window.addEventListener('studentProfileUpdated', handler);
    return () => {
      active = false;
      window.removeEventListener('studentProfileUpdated', handler);
    };
  }, []);

  if (!pathname || isFocusMode(pathname, searchParams?.get('view') ?? null)) {
    return null;
  }

  const displayName = profile?.name || resolvedName;
  const initial = displayName ? displayName[0].toUpperCase() : '';
  const fallbackSub = [profile?.class_level, profile?.targets?.slice(0, 2).join(' · ')].filter(Boolean).join(' · ');
  const sub = resolvedSub || fallbackSub;

  return (
    <aside
      className={`hidden md:flex flex-col fixed inset-y-0 left-0 border-r border-border bg-card z-40 transition-[width] duration-200 ease-out ${
        sidebarCollapsed ? 'w-[68px]' : 'w-[220px]'
      }`}
    >
      {/* Logo + collapse toggle */}
      <div
        className={`pt-5 pb-4 flex items-center ${
          sidebarCollapsed ? 'flex-col gap-2 px-2' : 'justify-between px-4'
        }`}
      >
        <Link
          href="/student"
          aria-label="Recall Home"
          className={`inline-flex items-center ${sidebarCollapsed ? 'justify-center' : 'pl-1'}`}
        >
          <RecallLogo
            variant="dark"
            markOnly={sidebarCollapsed}
            className={sidebarCollapsed ? 'h-[24px] w-[24px]' : 'h-[22px] w-auto'}
          />
        </Link>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen size={16} strokeWidth={1.8} />
          ) : (
            <PanelLeftClose size={16} strokeWidth={1.8} />
          )}
        </button>
      </div>

      {/* Nav */}
      <nav
        className={`flex flex-col gap-0.5 flex-1 ${sidebarCollapsed ? 'px-2' : 'px-3'}`}
        aria-label="Sidebar navigation"
      >
        {NAV_ITEMS.map(({ label, icon: Icon, href }) => {
          const active = matchesNav(pathname, href) && !isChatOpen;
          const showBadge = label === 'Review' && recallCount > 0;
          return (
            <Link
              key={href}
              href={href}
              prefetch
              title={sidebarCollapsed ? label : undefined}
              className={`relative flex items-center rounded-[10px] py-2.5 text-[13.5px] font-semibold transition-colors duration-100 ${
                sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
              } ${
                active
                  ? 'bg-brand-tint text-brand'
                  : 'text-muted hover:bg-bg-2 hover:text-ink'
              }`}
            >
              <Icon
                size={17}
                strokeWidth={active ? 2.3 : 1.75}
                className="flex-shrink-0"
              />
              {!sidebarCollapsed && <span>{label}</span>}
              {showBadge && (
                <span
                  className={
                    sidebarCollapsed
                      ? 'absolute right-2 top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white tabular-nums'
                      : 'ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1.5 text-[10px] font-bold text-white tabular-nums'
                  }
                >
                  {recallCount > 9 ? '9+' : recallCount}
                </span>
              )}
            </Link>
          );
        })}

        <div className="my-2 border-t border-border/80" />

        <button
          type="button"
          onClick={() => (isChatOpen ? closeChat() : openChat())}
          title={sidebarCollapsed ? 'Ask Zikora' : undefined}
          className={`flex w-full items-center rounded-[10px] py-2.5 text-[13.5px] font-semibold transition-colors duration-100 ${
            sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
          } ${
            isChatOpen
              ? 'bg-brand-tint text-brand'
              : 'text-muted hover:bg-bg-2 hover:text-ink'
          }`}
        >
          <Sparkles size={17} strokeWidth={1.9} className="flex-shrink-0 text-brand" />
          {!sidebarCollapsed && <span>Ask Zikora</span>}
        </button>
      </nav>

      {/* User card */}
      <div className={`py-4 border-t border-border ${sidebarCollapsed ? 'px-2 flex justify-center' : 'px-4'}`}>
        <Link
          href="/student/settings"
          title={sidebarCollapsed ? displayName || 'Account settings' : undefined}
          className={`flex items-center rounded-xl transition-colors hover:bg-bg-0 ${
            sidebarCollapsed ? 'justify-center p-1.5' : 'gap-2.5 p-1.5 -m-1.5'
          }`}
        >
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-ink text-on-ink text-[13px] font-bold select-none">
            {initial || <span className="h-2 w-2 rounded-full bg-on-ink/40 animate-pulse" />}
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              {displayName ? (
                <>
                  <p className="truncate text-[13px] font-bold text-ink leading-tight">{displayName}</p>
                  {sub && (
                    <p className="truncate text-[11px] text-faint leading-tight mt-0.5">{sub}</p>
                  )}
                </>
              ) : !hydrated ? (
                <div className="space-y-1.5">
                  <div className="h-3 w-20 animate-pulse rounded bg-bg-2" />
                  <div className="h-2.5 w-24 animate-pulse rounded bg-bg-2" />
                </div>
              ) : (
                <p className="text-[12px] text-muted">Account settings</p>
              )}
            </div>
          )}
        </Link>
      </div>
    </aside>
  );
}

export function DesktopSidebar() {
  return (
    <Suspense fallback={null}>
      <DesktopSidebarInner />
    </Suspense>
  );
}

function StudentContentOffset({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sidebarCollapsed } = useFloatingChat();
  const focus = isFocusMode(pathname, searchParams?.get('view') ?? null);

  return (
    <div
      className={`min-h-screen min-w-0 bg-bg-0 relative transition-[padding] duration-200 ease-out ${
        focus ? '' : sidebarCollapsed ? 'md:pl-[68px]' : 'md:pl-[220px]'
      }`}
    >
      {children}
    </div>
  );
}

export function StudentShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DesktopSidebar />
      <Suspense fallback={<div className="min-h-screen min-w-0 bg-bg-0 md:pl-[220px]">{children}</div>}>
        <StudentContentOffset>{children}</StudentContentOffset>
      </Suspense>
    </>
  );
}
