import { NextRequest } from 'next/server';
import { getQuote } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('symbols') ?? 'BTCUSD,ETHUSD,SPX,NDX,EURUSD,XAUUSD';
  const symbols = raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 20);

  const encoder = new TextEncoder();
  let closed = false;
  let interval: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const tick = async () => {
        if (closed) return;
        try {
          const results = await Promise.all(
            symbols.map(async (symbol) => ({ symbol, ...(await getQuote(symbol)) })),
          );
          send('quotes', { results, ts: Date.now() });
        } catch (e) {
          send('error', { error: String(e), ts: Date.now() });
        }
      };

      send('open', { symbols, ts: Date.now() });
      await tick();
      interval = setInterval(tick, 3000);
    },
    cancel() {
      closed = true;
      if (interval) clearInterval(interval);
    },
  });

  req.signal.addEventListener('abort', () => {
    closed = true;
    if (interval) clearInterval(interval);
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}