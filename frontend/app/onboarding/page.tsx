'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { Check, ArrowLeft, ChevronDown } from 'lucide-react';
import {
  getStudentProfile,
  saveStudentProfile,
  DEFAULT_SUBJECTS,
  type StudentProfile,
} from '@/lib/utils/studentProfile';
import { getMe } from '@/lib/api/auth';
import { ALL_CURRICULUM_SUBJECTS, type CurriculumSubject } from '@/lib/utils/subjects';
import { AnimatedRecallBird, type BirdMood } from '@/components/student/AnimatedRecallBird';
import RecallLogo from '@/components/ui/RecallLogo';

type ClassOption = 'SS1' | 'SS2' | 'SS3' | 'Finished school';
const CLASS_OPTIONS: ClassOption[] = ['SS1', 'SS2', 'SS3', 'Finished school'];
const EXAM_OPTIONS = ['WAEC', 'NECO', 'JAMB', 'School exams'];

const CORE_SUBJECTS = ALL_CURRICULUM_SUBJECTS.filter((s) => s.category === 'core');
const SCIENCE_SUBJECTS = ALL_CURRICULUM_SUBJECTS.filter((s) => s.category === 'science');
const ARTS_AND_COMMERCIAL_SUBJECTS = ALL_CURRICULUM_SUBJECTS.filter(
  (s) => s.category === 'arts' || s.category === 'commercial',
);

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as [number, number, number, number];

const stepCardVariants: Variants = {
  initial: { opacity: 0, y: 18 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: EASE_OUT_EXPO },
  },
  exit: {
    opacity: 0,
    y: -12,
    transition: { duration: 0.16, ease: EASE_OUT_EXPO },
  },
};

