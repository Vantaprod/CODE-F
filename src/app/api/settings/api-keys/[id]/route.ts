import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { revokeApiKey, deleteApiKey, listApiKeys } from '@/server/api-keys';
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
    const body = await req.json().catch(() => ({}));
    const action = String((body as any).action ?? '');
    if (action !== 'revoke') {
      return NextResponse.json({ ok: false, error: 'action must be "revoke"' }, { status: 400 });
    }
    const existing = listApiKeys().find((k) => k.id === id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'API key not found' }, { status: 404 });
    }
    if (existing.revoked_at) {
      return NextResponse.json({ ok: false, error: 'API key already revoked' }, { status: 400 });
    }
    const ok = revokeApiKey(id);
    if (!ok) return NextResponse.json({ ok: false, error: 'Revoke failed' }, { status: 500 });
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'API_KEY_REVOKED',
      target: id.slice(0, 8),
      detail: { name: existing.name, prefix: existing.key_prefix },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: any) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const { id } = await resolveParams(ctx);
    const existing = listApiKeys().find((k) => k.id === id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'API key not found' }, { status: 404 });
    }
    const ok = deleteApiKey(id);
    if (!ok) return NextResponse.json({ ok: false, error: 'Delete failed' }, { status: 500 });
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'API_KEY_DELETED',
      target: id.slice(0, 8),
      detail: { name: existing.name, prefix: existing.key_prefix },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}