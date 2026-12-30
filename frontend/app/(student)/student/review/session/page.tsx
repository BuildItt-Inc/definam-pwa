'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Sparkles, Zap } from 'lucide-react';
import type { RecallItem } from '@/types/topics';
import { QualityRating } from '@/components/student/QualityRating';
import { submitRecallRating, getHomeData, getCachedHomeData } from '@/lib/api/topics';
import { AnalyticsEvents } from '@/lib/analytics';
import { toast } from '@/lib/toast';

// ── Session page ──────────────────────────────────────────────────────────

export default function RecallSessionPage() {
  const router = useRouter();
  const [queue, setQueue] = useState<RecallItem[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answerRevealed, setAnswerRevealed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [submittingRating, setSubmittingRating] = useState<number | null>(null);
  const [streakDays, setStreakDays] = useState<number | null>(
    () => getCachedHomeData()?.streak_days ?? null,
  );
  const startTime = useRef<number>(Date.now());

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('recall_queue');
      if (!raw) {
        router.replace('/student/review');
        return;
      }
      const parsed = JSON.parse(raw) as RecallItem[];
      if (!Array.isArray(parsed) || parsed.length === 0) {
        router.replace('/student/review');
        return;
      }
      setQueue(parsed);
    } catch {
      router.replace('/student/review');
    }
  }, [router]);

  if (!queue) {
    return (
      <div className="flex min-h-screen flex-col bg-[#14201B] dark:bg-[#0D110F] px-4 pb-6 pt-4">
        <div className="mb-5 flex items-center justify-between">
          <div className="h-5 w-28 animate-pulse rounded bg-white/10" />
          <div className="h-6 w-14 animate-pulse rounded-full bg-white/10" />
        </div>
        <div className="mb-3 h-40 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
        <div className="h-12 animate-pulse rounded-xl bg-white/10" />
      </div>
    );
  }

  const total = queue.length;
  const currentItem = queue[currentIndex];
  const elapsedMinutes = Math.max(1, Math.round((Date.now() - startTime.current) / 60000));

  async function handleRate(rating: number) {
    if (submittingRating !== null) return;
    setSubmittingRating(rating);
    // Submit rating to real backend — this marks the DailyRecallQueue item
    // as completed and advances SM-2 scheduling, which is what the streak query counts.
    try {
      const res = await submitRecallRating(currentItem.topic_id, rating);
      if (typeof res.streak_days === 'number') {
        setStreakDays(res.streak_days);
      }
      AnalyticsEvents.reviewCompleted({ topic_id: currentItem.topic_id, quality: rating, repetitions: 1 });
    } catch {
      // Still advance the UI, but the student should know this rating
      // didn't actually get recorded server-side.
      toast.error('Rating failed to save', 'Your progress on this item may not be up to date.');
    } finally {
      setSubmittingRating(null);
    }

    if (currentIndex < total - 1) {
      setCurrentIndex((i) => i + 1);
      setAnswerRevealed(false);
    } else {
      // Show "All done!" immediately with optimistic/returned streak and refresh in background
      setCompleted(true);
      toast.success('Recall session complete', `${total} ${total === 1 ? 'topic' : 'topics'} reviewed`);
      getHomeData()
        .then((home) => setStreakDays(home.streak_days))
        .catch(() => {});
    }
  }

  // ── SCR-07d · All Done ──────────────────────────────────────────────────
  if (completed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-bg-0 px-5 py-10 text-center">
        <Sparkles size={32} strokeWidth={2} className="mb-3 text-brand" />
        <h1 className="mb-1 text-[24px] font-bold text-ink">All done!</h1>
        <p className="mb-8 text-[15px] text-muted">
          {total} {total === 1 ? 'topic' : 'topics'} reviewed · {elapsedMinutes}{' '}
          {elapsedMinutes === 1 ? 'minute' : 'minutes'}
        </p>

        {/* Streak card */}
        <div className="mb-6 w-full max-w-xs rounded-2xl border border-brand/20 bg-brand/5 px-6 py-5 shadow-sm">
          <p className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted">
            Streak
          </p>
          <div className="flex items-center justify-center gap-2">
            <Zap size={22} strokeWidth={2} className="text-brand-light" />
            <span className="text-[40px] font-black leading-none text-ink">
              {streakDays ?? '-'}
            </span>
          </div>
          <p className="mt-1 text-[13px] font-semibold text-muted">days in a row</p>
        </div>

        {/* Next review hint */}
        <p className="mb-8 w-full max-w-xs text-center text-[14px] leading-relaxed text-muted">
          Your spaced repetition schedule has been updated.
        </p>

        {/* Navigation */}
        <div className="flex w-full max-w-xs flex-col gap-3">
          <button
            onClick={() => router.push('/student/learn')}
            className="btn-primary w-full shadow-brand-sm"
          >
            Learn Something New
          </button>
          <button
            onClick={() => router.push('/student')}
            className="btn-secondary w-full"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // ── SCR-07b/c · Active question ─────────────────────────────────────────
  return (
    <div className="flex min-h-screen flex-col bg-[#14201B] dark:bg-[#0D110F]">
      <div className="mx-auto w-full max-w-xl px-4 pb-6 pt-4 md:pt-10">

        {/* Top bar */}
        <div className="mb-5 flex items-center gap-2">
          {!answerRevealed && (
            <button
              type="button"
              onClick={() => router.push('/student/review')}
              aria-label="Back to Daily Review"
              className="-ml-2 flex h-11 w-11 items-center justify-center text-[15px] font-semibold text-white/60 hover:text-white active:opacity-70"
            >
              <ArrowLeft size={18} strokeWidth={1.5} />
            </button>
          )}
          <p className="flex-1 font-bold text-[15px] text-white">
            Daily Review
          </p>
          <span className="rounded-full bg-white/10 px-3 py-1 text-[13px] text-white/60">
            {currentIndex + 1} / {total}
          </span>
        </div>

        {/* SCR-07b — question card (full) / SCR-07c — collapsed */}
        {!answerRevealed ? (
          /* ── SCR-07b · Question hidden ── */
          <>
            <div className="mb-3 rounded-2xl border border-white/10 bg-white/5 px-5 py-5 text-center">
              <p className="mb-3 text-[12px] font-bold uppercase tracking-wider text-white/60">
                {currentItem.subject} · {currentItem.topic_title}
              </p>
              <p className="font-bold text-[15px] md:text-[17px] leading-snug text-white">
                {currentItem.question}
              </p>
              <p className="mt-4 text-[13px] text-white/60">
                Answer in your head first, then tap Show Answer.
              </p>
            </div>

            <button
              onClick={() => setAnswerRevealed(true)}
              className="w-full rounded-xl border border-white/20 bg-white/10 py-3.5 text-[16px] font-bold text-white active:opacity-70"
            >
              Show Answer
            </button>
          </>
        ) : (
          /* ── SCR-07c · Answer revealed ── */
          <>
            {/* Collapsed question */}
            <div className="mb-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-center">
              <p className="text-[14px] font-semibold leading-snug text-white/70">
                {currentItem.question}
              </p>
            </div>

            {/* Model answer card */}
            <div className="mb-4 rounded-xl bg-card px-4 py-4">
              <p className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted">
                Model Answer
              </p>
              <p className="text-[15px] md:text-[16px] leading-relaxed text-ink">
                {currentItem.model_answer}
              </p>
            </div>

            {/* Rating prompt */}
            <p className="mb-3 text-center text-[13px] font-semibold text-white/70">
              How well did you remember this?
            </p>

            <QualityRating onRate={handleRate} submittingRating={submittingRating} />
          </>
        )}
      </div>
    </div>
  );
}