export default function OnboardingPage() {
  const router = useRouter();

  // 3 clean steps matching design: 1=About you, 2=Pick your subjects, 3=All set
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [name, setName] = useState('');
  const [selectedClass, setSelectedClass] = useState<ClassOption>('SS3');
  const [selectedTargets, setSelectedTargets] = useState<string[]>(['WAEC', 'NECO', 'JAMB', 'School exams']);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([
    ...DEFAULT_SUBJECTS,
    'Literature in English',
    'Geography',
  ]);
  const [artsExpanded, setArtsExpanded] = useState(false);

  const [birdMood, setBirdMood] = useState<BirdMood>('idle');
  const [birdNodKey, setBirdNodKey] = useState(0);
  const lastWordCountRef = useRef(0);

  // Subtle bird nod as the student enters their name
  useEffect(() => {
    if (step !== 1) return;
    const wc = name.trim().split(/\s+/).filter(Boolean).length;
    if (wc > lastWordCountRef.current) {
      setBirdNodKey((k) => k + 1);
    }
    lastWordCountRef.current = wc;
  }, [name, step]);

  // Load real existing profile or authenticated user name (never hardcoded)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stepParam = new URLSearchParams(window.location.search).get('step');
      if (stepParam === '2') {
        setStep(2);
      }
    }

    const existing = getStudentProfile();
    if (existing) {
      if (existing.name) setName(existing.name);
      if (existing.class_level) setSelectedClass(existing.class_level);
      if (existing.targets && existing.targets.length > 0) setSelectedTargets(existing.targets);
      if (existing.selectedSubjects && existing.selectedSubjects.length > 0) {
        setSelectedSubjects(existing.selectedSubjects);
      }
    } else {
      getMe()
        .then((me) => {
          if (me?.name && me.name !== 'Student') {
            setName((prev) => prev || me.name || '');
          }
        })
        .catch(() => {});
    }
  }, []);

  const goToStep = (next: 1 | 2 | 3) => {
    setStep(next);
    setBirdMood(next === 3 ? 'celebrate' : 'idle');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const toggleTarget = (target: string) => {
    setSelectedTargets((prev) => {
      if (prev.includes(target)) {
        return prev.length > 1 ? prev.filter((x) => x !== target) : prev;
      }
      return [...prev, target];
    });
  };

  const toggleSubject = (subjectName: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(subjectName)
        ? prev.filter((x) => x !== subjectName)
        : [...prev, subjectName],
    );
  };

  const handleStartLearning = () => {
    const profile: StudentProfile = {
      name: name.trim(),
      class_level: selectedClass,
      targets: selectedTargets,
      selectedSubjects,
      completedOnboarding: true,
    };
    saveStudentProfile(profile);
    router.push('/student');
  };

  const artsSelectedCount = ARTS_AND_COMMERCIAL_SUBJECTS.filter((s) =>
    selectedSubjects.includes(s.name),
  ).length;

  return (
    <div className="min-h-screen bg-bg-0 text-ink flex flex-col">
      {/* ── Top Bar ──────────────────────────────────────────────────────── */}
      <header className="w-full px-5 sm:px-8 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-2">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <div className="hidden md:flex items-center">
            <RecallLogo variant="dark" className="h-[22px] w-auto" />
          </div>

          <div className="flex items-center md:hidden min-h-[36px]">
            {step > 1 && (
              <button
                type="button"
                onClick={() => goToStep((step - 1) as 1 | 2)}
                aria-label="Go back"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-ink active:scale-95 transition-transform"
              >
                <ArrowLeft size={16} strokeWidth={2.2} />
              </button>
            )}
          </div>

          <span className="hidden md:inline text-[13px] font-medium text-muted tabular-nums">
            Step {step} of 3
          </span>
        </div>

        {/* 3-segment progress bar */}
        <div className="mx-auto mt-3 md:mt-5 w-full max-w-[680px]">
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map((segment) => (
              <div
                key={segment}
                className={`h-[3px] rounded-full transition-colors duration-300 ${
                  segment <= step ? 'bg-brand' : 'bg-border-2'
                }`}
              />
            ))}
          </div>
          <p className="mt-2 text-[12px] font-medium text-muted md:hidden tabular-nums">
            Step {step} of 3
          </p>
        </div>
      </header>

      {/* ── Main Content Container ───────────────────────────────────────── */}
      <main className="flex-1 px-4 sm:px-6 pt-3 pb-28 md:pb-12 flex flex-col items-center">
        <div className="w-full max-w-[680px]">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.section
                key="step-1"
                variants={stepCardVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="md:rounded-3xl md:border md:border-border md:bg-card md:p-9 md:shadow-xs"
              >
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div>
                    <h1 className="text-[28px] sm:text-[30px] font-bold tracking-tight text-ink leading-tight">
                      Let&apos;s set you up
                    </h1>
                    <p className="mt-1 text-[14.5px] text-muted">
                      One minute. You can change all of this later.
                    </p>
                  </div>
                  <div className="hidden sm:block flex-shrink-0 -mt-1">
                    <AnimatedRecallBird size={44} mood={birdMood} nodKey={birdNodKey} />
                  </div>
                </div>

                {/* Name */}
                <div className="mb-5">
                  <label
                    htmlFor="onboarding-name"
                    className="block text-[13.5px] font-semibold text-ink mb-2"
                  >
                    What should we call you?
                  </label>
                  <input
                    id="onboarding-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && name.trim()) goToStep(2);
                    }}
                    placeholder="e.g. Chisom or Amina"
                    autoComplete="given-name"
                    className="w-full rounded-xl border border-border-2 bg-card px-4 py-3 text-[16px] sm:text-[15px] font-medium text-ink placeholder:text-faint focus:border-ink focus:ring-1 focus:ring-ink/10 focus:outline-none transition-all"
                  />
                </div>

                {/* Class level */}
                <div className="mb-5">
                  <p className="text-[13.5px] font-semibold text-ink mb-2">
                    Which class are you in?
                  </p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    {CLASS_OPTIONS.map((cls) => {
                      const active = selectedClass === cls;
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => setSelectedClass(cls)}
                          className={`min-h-[46px] rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition-all flex items-center justify-center gap-1.5 border ${
                            active
                              ? 'border-ink border-2 bg-card text-ink'
                              : 'border-border-2 bg-card text-ink hover:border-ink/35'
                          }`}
                        >
                          {active && <Check size={14} strokeWidth={2.5} className="flex-shrink-0" />}
                          <span className="truncate">{cls}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Exams */}
                <div className="mb-2 md:mb-8">
                  <p className="text-[13.5px] font-semibold text-ink mb-2.5">
                    What are you preparing for?{' '}
                    <span className="font-normal text-muted">Pick any</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {EXAM_OPTIONS.map((exam) => {
                      const active = selectedTargets.includes(exam);
                      return (
                        <button
                          key={exam}
                          type="button"
                          onClick={() => toggleTarget(exam)}
                          className={`rounded-full px-3.5 py-2 text-[13px] font-semibold border transition-all inline-flex items-center gap-1.5 ${
                            active
                              ? 'border-brand/25 bg-brand-tint text-brand'
                              : 'border-border-2 bg-card text-muted hover:text-ink'
                          }`}
                        >
                          {active && <Check size={13} strokeWidth={2.6} />}
                          <span>{exam}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Desktop Continue CTA */}
                <div className="hidden md:flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    disabled={!name.trim()}
                    className="rounded-full bg-ink text-on-ink px-7 py-3 text-[14.5px] font-semibold hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Continue
                  </button>
                </div>

                {/* Mobile Sticky Continue CTA */}
                <div className="md:hidden fixed bottom-0 inset-x-0 bg-bg-0/95 backdrop-blur-sm border-t border-border/60 px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] z-30">
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    disabled={!name.trim()}
                    className="w-full min-h-[50px] rounded-full bg-ink text-on-ink text-[15px] font-semibold active:scale-[0.99] transition-all disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Continue
                  </button>
                </div>
              </motion.section>
            )}

            {step === 2 && (
              <motion.section
                key="step-2"
                variants={stepCardVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="md:rounded-3xl md:border md:border-border md:bg-card md:p-9 md:shadow-xs"
              >
                <h1 className="text-[28px] sm:text-[30px] font-bold tracking-tight text-ink leading-tight">
                  Pick your subjects
                </h1>
                <p className="mt-1 text-[14px] text-muted mb-6">
                  Choose the ones you are writing. WAEC candidates usually write 8 or 9.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-7 items-start">
                  {/* Left column: Everyone writes + Arts & Social Sciences collapsible */}
                  <div className="space-y-5">
                    <div>
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
                        Everyone writes
                      </p>
                      <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
                        {CORE_SUBJECTS.map((subj) => (
                          <SubjectCheckRow
                            key={subj.id}
                            item={subj}
                            selected={selectedSubjects.includes(subj.name)}
                            onToggle={() => toggleSubject(subj.name)}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-border bg-card">
                      <button
                        type="button"
                        onClick={() => setArtsExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-bg-0 transition-colors"
                      >
                        <div>
                          <p className="text-[14px] font-semibold text-ink">
                            Arts and social sciences
                          </p>
                          <p className="text-[12px] text-muted mt-0.5 tabular-nums">
                            {artsSelectedCount} selected
                          </p>
                        </div>
                        <ChevronDown
                          size={18}
                          className={`text-muted transition-transform duration-200 ${
                            artsExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {artsExpanded && (
                        <div className="border-t border-border divide-y divide-border">
                          {ARTS_AND_COMMERCIAL_SUBJECTS.map((subj) => (
                            <SubjectCheckRow
                              key={subj.id}
                              item={subj}
                              selected={selectedSubjects.includes(subj.name)}
                              onToggle={() => toggleSubject(subj.name)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right column: Sciences */}
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
                      Sciences
                    </p>
                    <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
                      {SCIENCE_SUBJECTS.map((subj) => (
                        <SubjectCheckRow
                          key={subj.id}
                          item={subj}
                          selected={selectedSubjects.includes(subj.name)}
                          onToggle={() => toggleSubject(subj.name)}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Desktop Footer */}
                <div className="hidden md:flex items-center justify-between pt-7 mt-7 border-t border-border/70">
                  <div className="flex items-center gap-6">
                    <span className="text-[13.5px] font-semibold text-ink tabular-nums">
                      {selectedSubjects.length} subjects selected
                    </span>
                    <button
                      type="button"
                      onClick={() => goToStep(1)}
                      className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
                    >
                      <ArrowLeft size={14} strokeWidth={2} />
                      <span>Back</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    disabled={selectedSubjects.length === 0}
                    className="rounded-full bg-ink text-on-ink px-7 py-3 text-[14.5px] font-semibold hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Continue
                  </button>
                </div>

                {/* Mobile Sticky Footer */}
                <div className="md:hidden fixed bottom-0 inset-x-0 bg-card/95 backdrop-blur-md border-t border-border px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] z-30">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[17px] font-bold text-ink leading-none tabular-nums">
                        {selectedSubjects.length}
                      </p>
                      <p className="text-[11.5px] text-muted mt-0.5">subjects selected</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(3)}
                      disabled={selectedSubjects.length === 0}
                      className="flex-1 max-w-[220px] min-h-[48px] rounded-full bg-ink text-on-ink text-[15px] font-semibold active:scale-[0.99] transition-all disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              </motion.section>
            )}

            {step === 3 && (
              <motion.section
                key="step-3"
                variants={stepCardVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="md:rounded-3xl md:border md:border-border md:bg-card md:p-9 md:shadow-xs"
              >
                <div className="mb-5 flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand ring-8 ring-brand/10 text-white">
                    <Check size={22} strokeWidth={2.8} />
                  </div>
                  <div className="hidden sm:block">
                    <AnimatedRecallBird size={44} mood="celebrate" />
                  </div>
                </div>

                <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight text-ink leading-tight">
                  You&apos;re all set{name.trim() ? `, ${name.trim()}` : ''}!
                </h1>
                <p className="mt-1 text-[14.5px] text-muted mb-6">
                  Your curriculum is ready for your class and subjects.
                </p>

                {/* Summary card */}
                <div className="rounded-2xl border border-border bg-bg-0/60 dark:bg-bg-2/60 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-8">
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted mb-1">
                        Class
                      </p>
                      <p className="text-[16px] font-bold text-ink">{selectedClass}</p>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted mb-1.5">
                        Target exams
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedTargets.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-bg-2 dark:bg-card border border-border px-3 py-1 text-[12px] font-medium text-ink"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-border pt-4">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted mb-2">
                      Your subjects ·{' '}
                      <span className="text-brand">{selectedSubjects.length}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedSubjects.map((subj) => (
                        <span
                          key={subj}
                          className="rounded-full bg-bg-2 dark:bg-card border border-border px-3 py-1 text-[12.5px] font-medium text-ink"
                        >
                          {subj}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-[12.5px] text-muted leading-relaxed">
                  Only these subjects appear on your Home. You can change them any time in Settings.
                </p>

                {/* Desktop Footer */}
                <div className="hidden md:flex items-center justify-between pt-6 mt-4">
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
                  >
                    <ArrowLeft size={14} strokeWidth={2} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartLearning}
                    className="rounded-full bg-ink text-on-ink px-7 py-3 text-[14.5px] font-semibold hover:opacity-90 active:scale-[0.98] transition-all"
                  >
                    Start learning
                  </button>
                </div>

                {/* Mobile Sticky CTA */}
                <div className="md:hidden fixed bottom-0 inset-x-0 bg-bg-0/95 backdrop-blur-sm border-t border-border/60 px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] z-30">
                  <button
                    type="button"
                    onClick={handleStartLearning}
                    className="w-full min-h-[50px] rounded-full bg-ink text-on-ink text-[15px] font-semibold active:scale-[0.99] transition-all"
                  >
                    Start learning
                  </button>
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function SubjectCheckRow({
  item,
  selected,
  onToggle,
}: {
  item: CurriculumSubject;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-bg-0 active:bg-bg-2 transition-colors"
    >
      <span className="text-[14.5px] font-medium text-ink leading-snug">{item.name}</span>
      <span
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full transition-colors ${
          selected
            ? 'bg-brand text-white'
            : 'border-2 border-border-2 bg-transparent'
        }`}
      >
        {selected && <Check size={12} strokeWidth={3} />}
      </span>
    </button>
  );
}
