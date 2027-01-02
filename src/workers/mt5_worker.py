#!/usr/bin/env python3
"""MT5 read-only worker - one HTTP server per broker account.

Phase 2: reads only - no order_send, no modification.
Endpoints (all require x-worker-secret header):
  GET  /health
  GET  /account_info
  GET  /quote?symbol=EURUSD
  GET  /positions
  GET  /orders
  GET  /history_deals?since=ISO
  POST /order_send       -> 501 (execution disabled until Phase 4)
"""
import argparse
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timezone, timedelta

try:
    import MetaTrader5 as mt5
except ImportError:
    print("ERROR: MetaTrader5 package not installed. Run: pip install MetaTrader5", file=sys.stderr)
    sys.exit(1)

WORKER_SECRET = ""
MT5_INITIALIZED = False


def ensure_init() -> bool:
    global MT5_INITIALIZED
    if MT5_INITIALIZED:
        return True
    kwargs = {}
    terminal_path = os.environ.get('MT5_TERMINAL_PATH', '').strip()
    login = os.environ.get('MT5_LOGIN', '').strip()
    password = os.environ.get('MT5_PASSWORD', '')
    server = os.environ.get('MT5_SERVER', '').strip()
    if terminal_path:
        kwargs['path'] = terminal_path
    if login:
        try:
            kwargs['login'] = int(login)
        except ValueError:
            pass
        if password:
            kwargs['password'] = password
        if server:
            kwargs['server'] = server
    ok = mt5.initialize(**kwargs) if kwargs else mt5.initialize()
    if not ok:
        return False
    MT5_INITIALIZED = True
    return True


