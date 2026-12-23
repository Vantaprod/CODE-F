import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';

export const dynamic = 'force-dynamic';

function presence(envVar: string): boolean {
  return typeof process.env[envVar] === 'string' && process.env[envVar]!.trim().length > 0;
}

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  const smtpConfigured = presence('CODEF_SMTP_URL');
  const telegramConfigured = presence('CODEF_TELEGRAM_BOT_TOKEN') && presence('CODEF_TELEGRAM_CHAT_ID');

  const channels = [
    {
      id: 'dashboard',
      name: 'Dashboard (in-app)',
      configured: true,
      active: true,
      note: 'Active. Notifications display within this application.',
    },
    {
      id: 'desktop',
      name: 'Desktop browser',
      configured: true,
      active: false,
      note: 'Requires browser Notification API permission. Will be enabled when notification service is deployed in Phase 5.',
    },
    {
      id: 'mobile',
      name: 'Mobile',
      configured: false,
      active: false,
      note: 'Not implemented. Requires a push service.',
    },
    {
      id: 'email',
      name: 'Email (SMTP)',
      configured: smtpConfigured,
      active: false,
      note: smtpConfigured
        ? 'SMTP URL present in server env. Delivery service not yet deployed.'
        : 'Requires CODEF_SMTP_URL credential on server. Not configured.',
    },
    {
      id: 'telegram',
      name: 'Telegram',
      configured: telegramConfigured,
      active: false,
      note: telegramConfigured
        ? 'Bot token and chat ID present in server env. Delivery service not yet deployed.'
        : 'Requires CODEF_TELEGRAM_BOT_TOKEN and CODEF_TELEGRAM_CHAT_ID. Not configured.',
    },
  ];

  return NextResponse.json({
    ok: true,
    data: {
      channels,
      schedule: {
        weeklyBriefing: {
          configured: true,
          dayOfWeek: 'Sunday',
          timeLocal: '08:00',
          deliveryConfigured: smtpConfigured || telegramConfigured,
          note: 'Weekly briefing schedule is defined. Delivery requires at least one external channel credential to be configured and the notification service to be deployed.',
        },
      },
    },
    provenance: {
      kind: 'unavailable' as const,
      source: 'env var presence check',
      note: 'Configuration state read from server-side environment variables. No secret values are ever returned to the browser.',
    },
    asOf: new Date().toISOString(),
  });
}