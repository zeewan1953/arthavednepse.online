#!/usr/path/env python3
import http.server
import socketserver
import sqlite3
import json
import threading
import time
import random
from datetime import datetime, timezone, timedelta
import os
import urllib.parse

PORT = 8000
DB_FILE = os.path.join(os.path.dirname(__file__), "nepse_depth.db")

def init_db():
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS symbols (
        symbol TEXT PRIMARY KEY,
        company_name TEXT NOT NULL,
        is_active BOOLEAN DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS market_depth (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        snapshot_time TEXT NOT NULL,
        bids TEXT NOT NULL,
        asks TEXT NOT NULL,
        total_bid_qty INTEGER DEFAULT 0,
        total_ask_qty INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (symbol) REFERENCES symbols(symbol)
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS change_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        old_data TEXT,
        new_data TEXT NOT NULL,
        changed_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    # Seed symbols
    symbols_data = [
        ("NABIL", "Nabil Bank Limited"),
        ("NICA", "NIC Asia Bank Ltd."),
        ("SCB", "Standard Chartered Bank Nepal"),
        ("HBL", "Himalayan Bank Limited"),
        ("GBIME", "Global IME Bank Limited"),
        ("PRVU", "Prime Commercial Bank"),
        ("NBL", "Nepal Bank Limited"),
        ("API", "API Power Company Ltd."),
        ("SHPC", "Sanima Mai Hydropower"),
        ("UPPER", "Upper Tamakoshi Hydropower"),
        ("NTC", "Nepal Telecom"),
        ("NRIC", "Nepal Reinsurance Company"),
        ("NLIC", "Nepal Life Insurance"),
        ("SICL", "Shikhar Insurance Co.")
    ]

    cursor.executemany("INSERT OR IGNORE INTO symbols (symbol, company_name) VALUES (?, ?)", symbols_data)
    conn.commit()

    # Check if market_depth has data, if not seed initial depth for all symbols
    cursor.execute("SELECT COUNT(*) FROM market_depth")
    if cursor.fetchone()[0] == 0:
        nepal_time = datetime.now(timezone(timedelta(hours=5, minutes=45)))
        for sym, _ in symbols_data:
            base_price = round(random.uniform(200.0, 1500.0), 2)
            bids = json.dumps([
                {"price": round(base_price - i * 0.5, 2), "qty": random.randint(100, 5000)}
                for i in range(5)
            ])
            asks = json.dumps([
                {"price": round(base_price + (i + 1) * 0.5, 2), "qty": random.randint(100, 5000)}
                for i in range(5)
            ])
            bids_list = json.loads(bids)
            asks_list = json.loads(asks)
            tot_bid = sum(b['qty'] for b in bids_list)
            tot_ask = sum(a['qty'] for a in asks_list)

            cursor.execute("""
                INSERT INTO market_depth (symbol, snapshot_time, bids, asks, total_bid_qty, total_ask_qty)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (sym, nepal_time.isoformat(), bids, asks, tot_bid, tot_ask))
        conn.commit()

    conn.close()
    print("✅ SQLite Database initialized and seeded successfully.")

def background_collector():
    """Simulate live NEPSE market depth updates in background"""
    symbols = ["NABIL", "NICA", "SCB", "HBL", "GBIME", "PRVU", "NBL", "API", "SHPC", "UPPER", "NTC", "NRIC", "NLIC", "SICL"]
    while True:
        time.sleep(5)
        try:
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            nepal_time = datetime.now(timezone(timedelta(hours=5, minutes=45)))

            # Pick 3 random symbols to update
            active_syms = random.sample(symbols, 3)
            for sym in active_syms:
                cursor.execute("SELECT bids, asks FROM market_depth WHERE symbol = ? ORDER BY snapshot_time DESC LIMIT 1", (sym,))
                row = cursor.fetchone()
                if row:
                    bids = json.loads(row[0])
                    asks = json.loads(row[1])

                    # Slight random price/qty tweak
                    price_delta = random.choice([-0.2, 0, 0.2])
                    for b in bids:
                        b['price'] = round(b['price'] + price_delta, 2)
                        b['qty'] = max(50, b['qty'] + random.randint(-50, 50))
                    for a in asks:
                        a['price'] = round(a['price'] + price_delta, 2)
                        a['qty'] = max(50, a['qty'] + random.randint(-50, 50))

                    bids_str = json.dumps(bids)
                    asks_str = json.dumps(asks)
                    tot_bid = sum(b['qty'] for b in bids)
                    tot_ask = sum(a['qty'] for a in asks)

                    cursor.execute("""
                        INSERT INTO market_depth (symbol, snapshot_time, bids, asks, total_bid_qty, total_ask_qty)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (sym, nepal_time.isoformat(), bids_str, asks_str, tot_bid, tot_ask))
            conn.commit()
            conn.close()
        except Exception as e:
            print(f"Background collector error: {e}")

class NepseHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path)
        path = parsed_path.path

        if path == "/api/symbols":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            cursor.execute("SELECT symbol, company_name FROM symbols WHERE is_active = 1")
            rows = cursor.fetchall()
            conn.close()
            symbols = [{"symbol": r[0], "company_name": r[1]} for r in rows]
            self.wfile.write(json.dumps({"symbols": symbols}).encode("utf-8"))
            return

        elif path.startswith("/api/depth/"):
            symbol = path.split("/")[-1].upper()
            conn = sqlite3.connect(DB_FILE)
            cursor = conn.cursor()
            cursor.execute("""
                SELECT symbol, snapshot_time, bids, asks, total_bid_qty, total_ask_qty
                FROM market_depth WHERE symbol = ? ORDER BY snapshot_time DESC LIMIT 1
            """, (symbol,))
            row = cursor.fetchone()
            conn.close()

            if row:
                data = {
                    "symbol": row[0],
                    "timestamp": row[1],
                    "bids": json.loads(row[2]),
                    "asks": json.loads(row[3]),
                    "total_bid_qty": row[4],
                    "total_ask_qty": row[5]
                }
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps(data).encode("utf-8"))
            else:
                self.send_response(404)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Symbol not found"}).encode("utf-8"))
            return

        elif path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"status": "healthy", "service": "nepse-market-depth-local"}).encode("utf-8"))
            return

        elif path == "/" or path == "":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(DASHBOARD_HTML.encode("utf-8"))
            return

        else:
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Not Found")

