'use client';

import type { OrderBook as OrderBookType } from '@/lib/adapters/types';
import { fmtPrice } from '@/lib/format';

export function OrderBookPanel({
  book,
  digits,
  symbol,
}: {
  book: OrderBookType;
  digits: number;
  symbol: string;
}) {
  const maxSize = Math.max(
    0.001,
    ...book.bids.map((l) => l.size),
    ...book.asks.map((l) => l.size),
  );

  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <div className="cf-label">Bid</div>
        <div className="cf-label text-right">Ask</div>
      </div>

      <div className="mt-1 grid grid-cols-2 gap-2">
        <ul className="space-y-[1px]">
          {book.bids.slice(0, 10).map((l, i) => (
            <li
              key={i}
              className="relative flex items-center justify-between gap-2 px-1 py-[1px] cf-num text-2xs"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-pos/15"
                style={{ width: `${(l.size / maxSize) * 100}%` }}
              />
              <span className="relative text-pos">{fmtPrice(l.price, digits)}</span>
              <span className="relative text-t1">{l.size.toFixed(3)}</span>
            </li>
          ))}
        </ul>

        <ul className="space-y-[1px]">
          {book.asks.slice(0, 10).map((l, i) => (
            <li
              key={i}
              className="relative flex items-center justify-between gap-2 px-1 py-[1px] cf-num text-2xs"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 right-0 bg-neg/15"
                style={{ width: `${(l.size / maxSize) * 100}%` }}
              />
              <span className="relative text-t1">{l.size.toFixed(3)}</span>
              <span className="relative text-neg">{fmtPrice(l.price, digits)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2 border-t border-line pt-1.5 text-2xs text-t2">
        <span>Spread </span>
        <span className="cf-num text-t1">
          {book.asks[0] && book.bids[0]
            ? fmtPrice(book.asks[0].price - book.bids[0].price, digits)
            : '—'}
        </span>
        <span className="ml-3">Symbol </span>
        <span className="cf-num text-t1">{symbol}</span>
      </div>
    </div>
  );
}