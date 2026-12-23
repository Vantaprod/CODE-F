import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';

export const dynamic = 'force-dynamic';

function present(name: string): boolean {
  return typeof process.env[name] === 'string' && process.env[name]!.trim().length > 0;
}

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  return NextResponse.json({
    ok: true,
    data: {
      auth: {
        deployed: false,
        note: 'No authentication service is deployed. The application is open on localhost for development. Phase 5 introduces user authentication, MFA, and session management.',
      },
      envPresence: {
        CODEF_API_BASE_URL: present('CODEF_API_BASE_URL'),
        CODEF_WS_URL: present('CODEF_WS_URL'),
        CODEF_SMTP_URL: present('CODEF_SMTP_URL'),
        CODEF_TELEGRAM_BOT_TOKEN: present('CODEF_TELEGRAM_BOT_TOKEN'),
        CODEF_TELEGRAM_CHAT_ID: present('CODEF_TELEGRAM_CHAT_ID'),
        CODEF_CORE_URL: present('CODEF_CORE_URL'),
        CODEF_CORE_SCOPE: present('CODEF_CORE_SCOPE'),
      },
      note: 'Presence check only. No env var value is ever returned to the browser.',
    },
    asOf: new Date().toISOString(),
  });
}