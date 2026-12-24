import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import {
  findUserById, updateUserRole, setUserDisabled, deleteUser,
  countActiveAdmins, ROLES, type Role,
} from '@/server/users';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

async function resolveParams(ctx: any): Promise<{ id: string }> {
  const p = ctx?.params;
  const resolved = p && typeof p.then === 'function' ? await p : p;
  return { id: String(resolved?.id ?? '') };
}

export async function PATCH(req: NextRequest, ctx: any) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const { id } = await resolveParams(ctx);
    const target = findUserById(id);
    if (!target) {
      return NextResponse.json({ ok: false, error: 'User not found' }, { status: 404 });
    }
    const body = await req.json().catch(() => ({}));
    const roleInput = (body as any).role;
    const disabledInput = (body as any).disabled;
    const changes: string[] = [];

    if (typeof roleInput === 'string') {
      if (!ROLES.includes(roleInput as Role)) {
        return NextResponse.json({ ok: false, error: 'Invalid role' }, { status: 400 });
      }
      if (roleInput !== target.role) {
        if (target.role === 'admin' && roleInput !== 'admin' && !target.disabled_at) {
          if (countActiveAdmins() <= 1) {
            return NextResponse.json(
              { ok: false, error: 'Cannot demote the last active admin' },
              { status: 400 },
            );
          }
        }
        updateUserRole(id, roleInput as Role);
        changes.push('role:' + target.role + '->' + roleInput);
      }
    }

    if (typeof disabledInput === 'boolean') {
      const currentlyDisabled = !!target.disabled_at;
      if (disabledInput !== currentlyDisabled) {
        if (disabledInput && target.role === 'admin' && !currentlyDisabled) {
          if (countActiveAdmins() <= 1) {
            return NextResponse.json(
              { ok: false, error: 'Cannot disable the last active admin' },
              { status: 400 },
            );
          }
        }
        setUserDisabled(id, disabledInput);
        changes.push(disabledInput ? 'disabled' : 'enabled');
      }
    }

    if (changes.length === 0) {
      return NextResponse.json({ ok: false, error: 'No changes' }, { status: 400 });
    }

    const updated = findUserById(id);
    if (!updated) throw new Error('user disappeared');
    const { password_hash: _ph, ...pub } = updated;

    const action = changes.some((c) => c.startsWith('role:'))
      ? 'USER_ROLE_CHANGED'
      : changes.includes('disabled')
        ? 'USER_DISABLED'
        : 'USER_ENABLED';

    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action,
      target: id.slice(0, 8),
      detail: { username: target.username, changes },
      outcome: 'OK',
    });

    return NextResponse.json({ ok: true, data: { user: pub, changes } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: any) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const { id } = await resolveParams(ctx);
    const target = findUserById(id);
    if (!target) {
      return NextResponse.json({ ok: false, error: 'User not found' }, { status: 404 });
    }
    if (target.role === 'admin' && !target.disabled_at && countActiveAdmins() <= 1) {
      return NextResponse.json(
        { ok: false, error: 'Cannot delete the last active admin' },
        { status: 400 },
      );
    }
    deleteUser(id);
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'USER_DELETED',
      target: id.slice(0, 8),
      detail: { username: target.username, role: target.role },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}