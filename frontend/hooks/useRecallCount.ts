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

    getRecallQueue()
      .then((items) => {
        if (active && Array.isArray(items)) {
          syncFilteredCount(items);
        }
      })
      .catch(() => {
        // Ignore silent background nav fetch failures
      });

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
      window.removeEventListener('recallQueueUpdated', handleQueueUpdate as EventListener);
      window.removeEventListener('studentProfileUpdated', handleProfileUpdate as EventListener);
    };
  }, [syncFilteredCount]);

  return recallCount;
}
