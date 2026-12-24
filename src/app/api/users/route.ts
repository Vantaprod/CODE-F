import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import {
  listUsers, createUser, countUsers, findUserByUsername, ROLES, type Role,
} from '@/server/users';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  return NextResponse.json({ ok: true, data: { users: listUsers() } });
}

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const username = String((body as any).username ?? '').trim();
    const password = String((body as any).password ?? '');
    const roleRaw = String((body as any).role ?? 'viewer').trim();

    if (username.length < 2) {
      return NextResponse.json({ ok: false, error: 'Username must be at least 2 characters' }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ ok: false, error: 'Password must be at least 8 characters' }, { status: 400 });
    }
    if (!ROLES.includes(roleRaw as Role)) {
      return NextResponse.json({ ok: false, error: 'Invalid role — must be one of ' + ROLES.join(', ') }, { status: 400 });
    }
    if (findUserByUsername(username)) {
      return NextResponse.json({ ok: false, error: 'Username already taken' }, { status: 409 });
    }

    const isFirst = countUsers() === 0;
    if (isFirst && roleRaw !== 'admin') {
      return NextResponse.json(
        { ok: false, error: 'First user must be admin — creating a non-admin first would lock you out' },
        { status: 400 },
      );
    }

    const user = createUser({ username, password, role: roleRaw as Role });
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'USER_CREATED',
      target: user.id.slice(0, 8),
      detail: { username: user.username, role: user.role, firstUser: isFirst },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true, data: { user, firstUser: isFirst } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}