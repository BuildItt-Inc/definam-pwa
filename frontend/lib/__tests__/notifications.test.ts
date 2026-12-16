import fs from 'fs';
import path from 'path';
import vm from 'vm';
import * as notificationsApi from '../api/notifications';

describe('notifications API and service worker', () => {
  it('does not expose sendTestNotification over HTTP', () => {
    expect('sendTestNotification' in notificationsApi).toBe(false);
  });

  it('displays background data-only FCM notifications exactly once with kind:date tag', async () => {
    const swPath = path.resolve(process.cwd(), 'public/firebase-messaging-sw.js');
    const swCode = fs.readFileSync(swPath, 'utf8');

    const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
    let bgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;

    const selfMock = {
      location: { origin: 'https://recallr.org', href: 'https://recallr.org/sw.js' },
      origin: 'https://recallr.org',
      registration: {
        showNotification: async (title: string, options: Record<string, unknown>) => {
          shown.push({ title, options });
        },
      },
      clients: {
        matchAll: async () => [],
      },
      addEventListener: jest.fn(),
      importScripts: jest.fn(),
    };

    const firebaseMock = {
      apps: [] as unknown[],
      initializeApp: () => {
        firebaseMock.apps.push({});
      },
      messaging: () => ({
        onBackgroundMessage: (fn: (payload: Record<string, unknown>) => Promise<unknown>) => {
          bgHandler = fn;
        },
      }),
    };

    vm.runInNewContext(swCode, {
      self: selfMock,
      clients: selfMock.clients,
      firebase: firebaseMock,
      importScripts: jest.fn(),
      console,
      Map,
      Date,
      URL,
    });

    expect(bgHandler).not.toBeNull();

    await bgHandler!({
      data: {
        type: 'recall_due',
        title: 'Daily Review Reminder',
        body: 'You have 2 topics due for review.',
        link: '/student/review',
        tag: 'recall_due:2026-12-08',
        local_date: '2026-12-08',
      },
    });

    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('Daily Review Reminder');
    expect(shown[0].options.tag).toBe('recall_due:2026-12-08');
    expect(shown[0].options.body).toBe('You have 2 topics due for review.');

    // Duplicate delivery within 15s is suppressed
    await bgHandler!({
      data: {
        type: 'recall_due',
        title: 'Daily Review Reminder',
        body: 'You have 2 topics due for review.',
        link: '/student/review',
        tag: 'recall_due:2026-12-08',
        local_date: '2026-12-08',
      },
    });
    expect(shown).toHaveLength(1);

    // Payload with notification key is skipped so Firebase auto-display never doubles
    await bgHandler!({
      notification: { title: 'Auto', body: 'Auto' },
      data: { type: 'recall_due', tag: 'other' },
    });
    expect(shown).toHaveLength(1);
  });
});
