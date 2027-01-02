#!/usr/bin/env python3
"""Mock MT5 worker - returns connected state + 1 fake position for Phase 3d smoke."""
import argparse, json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timezone

WORKER_SECRET = ""
POSITION = {
    'ticket': 555111, 'symbol': 'EURUSDm', 'side': 'long',
    'qty': 0.5, 'avgPrice': 1.08, 'stopLoss': 1.07, 'takeProfit': 1.09,
    'profit': 25.50, 'openedAt': '2026-01-01T10:00:00Z',
}
ACCOUNT_INFO = {
    'login': 10014308580, 'server': 'MetaQuotes-Demo', 'broker': 'MetaQuotes Ltd.',
    'currency': 'GBP', 'balance': 103512.52, 'equity': 103530.00,
    'margin': 500, 'margin_free': 103030, 'leverage': 100, 'hedging_mode': 'hedging',
}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args): pass
    def _send(self, status, payload):
        b = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)
    def _check(self):
        if self.headers.get('x-worker-secret') != WORKER_SECRET:
            self._send(401, {'ok': False, 'error': 'bad secret'}); return False
        return True
    def do_GET(self):
        if not self._check(): return
        u = urlparse(self.path); path = u.path
        if path == '/health':
            self._send(200, {'ok': True, 'connected': True, 'login': 10014308580, 'server': 'MetaQuotes-Demo'})
        elif path == '/account_info':
            self._send(200, {'ok': True, 'data': ACCOUNT_INFO})
        elif path == '/positions':
            self._send(200, {'ok': True, 'data': [POSITION]})
        elif path == '/orders':
            self._send(200, {'ok': True, 'data': []})
        elif path == '/history_deals':
            self._send(200, {'ok': True, 'data': []})
        elif path == '/symbols':
            self._send(200, {'ok': True, 'data': {'count': 2, 'symbols': ['EURUSDm', 'GBPUSDm']}})
        elif path == '/quote':
            sym = (parse_qs(u.query).get('symbol') or ['EURUSDm'])[0]
            self._send(200, {'ok': True, 'data': {'symbol': sym, 'bid': 1.08, 'ask': 1.0802, 'last': 1.0801, 'asOf': datetime.now(timezone.utc).isoformat()}})
        else:
            self._send(404, {'ok': False, 'error': 'unknown ' + path})
    def do_POST(self):
        if not self._check(): return
        u = urlparse(self.path)
        try:
            length = int(self.headers.get('content-length', '0') or '0')
            raw = self.rfile.read(length) if length > 0 else b'{}'
            body = json.loads(raw.decode('utf-8'))
        except Exception as e:
            return self._send(400, {'ok': False, 'error': 'invalid body: ' + str(e)})
        if u.path == '/order_send':
            self._send(200, {'ok': True, 'data': {
                'ticket': 777888,
                'deal': 777888,
                'price': body.get('price', 1.0802),
                'volume': body.get('qty', 0.1),
                'retcode': 10009,
                'comment': 'mock fill',
                'type': body.get('type', 'MARKET'),
            }})
            return
        if u.path == '/position_modify':
            self._send(200, {'ok': True, 'data': {'ticket': body.get('ticket'), 'sl': body.get('sl'), 'tp': body.get('tp'), 'retcode': 10009}})
            return
        if u.path == '/position_close':
            self._send(200, {'ok': True, 'data': {'ticket': body.get('ticket'), 'closed_volume': body.get('qty', 0.1), 'retcode': 10009}})
            return
        self._send(501, {'ok': False, 'error': 'mock: POST not implemented for ' + u.path})

def main():
    global WORKER_SECRET
    p = argparse.ArgumentParser()
    p.add_argument('--port', type=int, default=3105)
    p.add_argument('--secret', required=True)
    a = p.parse_args()
    WORKER_SECRET = a.secret
    print("[mock-worker] 127.0.0.1:" + str(a.port), file=sys.stderr)
    HTTPServer(('127.0.0.1', a.port), Handler).serve_forever()

if __name__ == '__main__':
    main()