import nodemailer from 'nodemailer';

export type DeliveryChannel = 'email' | 'telegram';

export type DeliveryAttempt = {
  channel: DeliveryChannel;
  status: 'delivered' | 'failed' | 'skipped';
  reason?: string;
  messageId?: string;
};

type NotifPayload = {
  id: string;
  headline: string;
  detail?: string | null;
  severity: string;
  category: string;
  timestamp: string;
  source: string;
};

export function isEmailConfigured(): boolean {
  return typeof process.env.CODEF_SMTP_URL === 'string' && process.env.CODEF_SMTP_URL.trim().length > 0;
}

export function isTelegramConfigured(): boolean {
  return (
    typeof process.env.CODEF_TELEGRAM_BOT_TOKEN === 'string' &&
    process.env.CODEF_TELEGRAM_BOT_TOKEN.trim().length > 0 &&
    typeof process.env.CODEF_TELEGRAM_CHAT_ID === 'string' &&
    process.env.CODEF_TELEGRAM_CHAT_ID.trim().length > 0
  );
}

async function tryEmail(n: NotifPayload): Promise<DeliveryAttempt> {
  if (!isEmailConfigured()) {
    return { channel: 'email', status: 'skipped', reason: 'CODEF_SMTP_URL not configured' };
  }
  const to = process.env.CODEF_SMTP_TO || process.env.CODEF_SMTP_FROM || '';
  if (!to) {
    return { channel: 'email', status: 'skipped', reason: 'CODEF_SMTP_TO / CODEF_SMTP_FROM not configured' };
  }
  try {
    const transporter = nodemailer.createTransport(process.env.CODEF_SMTP_URL!);
    const from = process.env.CODEF_SMTP_FROM || to;
    const subject = `[CODE-F ${n.severity.toUpperCase()}] ${n.headline}`.slice(0, 200);
    const text = [
      `Category: ${n.category}`,
      `Severity: ${n.severity}`,
      `Source:   ${n.source}`,
      `Time:     ${n.timestamp}`,
      '',
      n.headline,
      '',
      n.detail || '(no detail)',
    ].join('\n');
    const info = await transporter.sendMail({ from, to, subject, text });
    return { channel: 'email', status: 'delivered', messageId: info.messageId };
  } catch (e) {
    return { channel: 'email', status: 'failed', reason: String(e).slice(0, 240) };
  }
}

async function tryTelegram(n: NotifPayload): Promise<DeliveryAttempt> {
  if (!isTelegramConfigured()) {
    return { channel: 'telegram', status: 'skipped', reason: 'Telegram credentials not configured' };
  }
  try {
    const text = `[CODE-F ${n.severity.toUpperCase()}]\n${n.category}\n\n${n.headline}${n.detail ? '\n\n' + n.detail : ''}`.slice(0, 4000);
    const url = `https://api.telegram.org/bot${process.env.CODEF_TELEGRAM_BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: process.env.CODEF_TELEGRAM_CHAT_ID,
        text,
        disable_web_page_preview: true,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      return { channel: 'telegram', status: 'failed', reason: body.description || `HTTP ${res.status}` };
    }
    return { channel: 'telegram', status: 'delivered', messageId: String(body.result?.message_id ?? '') };
  } catch (e) {
    return { channel: 'telegram', status: 'failed', reason: String(e).slice(0, 240) };
  }
}

export async function deliverNotification(n: NotifPayload): Promise<DeliveryAttempt[]> {
  const results = await Promise.all([tryEmail(n), tryTelegram(n)]);
  return results;
}

export async function deliverTest(): Promise<DeliveryAttempt[]> {
  const n: NotifPayload = {
    id: 'test-' + Date.now(),
    headline: 'CODE-F delivery test',
    detail: 'This is a diagnostic message from CODE-F. If you see it, your notification channel is configured and working.',
    severity: 'info',
    category: 'system',
    timestamp: new Date().toISOString(),
    source: 'test',
  };
  return deliverNotification(n);
}