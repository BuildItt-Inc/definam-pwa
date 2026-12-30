'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Search,
  Check,
  BookOpen,
} from 'lucide-react';
import {
  ALL_CURRICULUM_SUBJECTS,
  type CurriculumSubject,
  type SubjectCategory,
} from '@/lib/utils/subjects';
import {
  getStudentProfile,
  saveStudentProfile,
  isSubjectSelected,
  DEFAULT_SUBJECTS,
  type StudentProfile,
} from '@/lib/utils/studentProfile';
import { getSubjects, getCachedSubjects } from '@/lib/api/topics';
import type { Subject } from '@/types/topics';
import { toast } from '@/lib/toast';

const CATEGORY_SECTIONS: { id: SubjectCategory; label: string; column: 'left' | 'right' }[] = [
  { id: 'core', label: 'Core', column: 'left' },
  { id: 'science', label: 'Sciences', column: 'left' },
  { id: 'arts', label: 'Arts and humanities', column: 'right' },
  { id: 'commercial', label: 'Commercial & vocational', column: 'right' },
];

export default function ManageSubjectsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [backendSubjects, setBackendSubjects] = useState<Subject[] | null>(() => getCachedSubjects());
  const [query, setQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Load profile and live curriculum chapter counts on mount
  useEffect(() => {
    const existing = getStudentProfile();
    if (existing) {
      setProfile(existing);
      setSelectedSubjects(
        existing.selectedSubjects && existing.selectedSubjects.length > 0
          ? existing.selectedSubjects
          : DEFAULT_SUBJECTS,
      );
    } else {
      setSelectedSubjects(DEFAULT_SUBJECTS);
    }

    getSubjects()
      .then(setBackendSubjects)
      .catch(() => {});
  }, []);

  const chapterCountByName = useMemo(() => {
    const map = new Map<string, number>();
    if (!backendSubjects) return map;
    for (const s of backendSubjects) {
      map.set(s.name.toLowerCase().trim(), s.chapter_count);
    }
    return map;
  }, [backendSubjects]);

  const updateSubjects = (newSubjects: string[]) => {
    setSelectedSubjects(newSubjects);
    const base: StudentProfile = profile
      ? { ...profile, selectedSubjects: newSubjects }
      : {
          name: '',
          class_level: 'SS3',
          targets: ['WAEC', 'School exams'],
          selectedSubjects: newSubjects,
          completedOnboarding: true,
        };
    setProfile(base);
    saveStudentProfile(base);
  };

  const handleToggle = (subject: CurriculumSubject) => {
    const isSelected = isSubjectSelected(subject.name, selectedSubjects);

    if (isSelected) {
      if (selectedSubjects.length <= 1) {
        toast.error('You need at least one subject selected to study.');
        return;
      }
      const updated = selectedSubjects.filter(
        (s) => s.toLowerCase().trim() !== subject.name.toLowerCase().trim(),
      );
      updateSubjects(updated);
      toast.info(`Removed ${subject.name}`);
    } else {
      const updated = [...selectedSubjects, subject.name];
      updateSubjects(updated);
      toast.success(`Added ${subject.name}`);
    }
  };

  const handleResetDefaults = () => {
    updateSubjects([...DEFAULT_SUBJECTS]);
    toast.success('Reset to default subjects');
  };

  const handleSelectAll = () => {
    updateSubjects(ALL_CURRICULUM_SUBJECTS.map((s) => s.name));
    toast.success(`All ${ALL_CURRICULUM_SUBJECTS.length} subjects selected`);
  };

  const filteredByCategory = useMemo(() => {
    const q = query.toLowerCase().trim();
    const matches = ALL_CURRICULUM_SUBJECTS.filter((subject) => {
      if (!q) return true;
      return (
        subject.name.toLowerCase().includes(q) ||
        subject.categoryLabel.toLowerCase().includes(q) ||
        subject.badge.toLowerCase().includes(q)
      );
    });

    return CATEGORY_SECTIONS.map((sec) => ({
      ...sec,
      items: matches.filter((s) => s.category === sec.id),
    })).filter((sec) => sec.items.length > 0);
  }, [query]);

  const leftSections = filteredByCategory.filter((s) => s.column === 'left');
  const rightSections = filteredByCategory.filter((s) => s.column === 'right');

  const activeCount = selectedSubjects.length;
  const totalCount = ALL_CURRICULUM_SUBJECTS.length;

  const handleDone = () => {
    setIsSaving(true);
    toast.success('Subjects saved');
    setTimeout(() => {
      if (typeof window !== 'undefined' && window.history.length > 1) {
        router.back();
      } else {
        router.push('/student');
      }
    }, 150);
  };

  const renderSection = (section: (typeof filteredByCategory)[number]) => (
    <div key={section.id}>
      <p className="mb-2 text-[12px] font-semibold text-muted">{section.label}</p>
      <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
        {section.items.map((subject) => {
          const isSelected = isSubjectSelected(subject.name, selectedSubjects);
          const chapters = chapterCountByName.get(subject.name.toLowerCase().trim());

          return (
            <button
              key={subject.id}
              type="button"
              onClick={() => handleToggle(subject)}
              aria-pressed={isSelected}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-bg-0 active:bg-bg-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-semibold text-ink leading-snug">
                  {subject.name}
                </p>
                <p className="mt-0.5 text-[12px] text-muted">
                  {typeof chapters === 'number'
                    ? `${chapters} ${chapters === 1 ? 'chapter' : 'chapters'}`
                    : subject.categoryLabel}
                </p>
              </div>
              <span
                className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full transition-colors ${
                  isSelected
                    ? 'bg-brand text-white'
                    : 'border-2 border-border-2 bg-transparent'
                }`}
              >
                {isSelected && <Check size={13} strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="page-with-nav min-h-screen bg-bg-0 text-ink page-enter pb-32 md:pb-12">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+14px)] md:pt-7">
        {/* Top back navigation */}
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.length > 1) router.back();
              else router.push('/student/settings');
            }}
            aria-label="Go back"
            className="md:hidden flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-ink active:scale-95 transition-transform"
          >
            <ArrowLeft size={16} strokeWidth={2.2} />
          </button>

          <Link
            href="/student/settings"
            className="hidden md:inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink transition-colors"
          >
            <ArrowLeft size={14} strokeWidth={2} />
            <span>Settings</span>
          </Link>
        </div>

        {/* Heading + Desktop Done button */}
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[26px] md:text-[30px] font-bold tracking-tight text-ink leading-tight">
              Manage subjects
            </h1>
            <p className="mt-0.5 text-[13.5px] text-muted tabular-nums">
              {activeCount} of {totalCount} subjects are on your dashboard.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDone}
            disabled={isSaving}
            className="hidden md:inline-flex items-center justify-center rounded-full bg-ink px-6 py-2.5 text-[13.5px] font-semibold text-on-ink hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-60"
          >
            Done
          </button>
        </div>

        {/* Search bar */}
        <div className="mb-6">
          <label className="flex w-full md:max-w-md items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 focus-within:border-ink/40 transition-colors">
            <Search size={16} strokeWidth={1.8} className="text-muted flex-shrink-0" />
            <input
              type="search"
              placeholder={`Search all ${totalCount} subjects`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full min-w-0 bg-transparent text-[14.5px] text-ink placeholder:text-faint focus:outline-none"
            />
          </label>
        </div>

        {/* Grouped Subject Sections */}
        {filteredByCategory.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card py-14 text-center px-6">
            <BookOpen size={30} className="text-faint mb-2.5" strokeWidth={1.5} />
            <p className="text-[15px] font-semibold text-ink">No subjects match &quot;{query}&quot;</p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-3 text-[13px] font-semibold text-brand hover:underline"
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-start">
            <div className="space-y-6">
              {leftSections.map(renderSection)}
            </div>

            <div className="space-y-6">
              {rightSections.map(renderSection)}

              {/* Quick selection actions */}
              <div className="flex items-center justify-center lg:justify-start gap-6 pt-1">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-[13.5px] font-semibold text-brand hover:underline"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="text-[13.5px] font-medium text-muted hover:text-ink transition-colors"
                >
                  Reset to defaults
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Pill Done Bar */}
      <div className="md:hidden fixed bottom-[calc(58px+env(safe-area-inset-bottom,0px))] inset-x-0 z-30 bg-bg-0/95 backdrop-blur-sm border-t border-border/60 pl-4 pr-[84px] py-3">
        <button
          type="button"
          onClick={handleDone}
          disabled={isSaving}
          className="w-full min-h-[48px] rounded-full bg-ink text-on-ink text-[15px] font-semibold active:scale-[0.99] transition-all disabled:opacity-60"
        >
          Done
        </button>
      </div>
    </div>
  );
}
