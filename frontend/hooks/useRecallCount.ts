'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getCachedRecallQueue, getRecallQueue } from '@/lib/api/topics';
import { filterTopicsByProfile, getStudentProfile } from '@/lib/utils/studentProfile';
import type { RecallItem } from '@/types/topics';

/**
 * Tracks the student's live due-review count across BottomNav and DesktopSidebar.
 * Syncs from `/api/v1/recall/queue` (profile-filtered) and `recallQueueUpdated` events.
 */
export function useRecallCount(initialCount?: number): number {
  const [recallCount, setRecallCount] = useState<number>(initialCount ?? 0);

  const latestQueueRef = useRef<RecallItem[] | null>(null);

  const syncFilteredCount = useCallback((items: RecallItem[]) => {
    latestQueueRef.current = items;
    const profile = getStudentProfile();
    setRecallCount(filterTopicsByProfile(items, profile).length);
  }, []);

  useEffect(() => {
    let active = true;

    const cached = getCachedRecallQueue();
    if (cached) {
      syncFilteredCount(cached);
    }

    const refresh = () => {
      getRecallQueue()
        .then((items) => {
          if (active && Array.isArray(items)) {
            syncFilteredCount(items);
          }
        })
        .catch(() => {
          // Ignore silent background nav fetch failures
        });
    };

    refresh();

    // The nav stays mounted for the whole session, so without this the badge only updates when the
    // student opens Review. Re-check when the app comes back to the foreground (e.g. after tapping a
    // reminder) and every 5 minutes while it is open. getRecallQueue de-duplicates concurrent calls.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', refresh);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 5 * 60 * 1000);

    const handleQueueUpdate = (e: CustomEvent<number>) => {
      if (typeof e.detail === 'number') {
        setRecallCount(e.detail);
      }
      const cached = getCachedRecallQueue();
      if (cached) {
        latestQueueRef.current = cached;
      }
    };

    const handleProfileUpdate = () => {
      const source = latestQueueRef.current ?? getCachedRecallQueue();
      if (source) {
        syncFilteredCount(source);
      }
    };

    window.addEventListener('recallQueueUpdated', handleQueueUpdate as EventListener);
    window.addEventListener('studentProfileUpdated', handleProfileUpdate as EventListener);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', refresh);
      window.clearInterval(interval);
      window.removeEventListener('recallQueueUpdated', handleQueueUpdate as EventListener);
      window.removeEventListener('studentProfileUpdated', handleProfileUpdate as EventListener);
    };
  }, [syncFilteredCount]);

  return recallCount;
}