def resolve_symbol(symbol: str):
    """Try the exact broker symbol; if not visible, attempt symbol_select."""
    info = mt5.symbol_info(symbol)
    if info is None:
        return None
    if not info.visible:
        mt5.symbol_select(symbol, True)
    return symbol


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("[worker] " + (fmt % args), file=sys.stderr)

    def _send(self, status: int, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _check_auth(self) -> bool:
        if self.headers.get('x-worker-secret') != WORKER_SECRET:
            self._send(401, {'ok': False, 'error': 'invalid worker secret'})
            return False
        return True

    def do_GET(self):
        if not self._check_auth():
            return
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == '/health':
            if not ensure_init():
                return self._send(200, {'ok': True, 'connected': False, 'error': 'mt5.initialize failed: ' + str(mt5.last_error())})
            info = mt5.account_info()
            terminal = mt5.terminal_info()
            if info is None:
                return self._send(200, {'ok': True, 'connected': False, 'error': 'no account info: ' + str(mt5.last_error())})
            hedging = info.margin_mode == mt5.ACCOUNT_MARGIN_MODE_RETAIL_HEDGING
            return self._send(200, {
                'ok': True, 'connected': True,
                'login': info.login, 'server': info.server,
                'broker': info.company, 'currency': info.currency,
                'balance': info.balance, 'equity': info.equity,
                'margin': info.margin, 'margin_free': info.margin_free,
                'leverage': info.leverage,
                'hedging_mode': 'hedging' if hedging else 'netting',
                'terminal_build': getattr(terminal, 'build', None) if terminal else None,
            })

        if path == '/account_info':
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized'})
            info = mt5.account_info()
            if info is None:
                return self._send(503, {'ok': False, 'error': 'no account info'})
            hedging = info.margin_mode == mt5.ACCOUNT_MARGIN_MODE_RETAIL_HEDGING
            return self._send(200, {'ok': True, 'data': {
                'login': info.login, 'server': info.server, 'broker': info.company,
                'currency': info.currency, 'balance': info.balance, 'equity': info.equity,
                'margin': info.margin, 'margin_free': info.margin_free, 'leverage': info.leverage,
                'hedging_mode': 'hedging' if hedging else 'netting',
            }})

        if path == '/quote':
            sym_raw = (qs.get('symbol') or [''])[0]
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized'})
            sym = resolve_symbol(sym_raw)
            if not sym:
                return self._send(404, {'ok': False, 'error': 'symbol not found: ' + sym_raw})
            tick = mt5.symbol_info_tick(sym)
            if tick is None:
                return self._send(503, {'ok': False, 'error': 'no tick for ' + sym})
            return self._send(200, {'ok': True, 'data': {
                'symbol': sym, 'bid': tick.bid, 'ask': tick.ask,
                'last': (tick.bid + tick.ask) / 2,
                'asOf': datetime.fromtimestamp(tick.time, tz=timezone.utc).isoformat(),
            }})

        if path == '/symbols':
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized: ' + str(mt5.last_error())})
            q = (qs.get('q') or [''])[0].upper()
            syms = mt5.symbols_get()
            if syms is None:
                return self._send(503, {'ok': False, 'error': 'symbols_get failed: ' + str(mt5.last_error())})
            names = [s.name for s in syms if (not q or q in s.name.upper())]
            return self._send(200, {'ok': True, 'data': {'count': len(names), 'symbols': names[:500]}})
        if path == '/positions':
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized'})
            pos = mt5.positions_get()
            if pos is None:
                return self._send(200, {'ok': True, 'data': []})
            out = [{
                'ticket': p.ticket, 'symbol': p.symbol,
                'side': 'long' if p.type == mt5.POSITION_TYPE_BUY else 'short',
                'qty': p.volume, 'avgPrice': p.price_open,
                'stopLoss': p.sl, 'takeProfit': p.tp,
                'profit': p.profit,
                'openedAt': datetime.fromtimestamp(p.time, tz=timezone.utc).isoformat(),
            } for p in pos]
            return self._send(200, {'ok': True, 'data': out})

        if path == '/orders':
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized'})
            orders = mt5.orders_get()
            if orders is None:
                return self._send(200, {'ok': True, 'data': []})
            out = [{
                'ticket': o.ticket, 'symbol': o.symbol,
                'type': 'BUY' if o.type in (mt5.ORDER_TYPE_BUY, mt5.ORDER_TYPE_BUY_LIMIT, mt5.ORDER_TYPE_BUY_STOP) else 'SELL',
                'qty': o.volume_current, 'price': o.price_open,
                'stopLoss': o.sl, 'takeProfit': o.tp,
                'state': o.state,
            } for o in orders]
            return self._send(200, {'ok': True, 'data': out})

        if path == '/history_deals':
            since = (qs.get('since') or [None])[0]
            if not ensure_init():
                return self._send(503, {'ok': False, 'error': 'mt5 not initialized'})
            if since:
                try:
                    dt_from = datetime.fromisoformat(since.replace('Z', '+00:00'))
                except Exception:
                    return self._send(400, {'ok': False, 'error': 'invalid since timestamp'})
                deals = mt5.history_deals_get(dt_from, datetime.now(timezone.utc))
            else:
                deals = mt5.history_deals_get(datetime.now(timezone.utc) - timedelta(days=7), datetime.now(timezone.utc))
            if deals is None:
                deals = ()
            out = [{
                'ticket': d.ticket, 'order': d.order, 'positionId': d.position_id,
                'symbol': d.symbol, 'volume': d.volume, 'price': d.price,
                'profit': d.profit, 'commission': d.commission, 'swap': d.swap,
                'time': int(d.time),
            } for d in deals]
            return self._send(200, {'ok': True, 'data': out})

        return self._send(404, {'ok': False, 'error': 'unknown endpoint: ' + path})

    def do_POST(self):
        if not self._check_auth():
            return
        parsed = urlparse(self.path)
        path = parsed.path
        if path not in ('/order_send', '/position_modify', '/position_close'):
            return self._send(404, {'ok': False, 'error': 'unknown endpoint: ' + path})
        if os.environ.get('CODEF_ALLOW_EXECUTION') != 'true':
            return self._send(501, {'ok': False, 'error': 'execution disabled (set CODEF_ALLOW_EXECUTION=true)'})
        try:
            length = int(self.headers.get('content-length', '0') or '0')
            raw = self.rfile.read(length) if length > 0 else b'{}'
            body = json.loads(raw.decode('utf-8'))
        except Exception as e:
            return self._send(400, {'ok': False, 'error': 'invalid body: ' + str(e)})
        if not ensure_init():
            return self._send(503, {'ok': False, 'error': 'mt5 not initialized: ' + str(mt5.last_error())})

        done_codes = {getattr(mt5, 'TRADE_RETCODE_DONE', 10009)}
        if hasattr(mt5, 'TRADE_RETCODE_PLACED'):
            done_codes.add(mt5.TRADE_RETCODE_PLACED)

        if path == '/order_send':
            sym_raw = str(body.get('symbol') or '').strip()
            side = str(body.get('side') or '').upper()
            order_type = str(body.get('type') or 'MARKET').upper()
            qty = body.get('qty')
            if not sym_raw or side not in ('BUY', 'SELL') or qty is None:
                return self._send(400, {'ok': False, 'error': 'symbol, side (BUY|SELL), qty required'})
            try:
                qty = float(qty)
                if qty <= 0:
                    raise ValueError
            except Exception:
                return self._send(400, {'ok': False, 'error': 'invalid qty'})
            sym = resolve_symbol(sym_raw)
            if not sym:
                return self._send(404, {'ok': False, 'error': 'symbol not found: ' + sym_raw})
            is_buy = side == 'BUY'
            request = {
                'symbol': sym,
                'volume': qty,
                'deviation': 10,
                'magic': 20260102,
                'comment': str(body.get('clientOrderId') or '')[:31],
                'type_time': mt5.ORDER_TIME_GTC,
            }
            if order_type in ('LIMIT', 'STOP'):
                price_raw = body.get('price', body.get('limitPrice'))
                try:
                    px = float(price_raw)
                    if px <= 0:
                        raise ValueError
                except Exception:
                    return self._send(400, {'ok': False, 'error': 'price > 0 required for LIMIT/STOP'})
                request['action'] = mt5.TRADE_ACTION_PENDING
                if order_type == 'LIMIT':
                    request['type'] = mt5.ORDER_TYPE_BUY_LIMIT if is_buy else mt5.ORDER_TYPE_SELL_LIMIT
                else:
                    request['type'] = mt5.ORDER_TYPE_BUY_STOP if is_buy else mt5.ORDER_TYPE_SELL_STOP
                request['price'] = px
                request['type_filling'] = getattr(mt5, 'ORDER_FILLING_RETURN', mt5.ORDER_FILLING_IOC)
            else:
                tick = mt5.symbol_info_tick(sym)
                if tick is None:
                    return self._send(503, {'ok': False, 'error': 'no tick for ' + sym})
                request['action'] = mt5.TRADE_ACTION_DEAL
                request['type'] = mt5.ORDER_TYPE_BUY if is_buy else mt5.ORDER_TYPE_SELL
                request['price'] = float(tick.ask if is_buy else tick.bid)
                request['type_filling'] = mt5.ORDER_FILLING_IOC
            if body.get('sl') is not None:
                try:
                    request['sl'] = float(body['sl'])
                except Exception:
                    pass
            if body.get('tp') is not None:
                try:
                    request['tp'] = float(body['tp'])
                except Exception:
                    pass
            try:
                result = mt5.order_send(request)
            except Exception as e:
                return self._send(500, {'ok': False, 'error': 'order_send exception: ' + str(e)})
            if result is None:
                return self._send(503, {'ok': False, 'error': 'order_send returned None: ' + str(mt5.last_error())})
            retcode = int(getattr(result, 'retcode', 0))
            if retcode not in done_codes:
                return self._send(200, {'ok': False, 'error': 'broker retcode ' + str(retcode) + ': ' + str(getattr(result, 'comment', '') or '')})
            return self._send(200, {'ok': True, 'data': {
                'ticket': getattr(result, 'order', None),
                'deal': getattr(result, 'deal', None),
                'price': getattr(result, 'price', None),
                'volume': getattr(result, 'volume', None),
                'retcode': retcode,
                'comment': str(getattr(result, 'comment', '') or ''),
                'type': order_type,
            }})

        # -------- /position_modify --------
        if path == '/position_modify':
            try:
                ticket = int(body.get('ticket'))
            except Exception:
                return self._send(400, {'ok': False, 'error': 'ticket required'})
            allp = mt5.positions_get()
            if allp is None:
                return self._send(503, {'ok': False, 'error': 'positions_get failed: ' + str(mt5.last_error())})
            pos = None
            for p in allp:
                if int(getattr(p, 'ticket', 0)) == ticket:
                    pos = p
                    break
            if pos is None:
                return self._send(404, {'ok': False, 'error': 'position not found: ' + str(ticket)})
            sl = body.get('sl', pos.sl)
            tp = body.get('tp', pos.tp)
            try:
                sl = float(sl) if sl is not None else pos.sl
                tp = float(tp) if tp is not None else pos.tp
            except Exception:
                return self._send(400, {'ok': False, 'error': 'invalid sl/tp'})
            request = {
                'action': mt5.TRADE_ACTION_SLTP,
                'position': ticket,
                'symbol': pos.symbol,
                'sl': sl,
                'tp': tp,
            }
            try:
                result = mt5.order_send(request)
            except Exception as e:
                return self._send(500, {'ok': False, 'error': 'position_modify exception: ' + str(e)})
            if result is None:
                return self._send(503, {'ok': False, 'error': 'position_modify returned None: ' + str(mt5.last_error())})
            retcode = int(getattr(result, 'retcode', 0))
            if retcode not in done_codes:
                return self._send(200, {'ok': False, 'error': 'broker retcode ' + str(retcode) + ': ' + str(getattr(result, 'comment', '') or '')})
            return self._send(200, {'ok': True, 'data': {'ticket': ticket, 'sl': sl, 'tp': tp, 'retcode': retcode}})

        # -------- /position_close --------
        if path == '/position_close':
            try:
                ticket = int(body.get('ticket'))
            except Exception:
                return self._send(400, {'ok': False, 'error': 'ticket required'})
            allp = mt5.positions_get()
            if allp is None:
                return self._send(503, {'ok': False, 'error': 'positions_get failed: ' + str(mt5.last_error())})
            pos = None
            for p in allp:
                if int(getattr(p, 'ticket', 0)) == ticket:
                    pos = p
                    break
            if pos is None:
                return self._send(404, {'ok': False, 'error': 'position not found: ' + str(ticket)})
            close_vol = float(pos.volume)
            if body.get('qty') is not None:
                try:
                    q = float(body.get('qty'))
                    if q > 0:
                        close_vol = min(q, close_vol)
                except Exception:
                    return self._send(400, {'ok': False, 'error': 'invalid qty'})
            tick = mt5.symbol_info_tick(pos.symbol)
            if tick is None:
                return self._send(503, {'ok': False, 'error': 'no tick for ' + pos.symbol})
            is_buy_pos = pos.type == mt5.POSITION_TYPE_BUY
            request = {
                'action': mt5.TRADE_ACTION_DEAL,
                'symbol': pos.symbol,
                'volume': close_vol,
                'type': mt5.ORDER_TYPE_SELL if is_buy_pos else mt5.ORDER_TYPE_BUY,
                'position': ticket,
                'price': float(tick.bid if is_buy_pos else tick.ask),
                'deviation': 10,
                'magic': 20260102,
                'comment': 'code-f close',
                'type_time': mt5.ORDER_TIME_GTC,
                'type_filling': mt5.ORDER_FILLING_IOC,
            }
            try:
                result = mt5.order_send(request)
            except Exception as e:
                return self._send(500, {'ok': False, 'error': 'position_close exception: ' + str(e)})
            if result is None:
                return self._send(503, {'ok': False, 'error': 'position_close returned None: ' + str(mt5.last_error())})
            retcode = int(getattr(result, 'retcode', 0))
            if retcode not in done_codes:
                return self._send(200, {'ok': False, 'error': 'broker retcode ' + str(retcode) + ': ' + str(getattr(result, 'comment', '') or '')})
            return self._send(200, {'ok': True, 'data': {'ticket': ticket, 'closed_volume': close_vol, 'retcode': retcode}})

def main():
    global WORKER_SECRET
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=3105)
    parser.add_argument('--secret', required=True, help='x-worker-secret value (64 hex chars)')
    args = parser.parse_args()
    WORKER_SECRET = args.secret
    print("[worker] starting on 127.0.0.1:" + str(args.port), file=sys.stderr)
    httpd = HTTPServer(('127.0.0.1', args.port), Handler)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("[worker] shutdown", file=sys.stderr)
    finally:
        mt5.shutdown()


if __name__ == '__main__':
    main()