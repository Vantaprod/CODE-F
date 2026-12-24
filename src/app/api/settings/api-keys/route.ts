import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { listApiKeys, createApiKey } from '@/server/api-keys';
import { isVaultConfigured } from '@/server/vault';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  return NextResponse.json({
    ok: true,
    data: {
      keys: listApiKeys(),
      vaultConfigured: isVaultConfigured(),
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    if (!isVaultConfigured()) {
      return NextResponse.json(
        { ok: false, error: 'API key vault is not configured. Set CODEF_VAULT_KEY (64 hex chars) in .env.local and restart.' },
        { status: 503 },
      );
    }
    const body = await req.json().catch(() => ({}));
    const name = String((body as any).name ?? '').trim();
    if (name.length < 2) {
      return NextResponse.json({ ok: false, error: 'Name must be at least 2 characters' }, { status: 400 });
    }
    const { meta, plaintextKey } = createApiKey({ name, actor: auth.actor });
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'API_KEY_CREATED',
      target: meta.id.slice(0, 8),
      detail: { name: meta.name, prefix: meta.key_prefix },
      outcome: 'OK',
    });
    return NextResponse.json({
      ok: true,
      data: {
        key: meta,
        plaintextKey,
      },
    });
  } catch (e) {
    const msg = String(e);
    if (msg.includes('VAULT_NOT_CONFIGURED')) {
      return NextResponse.json(
        { ok: false, error: 'API key vault is not configured. Set CODEF_VAULT_KEY (64 hex chars) in .env.local and restart.' },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}