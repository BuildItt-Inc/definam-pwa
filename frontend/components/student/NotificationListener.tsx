'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  onForegroundMessage,
  syncNotificationTokenIfPermitted,
} from '@/lib/firebase';
import { registerNotificationToken } from '@/lib/api/notifications';
import { useCelebration } from '@/components/ui/celebration/CelebrationContext';

export function NotificationListener() {
  const router = useRouter();
  const celebration = useCelebration();

  useEffect(() => {
    let active = true;

    // Silently keep FCM token registered if the user already granted browser permission
    void syncNotificationTokenIfPermitted().then(({ token, changed }) => {
      if (!active || !token || !changed) return;
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      void registerNotificationToken(token, isIOS ? 'ios_web' : 'web').catch(() => {});
    });

    const unsubscribe = onForegroundMessage(({ title, body, data }) => {
      const notificationType = data?.type || 'recall';

      if (notificationType === 'streak') {
        const streakDays = parseInt(data?.streak || '1', 10);
        if (celebration?.celebrate) {
          celebration.celebrate({ type: 'streak', days: streakDays });
        } else {
          toast(title || 'Keep your streak alive', {
            description: body || "Don't lose your streak! Complete today's review.",
            action: {
              label: 'Review Now',
              onClick: () => router.push('/student/review'),
            },
          });
        }
      } else {
        toast(title || 'Study Reminder', {
          description: body || 'You have topics ready to study or review today.',
          action: {
            label: 'Review Now',
            onClick: () => router.push('/student/review'),
          },
        });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router, celebration]);

  return null;
}
