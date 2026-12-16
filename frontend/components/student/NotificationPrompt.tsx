'use client';

import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import {
  dismissNotificationPrompt,
  getFcmDeviceType,
  isNotificationPromptDismissed,
  markFcmTokenSyncedForUser,
  requestNotificationPermissionAndGetToken,
} from '@/lib/firebase';
import { getCachedMe } from '@/lib/api/auth';
import { registerNotificationToken } from '@/lib/api/notifications';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { toast } from '@/lib/toast';

interface NotificationPromptProps {
  className?: string;
}

export function NotificationPrompt({ className = '' }: NotificationPromptProps) {
  const { isIOS, isInstalled } = usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return;
    }
    if (Notification.permission !== 'default') return;
    if (isNotificationPromptDismissed()) return;
    if (isIOS && !isInstalled) return;
    setVisible(true);
  }, [isIOS, isInstalled]);

  if (!visible) return null;

  async function handleEnable() {
    setLoading(true);
    try {
      const token = await requestNotificationPermissionAndGetToken();
      if (token) {
        await registerNotificationToken(token, getFcmDeviceType());
        markFcmTokenSyncedForUser(getCachedMe()?.id);
        toast.success('Daily reminders enabled');
      } else {
        dismissNotificationPrompt();
      }
      setVisible(false);
    } catch (err: unknown) {
      dismissNotificationPrompt();
      setVisible(false);
      toast.error(err instanceof Error ? err.message : 'Could not enable reminders');
    } finally {
      setLoading(false);
    }
  }

  function handleDismiss() {
    dismissNotificationPrompt();
    setVisible(false);
  }

  return (
    <div
      className={`rounded-2xl border border-border bg-card p-4 text-left shadow-xs ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand">
            <Bell size={18} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink leading-snug">
              Stay on top of reviews
            </p>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
              Get one daily nudge when your topics are ready to review.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss reminder prompt"
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-muted hover:bg-bg-2 hover:text-ink"
        >
          <X size={15} strokeWidth={2} />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleEnable()}
          disabled={loading}
          className="flex-1 rounded-xl bg-ink px-3.5 py-2 text-[12.5px] font-bold text-on-ink transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {loading ? 'Enabling...' : 'Enable reminders'}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          disabled={loading}
          className="rounded-xl border border-border px-3.5 py-2 text-[12.5px] font-semibold text-muted hover:text-ink"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
