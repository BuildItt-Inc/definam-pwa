'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  getFcmDeviceType,
  markFcmTokenSyncedForUser,
  onForegroundMessage,
  syncNotificationTokenIfPermitted,
} from '@/lib/firebase';
import { getCachedMe, getMe } from '@/lib/api/auth';
import { registerNotificationToken } from '@/lib/api/notifications';

const FOREGROUND_DEDUP_MS = 5000;

export function NotificationListener() {
  const router = useRouter();
  const seenRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    let active = true;

    async function syncToken() {
      let userId = getCachedMe()?.id ?? null;
      if (!userId) {
        userId = await getMe()
          .then((me) => me.id)
          .catch(() => null);
      }
      if (!active) return;

      const { token, changed } = await syncNotificationTokenIfPermitted(userId);
      if (!active || !token || !changed) return;

      await registerNotificationToken(token, getFcmDeviceType())
        .then(() => {
          markFcmTokenSyncedForUser(userId);
        })
        .catch(() => {});
    }

    void syncToken();

    const unsubscribe = onForegroundMessage(({ title, body, data }) => {
      const tag = data?.tag || data?.type || 'recall_due';
      const dedupKey = `${tag}::${body || ''}`;
      const now = Date.now();
      const prev = seenRef.current.get(dedupKey);
      if (prev && now - prev < FOREGROUND_DEDUP_MS) {
        return;
      }
      seenRef.current.set(dedupKey, now);

      const targetLink = data?.link || '/student/review';
      const actionLabel = targetLink.includes('/review') ? 'Review Now' : 'Open';

      toast(title || 'Daily Review Reminder', {
        description: body || 'You have topics due for review.',
        action: {
          label: actionLabel,
          onClick: () => router.push(targetLink),
        },
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  return null;
}
