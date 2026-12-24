import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { deliverTest, isEmailConfigured, isTelegramConfigured } from '@/server/notifier';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const attempts = await deliverTest();
    return NextResponse.json({
      ok: true,
      data: {
        attempts,
        config: {
          email: isEmailConfigured(),
          telegram: isTelegramConfigured(),
        },
      },
      note: 'Test delivery does not create a notification in the log. It exercises the configured channels only.',
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}