DASHBOARD_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>NEPSE Market Depth - Localhost Dashboard</title>
    <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
</head>
<body class="bg-slate-900 text-slate-100 min-h-screen font-sans">
    <header class="bg-slate-800 border-b border-slate-700 shadow-md">
        <div class="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
            <div>
                <h1 class="text-2xl font-bold text-emerald-400 flex items-center gap-2">
                    📈 Arthaved Nepse <span class="text-xs bg-emerald-900 text-emerald-300 px-2 py-1 rounded-full border border-emerald-700">Live Localhost</span>
                </h1>
                <p class="text-xs text-slate-400">Real-time Nepal Stock Exchange Market Depth & Order Book</p>
            </div>
            <div class="flex items-center gap-4">
                <div class="flex items-center gap-2 bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-700">
                    <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span class="text-xs font-medium text-emerald-400">Live Feed Active</span>
                </div>
                <div class="text-xs text-slate-400" id="nepal-time">NPT: --:--:--</div>
            </div>
        </div>
    </header>

    <main class="max-w-7xl mx-auto px-6 py-8">
        <!-- Controls -->
        <div class="bg-slate-800 border border-slate-700 rounded-xl p-5 mb-8 shadow-lg flex flex-col md:flex-row items-center justify-between gap-4">
            <div class="w-full md:w-auto flex items-center gap-3">
                <label class="text-sm font-medium text-slate-300">Select Symbol:</label>
                <select id="symbol-select" class="bg-slate-900 border border-slate-700 text-white px-4 py-2 rounded-lg font-bold focus:outline-none focus:border-emerald-500 w-full md:w-48">
                    <option value="NABIL">NABIL</option>
                </select>
            </div>
            <div class="flex items-center gap-4 w-full md:w-auto justify-end">
                <label class="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" id="auto-refresh" checked class="rounded bg-slate-900 border-slate-700 text-emerald-500 focus:ring-emerald-500">
                    <span class="text-sm text-slate-300">Auto Refresh (3s)</span>
                </label>
                <button onclick="fetchDepth()" class="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-medium text-sm transition shadow">
                    🔄 Refresh Now
                </button>
            </div>
        </div>

        <!-- Summary Cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
            <div class="bg-slate-800 border border-slate-700 rounded-xl p-5">
                <p class="text-xs text-slate-400 uppercase tracking-wider">Best Bid Price</p>
                <p class="text-2xl font-extrabold text-emerald-400 mt-1" id="best-bid">₨0.00</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-xl p-5">
                <p class="text-xs text-slate-400 uppercase tracking-wider">Best Ask Price</p>
                <p class="text-2xl font-extrabold text-rose-400 mt-1" id="best-ask">₨0.00</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-xl p-5">
                <p class="text-xs text-slate-400 uppercase tracking-wider">Spread</p>
                <p class="text-2xl font-extrabold text-sky-400 mt-1" id="spread">₨0.00</p>
            </div>
            <div class="bg-slate-800 border border-slate-700 rounded-xl p-5">
                <p class="text-xs text-slate-400 uppercase tracking-wider">Last Snapshot Time</p>
                <p class="text-sm font-semibold text-slate-200 mt-2" id="last-time">--:--:--</p>
            </div>
        </div>

        <!-- Market Depth Bids & Asks -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <!-- Bids Table -->
            <div class="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-lg">
                <div class="bg-emerald-950/40 px-6 py-4 border-b border-emerald-900/50 flex justify-between items-center">
                    <div>
                        <h2 class="text-lg font-bold text-emerald-400">Bids (Buy Orders)</h2>
                        <p class="text-xs text-emerald-300/80" id="total-bids-qty">Total Qty: 0</p>
                    </div>
                    <span class="text-xs bg-emerald-900/60 text-emerald-300 px-2.5 py-1 rounded border border-emerald-700">Buy Depth</span>
                </div>
                <div class="overflow-x-auto max-h-[400px]">
                    <table class="w-full text-left border-collapse">
                        <thead class="bg-slate-900/80 sticky top-0 text-xs text-slate-400 uppercase">
                            <tr>
                                <th class="px-6 py-3">Price (₨)</th>
                                <th class="px-6 py-3 text-right">Quantity</th>
                            </tr>
                        </thead>
                        <tbody id="bids-tbody" class="divide-y divide-slate-700/50 text-sm">
                            <tr><td colspan="2" class="px-6 py-4 text-center text-slate-500">Loading bids...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Asks Table -->
            <div class="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-lg">
                <div class="bg-rose-950/40 px-6 py-4 border-b border-rose-900/50 flex justify-between items-center">
                    <div>
                        <h2 class="text-lg font-bold text-rose-400">Asks (Sell Orders)</h2>
                        <p class="text-xs text-rose-300/80" id="total-asks-qty">Total Qty: 0</p>
                    </div>
                    <span class="text-xs bg-rose-900/60 text-rose-300 px-2.5 py-1 rounded border border-rose-700">Sell Depth</span>
                </div>
                <div class="overflow-x-auto max-h-[400px]">
                    <table class="w-full text-left border-collapse">
                        <thead class="bg-slate-900/80 sticky top-0 text-xs text-slate-400 uppercase">
                            <tr>
                                <th class="px-6 py-3">Price (₨)</th>
                                <th class="px-6 py-3 text-right">Quantity</th>
                            </tr>
                        </thead>
                        <tbody id="asks-tbody" class="divide-y divide-slate-700/50 text-sm">
                            <tr><td colspan="2" class="px-6 py-4 text-center text-slate-500">Loading asks...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    </main>

    <footer class="text-center py-6 text-xs text-slate-500 border-t border-slate-800 mt-12">
        Arthaved Nepse Localhost Engine &copy; 2026 | Real-time Nepal Stock Exchange Platform
    </footer>

    <script>
        let currentSymbol = "NABIL";

        async function fetchSymbols() {
            try {
                const res = await fetch('/api/symbols');
                const data = await res.json();
                const select = document.getElementById('symbol-select');
                select.innerHTML = '';
                data.symbols.forEach(s => {
                    const opt = document.createElement('option');
                    opt.value = s.symbol;
                    opt.textContent = `${s.symbol} - ${s.company_name}`;
                    if (s.symbol === currentSymbol) opt.selected = true;
                    select.appendChild(opt);
                });
            } catch (err) {
                console.error("Failed to fetch symbols", err);
            }
        }

        async function fetchDepth() {
            const select = document.getElementById('symbol-select');
            currentSymbol = select.value;
            try {
                const res = await fetch(`/api/depth/${currentSymbol}`);
                if (!res.ok) return;
                const d = await res.json();

                // Update summary
                const bestBid = d.bids && d.bids.length > 0 ? d.bids[0].price : 0;
                const bestAsk = d.asks && d.asks.length > 0 ? d.asks[0].price : 0;
                document.getElementById('best-bid').textContent = `₨${bestBid.toFixed(2)}`;
                document.getElementById('best-ask').textContent = `₨${bestAsk.toFixed(2)}`;
                document.getElementById('spread').textContent = `₨${(bestAsk - bestBid).toFixed(2)}`;
                document.getElementById('last-time').textContent = new Date(d.timestamp).toLocaleTimeString();

                document.getElementById('total-bids-qty').textContent = `Total Qty: ${d.total_bid_qty.toLocaleString()}`;
                document.getElementById('total-asks-qty').textContent = `Total Qty: ${d.total_ask_qty.toLocaleString()}`;

                // Bids table
                const bidsTbody = document.getElementById('bids-tbody');
                bidsTbody.innerHTML = '';
                if (d.bids && d.bids.length > 0) {
                    d.bids.forEach(b => {
                        bidsTbody.innerHTML += `
                            <tr class="hover:bg-slate-700/30 transition">
                                <td class="px-6 py-3 font-bold text-emerald-400">₨${b.price.toFixed(2)}</td>
                                <td class="px-6 py-3 text-right font-mono text-slate-200">${b.qty.toLocaleString()}</td>
                            </tr>
                        `;
                    });
                } else {
                    bidsTbody.innerHTML = `<tr><td colspan="2" class="px-6 py-4 text-center text-slate-500">No bids available</td></tr>`;
                }

                // Asks table
                const asksTbody = document.getElementById('asks-tbody');
                asksTbody.innerHTML = '';
                if (d.asks && d.asks.length > 0) {
                    d.asks.forEach(a => {
                        asksTbody.innerHTML += `
                            <tr class="hover:bg-slate-700/30 transition">
                                <td class="px-6 py-3 font-bold text-rose-400">₨${a.price.toFixed(2)}</td>
                                <td class="px-6 py-3 text-right font-mono text-slate-200">${a.qty.toLocaleString()}</td>
                            </tr>
                        `;
                    });
                } else {
                    asksTbody.innerHTML = `<tr><td colspan="2" class="px-6 py-4 text-center text-slate-500">No asks available</td></tr>`;
                }
            } catch (err) {
                console.error("Failed to fetch market depth", err);
            }
        }

        document.getElementById('symbol-select').addEventListener('change', fetchDepth);

        // Auto refresh loop
        setInterval(() => {
            if (document.getElementById('auto-refresh').checked) {
                fetchDepth();
            }
        }, 3000);

        // Clock
        setInterval(() => {
            const now = new Date();
            document.getElementById('nepal-time').textContent = `NPT: ${now.toLocaleTimeString()}`;
        }, 1000);

        // Init
        fetchSymbols().then(fetchDepth);
    </script>
</body>
</html>
"""

if __name__ == "__main__":
    init_db()

    # Start background collector thread
    t = threading.Thread(target=background_collector, daemon=True)
    t.start()

    with socketserver.TCPServer(("0.0.0.0", PORT), NepseHandler) as httpd:
        print(f"🚀 Arthaved Nepse Localhost Server running at http://localhost:{PORT}")
        print("Press Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n🛑 Shutting down server...")
