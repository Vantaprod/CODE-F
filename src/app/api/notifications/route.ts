import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import {
  listNotifications, createNotification, acknowledgeNotification, clearNotifications,
} from '@/server/notifications';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const notifications = listNotifications(200);
    return NextResponse.json({ ok: true, data: { notifications } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const body = await req.json();
    const { category, severity, headline, detail, source, dedupKey } = body;
    if (!category || !severity || !headline || !source) {
      return NextResponse.json({ ok: false, error: 'category, severity, headline, source required' }, { status: 400 });
    }
    const notification = await createNotification({
      category: String(category),
      severity: String(severity),
      headline: String(headline),
      detail: detail ? String(detail) : undefined,
      source: String(source),
      dedupKey: dedupKey ? String(dedupKey) : undefined,
    });
    return NextResponse.json({ ok: true, data: { notification } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const body = await req.json();
    const { id } = body;
    if (!id) return NextResponse.json({ ok: false, error: 'id required' }, { status: 400 });
    const notification = acknowledgeNotification(String(id));
    if (!notification) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
    return NextResponse.json({ ok: true, data: { notification } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    clearNotifications();
    return NextResponse.json({ ok: true, data: { cleared: true } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}