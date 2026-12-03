import { getAuthHeaders, ApiError } from './auth';

export async function registerNotificationToken(
  fcmToken: string,
  deviceType: string = 'web',
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/api/v1/students/notification-token`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ fcm_token: fcmToken, device_type: deviceType }),
    },
  );

  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: '' }));
    throw new ApiError(res.status, body.detail ?? 'Failed to register notification token');
  }
}

export async function unregisterNotificationToken(fcmToken: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/api/v1/students/notification-token?fcm_token=${encodeURIComponent(
      fcmToken,
    )}`,
    {
      method: 'DELETE',
      headers,
    },
  );

  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: '' }));
    throw new ApiError(res.status, body.detail ?? 'Failed to unregister notification token');
  }
}

export interface TestNotificationResponse {
  ok: boolean;
  result?: {
    success_count?: number;
    failure_count?: number;
    dry_run?: boolean;
  };
}

export async function sendTestNotification(): Promise<TestNotificationResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/api/v1/students/test-notification`,
    {
      method: 'POST',
      headers,
    },
  );

  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: '' }));
    throw new ApiError(res.status, body.detail ?? 'Failed to send test notification');
  }

  return res.json().catch(() => ({ ok: true })) as Promise<TestNotificationResponse>;
}

