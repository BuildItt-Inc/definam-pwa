'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  Flame,
  House,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import RecallLogo from '@/components/ui/RecallLogo';
import { ZikoraLogo } from '@/components/student/ZikoraLogo';
import { ChatMessageItem, QuizResultsCard } from '@/components/student/ChatMessageItem';
import { useTopicChat } from '@/hooks/useTopicChat';
import { useRecallCount } from '@/hooks/useRecallCount';
import { getCachedHomeData, getHomeData } from '@/lib/api/topics';
import { getMe } from '@/lib/api/auth';
import { getFollowUpSuggestions } from '@/lib/utils/chatFollowUps';
import { getStudentProfile } from '@/lib/utils/studentProfile';
import type { RecentTopic } from '@/types/topics';

const WORKSPACE_QUICK_PILLS = [
  {
    label: 'Quiz me',
    icon: Sparkles,
    prompt: 'Quiz me one multiple-choice question at a time (A, B, C, D) in [QUIZ] format and score my answer.',
  },
  {
    label: 'Explain simply',
    icon: BookOpen,
    prompt: 'Break down a difficult concept for me in clear, simple steps.',
  },
  {
    label: 'Practice question',
    icon: Tag,
    prompt: 'Give me a worked practice question with step-by-step reasoning.',
  },
  {
    label: 'Study tip',
    icon: Flame,
    prompt: 'Give me a practical study plan and memory tip for my subjects today.',
  },
];

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function ChatWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTopicId = searchParams.get('topicId') ?? undefined;
  const initialTopicTitle = searchParams.get('title') ?? undefined;

  const [activeTopicId, setActiveTopicId] = useState<string | undefined>(initialTopicId);
  const [activeTopicTitle, setActiveTopicTitle] = useState<string | undefined>(initialTopicTitle);
  const [activeSubject, setActiveSubject] = useState<string | undefined>(undefined);

  // Desktop starts open, mobile starts collapsed
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [topicMenuOpen, setTopicMenuOpen] = useState<boolean>(false);
  const [showQuizResults, setShowQuizResults] = useState<boolean>(false);
  const topicMenuRef = useRef<HTMLDivElement>(null);

  const recallCount = useRecallCount();

  // Live student & topic context (never hardcoded)
  const [displayName, setDisplayName] = useState<string>(() => {
    const p = getStudentProfile();
    const cached = getCachedHomeData();
    return p?.name || cached?.student_name || '';
  });
  const [userSub, setUserSub] = useState<string>('');
  const [recentTopics, setRecentTopics] = useState<RecentTopic[]>(() => {
    return getCachedHomeData()?.recent_topics ?? [];
  });

  useEffect(() => {
    let active = true;
    const loadContext = async () => {
      const p = getStudentProfile();
      const [me, home] = await Promise.all([
        getMe().catch(() => null),
        getHomeData().catch(() => getCachedHomeData()),
      ]);
      if (!active) return;

      const apiName = me?.name && me.name !== 'Student' ? me.name : '';
      const homeName = home?.student_name && home.student_name !== 'Student' ? home.student_name : '';
      const finalName = apiName || homeName || p?.name || me?.username || '';
      setDisplayName(finalName);

      const roleLabel =
        me?.role === 'student_individual' ? 'Independent learner' : home?.school_name || '';
      setUserSub([p?.class_level, roleLabel].filter(Boolean).join(' · '));

      if (home?.recent_topics) {
        setRecentTopics(home.recent_topics);
        if (initialTopicId) {
          const match = home.recent_topics.find((t) => t.topic_id === initialTopicId);
          if (match) {
            if (!initialTopicTitle) setActiveTopicTitle(match.topic_title);
            setActiveSubject(match.subject);
          }
        }
      }
    };

    void loadContext();
    return () => {
      active = false;
    };
  }, [initialTopicId, initialTopicTitle]);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (topicMenuRef.current && !topicMenuRef.current.contains(e.target as Node)) {
        setTopicMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const {
    messages,
    inputMessage,
    setInputMessage,
    isLoading,
    confirmingClear,
    isClearing,
    quizScore,
    quizOutcomes,
    recordQuizOutcome,
    resetQuiz,
    handleClearClick,
    submitMessage,
    handleSubmit,
    scrollContainerRef,
    messagesEndRef,
    showJumpToBottom,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    jumpToBottom,
    followIfPinned,
  } = useTopicChat({ topicId: activeTopicId });

  const quizNumberByMessageIndex = useMemo(() => {
    const map = new Map<number, number>();
    let count = 0;
    messages.forEach((m, idx) => {
      if (m.role === 'assistant' && m.content.includes('[QUIZ]')) {
        count += 1;
        map.set(idx, count);
      }
    });
    return map;
  }, [messages]);

  const followUpSuggestions =
    !isLoading && messages.length > 0
      ? getFollowUpSuggestions(messages, activeTopicTitle || 'this topic')
      : [];

  const selectThread = (topic?: RecentTopic) => {
    setActiveTopicId(topic?.topic_id);
    setActiveTopicTitle(topic?.topic_title);
    setActiveSubject(topic?.subject);
    setShowQuizResults(false);
    setTopicMenuOpen(false);
    setMobileDrawerOpen(false);
    if (topic) {
      router.replace(
        `/student/chat?topicId=${encodeURIComponent(topic.topic_id)}&title=${encodeURIComponent(topic.topic_title)}`,
      );
    } else {
      router.replace('/student/chat');
    }
  };

  const handleNewChat = () => {
    setShowQuizResults(false);
    if (activeTopicId) {
      selectThread(undefined);
    } else if (messages.length > 0) {
      handleClearClick();
    }
  };

  const initial = displayName ? displayName[0].toUpperCase() : '';
  const greeting = getGreeting();

  const contextLabel = activeTopicTitle
    ? activeSubject
      ? `${activeSubject} · ${activeTopicTitle}`
      : activeTopicTitle
    : 'General study tutor';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-card">
      {/* Sidebar brand header */}
      <div className="flex items-center justify-between px-5 pt-6 pb-4">
        <Link href="/student" aria-label="Recall Home" className="inline-flex items-center">
          <RecallLogo variant="dark" className="h-[22px] w-auto" />
        </Link>
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <PanelLeftClose size={16} strokeWidth={1.8} />
        </button>
      </div>

      {/* Primary Recall navigation links */}
      <nav className="px-3 space-y-0.5" aria-label="Recall navigation">
        <Link
          href="/student"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <House size={16} strokeWidth={1.8} />
          <span>Home</span>
        </Link>
        <Link
          href="/student/learn"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <BookOpen size={16} strokeWidth={1.8} />
          <span>Subjects</span>
        </Link>
        <Link
          href="/student/review"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <RefreshCw size={16} strokeWidth={1.8} />
          <span>Review</span>
          {recallCount > 0 && (
            <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1.5 text-[10px] font-bold text-white tabular-nums">
              {recallCount > 9 ? '9+' : recallCount}
            </span>
          )}
        </Link>
        <Link
          href="/student/progress"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <Activity size={16} strokeWidth={1.8} />
          <span>Progress</span>
        </Link>
        <Link
          href="/student/settings"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold text-muted hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <Settings size={16} strokeWidth={1.8} />
          <span>Settings</span>
        </Link>
      </nav>

      <div className="my-3 mx-3 border-t border-border/80" />

      {/* Active Zikora item + live study threads */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-3">
        <button
          type="button"
          onClick={() => selectThread(undefined)}
          className="flex w-full items-center gap-3 rounded-[10px] bg-brand-tint px-3 py-2.5 text-left text-[13.5px] font-semibold text-brand transition-colors"
        >
          <Sparkles size={16} strokeWidth={2} className="flex-shrink-0" />
          <span className="truncate">Ask Zikora</span>
        </button>

        <div>
          <p className="px-3 mb-1.5 text-[11px] font-semibold text-faint">
            Recent topics
          </p>
          {recentTopics.length > 0 ? (
            <div className="space-y-0.5">
              {recentTopics.map((topic) => {
                const isSelected = activeTopicId === topic.topic_id;
                return (
                  <button
                    key={topic.topic_id}
                    type="button"
                    onClick={() => selectThread(topic)}
                    className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] transition-colors ${
                      isSelected
                        ? 'bg-bg-2 font-semibold text-ink'
                        : 'text-muted hover:bg-bg-2/70 hover:text-ink font-medium'
                    }`}
                  >
                    <MessageSquare size={13} strokeWidth={1.8} className="flex-shrink-0 opacity-70" />
                    <span className="min-w-0 flex-1 truncate">{topic.topic_title}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-3 text-[12px] text-faint leading-relaxed">
              Study any subject topic to open a dedicated chat thread here.
            </p>
          )}
        </div>
      </div>

      {/* Bottom student card */}
      <div className="border-t border-border px-4 py-3.5">
        <Link
          href="/student/settings"
          className="flex items-center gap-2.5 rounded-xl p-1.5 -m-1.5 hover:bg-bg-0 transition-colors"
        >
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-ink text-on-ink text-[13px] font-bold select-none">
            {initial || '·'}
          </div>
          <div className="min-w-0 flex-1">
            {displayName ? (
              <>
                <p className="truncate text-[13px] font-bold text-ink leading-tight">{displayName}</p>
                {userSub && (
                  <p className="truncate text-[11px] text-faint leading-tight mt-0.5">{userSub}</p>
                )}
              </>
            ) : (
              <p className="text-[12px] text-muted">Account settings</p>
            )}
          </div>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-bg-0">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden md:block flex-shrink-0 border-r border-border bg-card transition-[width] duration-200 ease-out overflow-hidden ${
          sidebarOpen ? 'w-[248px]' : 'w-0 border-r-0'
        }`}
      >
        <div className="h-full w-[248px]">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden bg-black/45 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="h-full w-[272px] max-w-[82vw] border-r border-border bg-card shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main chat canvas */}
      <div className="flex flex-1 min-w-0 flex-col bg-bg-0 relative">
        {/* Top bar */}
        <header className="flex h-[60px] shrink-0 items-center justify-between gap-3 px-4 md:px-6 bg-bg-0/90 backdrop-blur-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open sidebar"
                title="Open sidebar"
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-muted hover:text-ink hover:bg-bg-2 transition-colors"
              >
                <PanelLeftOpen size={16} strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="flex md:hidden h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-muted hover:text-ink"
            >
              <PanelLeftOpen size={16} strokeWidth={1.8} />
            </button>

            {/* Topic context selector pill */}
            <div ref={topicMenuRef} className="relative min-w-0">
              <button
                type="button"
                onClick={() => setTopicMenuOpen((o) => !o)}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-bg-2/70 hover:bg-bg-2 px-3.5 py-1.5 min-w-0 max-w-[260px] sm:max-w-[360px] transition-colors"
              >
                <ZikoraLogo size={17} className="text-ink flex-shrink-0" />
                <span className="truncate text-[13px] font-medium text-ink">
                  {contextLabel}
                </span>
                {quizScore.total > 0 && (
                  <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[10.5px] font-bold text-brand flex-shrink-0">
                    {quizScore.correct}/{quizScore.total}
                  </span>
                )}
                <ChevronDown size={14} className="text-muted flex-shrink-0" />
              </button>

              {topicMenuOpen && (
                <div className="absolute left-0 top-full mt-2 w-72 max-h-80 overflow-y-auto rounded-2xl border border-border bg-card p-1.5 shadow-xl z-40">
                  <button
                    type="button"
                    onClick={() => selectThread(undefined)}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition-colors ${
                      !activeTopicId
                        ? 'bg-brand-tint font-semibold text-brand'
                        : 'text-ink hover:bg-bg-2'
                    }`}
                  >
                    <Sparkles size={14} strokeWidth={2} />
                    <span>General study tutor</span>
                  </button>

                  {recentTopics.length > 0 && (
                    <>
                      <p className="px-3 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-faint">
                        Switch topic
                      </p>
                      {recentTopics.map((topic) => (
                        <button
                          key={topic.topic_id}
                          type="button"
                          onClick={() => selectThread(topic)}
                          className={`flex w-full flex-col rounded-xl px-3 py-2 text-left transition-colors ${
                            activeTopicId === topic.topic_id
                              ? 'bg-brand-tint text-brand'
                              : 'text-ink hover:bg-bg-2'
                          }`}
                        >
                          <span className="truncate text-[13px] font-medium">{topic.topic_title}</span>
                          <span className="text-[11px] text-muted">{topic.subject}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            {messages.length > 0 && confirmingClear ? (
              <button
                type="button"
                onClick={handleClearClick}
                disabled={isClearing}
                className="inline-flex items-center gap-1.5 rounded-full bg-danger-bg px-4 py-2 text-[12.5px] font-bold text-danger hover:bg-danger/15 transition-colors disabled:opacity-50"
              >
                <Trash2 size={14} strokeWidth={2} />
                <span>Confirm clear?</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-on-ink hover:opacity-90 active:scale-[0.98] transition-all shadow-2xs"
              >
                <Plus size={14} strokeWidth={2.5} />
                <span>New chat</span>
              </button>
            )}

            <Link
              href="/student/settings"
              aria-label="Account settings"
              className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-border bg-bg-2 text-[12.5px] font-bold text-ink hover:bg-bg-3 transition-colors"
            >
              {initial || '·'}
            </Link>
          </div>
        </header>

        {/* Conversation body OR centered empty workspace */}
        {messages.length === 0 ? (
          <main className="flex flex-1 flex-col items-center justify-center px-4 sm:px-6 pb-12 overflow-y-auto">
            <div className="w-full max-w-[640px] flex flex-col items-center text-center">
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-card shadow-2xs">
                <ZikoraLogo size={26} className="text-ink" />
              </div>

              <h1 className="text-[28px] sm:text-[32px] font-bold text-ink tracking-tight leading-tight">
                {greeting}
                {displayName ? `, ${displayName}` : ''}
              </h1>
              <p className="mt-1 text-[22px] sm:text-[28px] font-bold tracking-tight leading-snug text-ink">
                What would you like to work on?
              </p>

              {/* Centered composer card */}
              <form
                onSubmit={handleSubmit}
                className="mt-8 w-full rounded-3xl border border-border bg-card p-4 shadow-xs focus-within:border-ink/35 focus-within:ring-2 focus-within:ring-ink/5 transition-all text-left"
              >
                <div className="flex items-start gap-2.5 px-1 py-1.5">
                  <Sparkles size={16} strokeWidth={2} className="text-brand flex-shrink-0 mt-1" />
                  <input
                    type="text"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    disabled={isLoading}
                    placeholder={
                      activeTopicTitle
                        ? `Ask Zikora anything about ${activeTopicTitle}`
                        : 'Ask Zikora anything about this topic'
                    }
                    className="w-full bg-transparent text-[15px] text-ink placeholder:text-faint focus:outline-none disabled:opacity-50"
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WORKSPACE_QUICK_PILLS.map((pill) => {
                      const PillIcon = pill.icon;
                      return (
                        <button
                          key={pill.label}
                          type="button"
                          onClick={() => void submitMessage(pill.prompt)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-0 px-3 py-1.5 text-[12.5px] font-medium text-ink-2 hover:bg-bg-2 hover:text-ink active:scale-[0.98] transition-all"
                        >
                          <PillIcon size={13} strokeWidth={1.9} className="text-muted" />
                          <span>{pill.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || !inputMessage.trim()}
                    aria-label="Send message"
                    className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-ink text-on-ink hover:opacity-90 disabled:bg-bg-2 disabled:text-faint transition-all active:scale-95"
                  >
                    <ArrowUp size={16} strokeWidth={2.5} />
                  </button>
                </div>
              </form>
            </div>
          </main>
        ) : (
          <>
            <main
              ref={scrollContainerRef}
              onScroll={handleScroll}
              onWheel={handleWheel}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              className="flex-1 overflow-y-auto overscroll-contain touch-pan-y py-6"
            >
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 sm:px-6">
                {messages.map((msg, index) => {
                  const isLast = index === messages.length - 1;
                  const isLastAssistant = isLast && msg.role === 'assistant';
                  return (
                    <div key={index} className="space-y-3">
                      <ChatMessageItem
                        message={msg}
                        isStreaming={isLastAssistant && isLoading}
                        interactiveDisabled={isLoading || !isLast}
                        questionNumber={quizNumberByMessageIndex.get(index)}
                        onStreamAdvance={followIfPinned}
                        onSelectOption={(reply) => void submitMessage(reply)}
                        onScored={recordQuizOutcome}
                      />

                      {isLast &&
                        msg.role === 'assistant' &&
                        !isLoading &&
                        (followUpSuggestions.length > 0 || quizOutcomes.length >= 2) && (
                          <div className="flex flex-wrap items-start gap-2 pt-1">
                            {quizOutcomes.length >= 2 && !showQuizResults && (
                              <button
                                type="button"
                                onClick={() => setShowQuizResults(true)}
                                className="rounded-full border border-brand/30 bg-brand-tint px-3.5 py-2 text-[13px] font-semibold text-brand hover:opacity-90 active:scale-[0.98] transition-all"
                              >
                                View quiz summary ({quizScore.correct}/{quizScore.total})
                              </button>
                            )}
                            {followUpSuggestions.map((suggestion) => (
                              <button
                                key={suggestion}
                                type="button"
                                onClick={() => void submitMessage(suggestion)}
                                className="rounded-full border border-border bg-card px-3.5 py-2 text-[13px] font-medium text-ink shadow-2xs hover:bg-bg-2 active:scale-[0.98] transition-all text-left"
                              >
                                {suggestion}
                              </button>
                            ))}
                          </div>
                        )}
                    </div>
                  );
                })}

                {showQuizResults && quizOutcomes.length > 0 && (
                  <QuizResultsCard
                    outcomes={quizOutcomes}
                    onReviewMissed={(missedQuestions) => {
                      setShowQuizResults(false);
                      void submitMessage(
                        `Help me review the question(s) I missed: ${missedQuestions.join('; ')}`,
                      );
                    }}
                    onNewQuiz={() => {
                      setShowQuizResults(false);
                      resetQuiz();
                      void submitMessage(
                        'Start a fresh quiz with one multiple-choice question (A, B, C, D) in [QUIZ] format.',
                      );
                    }}
                    onBackToTopic={
                      activeTopicId
                        ? () => router.push(`/student/learn/${activeTopicId}`)
                        : () => setShowQuizResults(false)
                    }
                  />
                )}

                <div ref={messagesEndRef} />
              </div>
            </main>

            {showJumpToBottom && (
              <button
                type="button"
                onClick={jumpToBottom}
                aria-label="Jump to bottom"
                className="absolute bottom-[94px] left-1/2 z-20 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card text-ink shadow-md hover:bg-bg-2 active:scale-95 transition-all"
              >
                <ArrowDown size={16} strokeWidth={2.2} />
              </button>
            )}

            <form
              onSubmit={handleSubmit}
              className="shrink-0 border-t border-border bg-bg-0/95 backdrop-blur-sm px-4 sm:px-6 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)]"
            >
              <div className="mx-auto flex max-w-3xl items-center gap-2.5 rounded-full border border-border-2 bg-card px-4 py-2 min-h-[48px] shadow-2xs focus-within:border-ink/40 focus-within:ring-2 focus-within:ring-ink/5 transition-all">
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  disabled={isLoading}
                  placeholder="Ask Zikora"
                  className="flex-1 min-w-0 bg-transparent text-[15px] leading-normal placeholder:text-faint focus:outline-none text-ink disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={isLoading || !inputMessage.trim()}
                  aria-label="Send message"
                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-ink text-on-ink hover:opacity-90 disabled:bg-bg-2 disabled:text-faint transition-all active:scale-95"
                >
                  <ArrowUp size={15} strokeWidth={2.5} />
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={null}>
      <ChatWorkspaceInner />
    </Suspense>
  );
}
