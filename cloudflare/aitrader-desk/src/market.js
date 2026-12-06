// Multi-source live & historical OHLC market data fetcher for Cloudflare Workers.
// Supports Forex, Gold/Silver/Oil, Crypto (Yahoo + Binance Vision fallback), and Indices.

export const INSTRUMENTS = [
  { symbol: "EURUSD=X", label: "EUR / USD", name_fa: "یورو / دلار", category: "فارکس", pip: 0.0001, digits: 5, spread_bps: 0.8 },
  { symbol: "GBPUSD=X", label: "GBP / USD", name_fa: "پوند / دلار", category: "فارکس", pip: 0.0001, digits: 5, spread_bps: 1.0 },
  { symbol: "USDJPY=X", label: "USD / JPY", name_fa: "دلار / ین ژاپن", category: "فارکس", pip: 0.01, digits: 3, spread_bps: 0.9 },
  { symbol: "USDCHF=X", label: "USD / CHF", name_fa: "دلار / فرانک سوئیس", category: "فارکس", pip: 0.0001, digits: 5, spread_bps: 1.0 },
  { symbol: "AUDUSD=X", label: "AUD / USD", name_fa: "دلار استرالیا / دلار", category: "فارکس", pip: 0.0001, digits: 5, spread_bps: 1.1 },
  { symbol: "GC=F", label: "XAU / USD (COMEX)", name_fa: "طلا (آتی کومکس)", category: "فلزات", pip: 0.1, digits: 2, spread_bps: 1.1 },
  { symbol: "SI=F", label: "XAG / USD", name_fa: "نقره", category: "فلزات", pip: 0.01, digits: 3, spread_bps: 2.0 },
  { symbol: "CL=F", label: "WTI Crude", name_fa: "نفت خام آمریکا", category: "انرژی", pip: 0.01, digits: 2, spread_bps: 2.5 },
  { symbol: "BTC-USD", label: "BTC / USD", name_fa: "بیت‌کوین", category: "کریپتو", pip: 1.0, digits: 2, spread_bps: 2.0, binance: "BTCUSDT" },
  { symbol: "ETH-USD", label: "ETH / USD", name_fa: "اتریوم", category: "کریپتو", pip: 0.1, digits: 2, spread_bps: 2.5, binance: "ETHUSDT" },
  { symbol: "SOL-USD", label: "SOL / USD", name_fa: "سولانا", category: "کریپتو", pip: 0.01, digits: 2, spread_bps: 3.0, binance: "SOLUSDT" },
  { symbol: "^GSPC", label: "S&P 500", name_fa: "شاخص S&P 500", category: "شاخص", pip: 0.25, digits: 2, spread_bps: 1.2 },
  { symbol: "^NDX", label: "Nasdaq 100", name_fa: "شاخص نزدک ۱۰۰", category: "شاخص", pip: 0.25, digits: 2, spread_bps: 1.2 },
  { symbol: "DX-Y.NYB", label: "DXY Index", name_fa: "شاخص دلار آمریکا", category: "شاخص", pip: 0.01, digits: 3, spread_bps: 1.5 },
];

export const TF_SECONDS = {
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

export function findInstrument(symbol) {
  const s = String(symbol || "EURUSD=X").trim().toUpperCase();
  const known = INSTRUMENTS.find((x) => x.symbol.toUpperCase() === s || x.label.replace(/\s+/g, "") === s);
  if (known) return known;
  return { symbol: symbol.trim(), label: symbol.trim(), name_fa: symbol.trim(), category: "سفارشی", pip: 0.0001, digits: 4, spread_bps: 1.5 };
}

export function sanitizeSymbol(sym) {
  const s = String(sym || "").trim();
  if (!/^[A-Za-z0-9.=^_-]{1,20}$/.test(s)) throw new Error("نماد نامعتبر است");
  return s;
}

export function activeSessions(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const h = d.getUTCHours();
  const fxOpen = (day === 0 && h >= 21) || (day >= 1 && day <= 4) || (day === 5 && h < 21);
  return {
    fx_open: fxOpen,
    asia: h >= 0 && h < 7,
    london: h >= 7 && h < 16,
    ny: h >= 12 && h < 21,
    rollover: h >= 21 && h <= 23,
    utc_hour: h,
  };
}

function resampleTo4h(bars1h) {
  const buckets = new Map();
  for (const b of bars1h) {
    const k = Math.floor(b.t / 14400) * 14400;
    const prev = buckets.get(k);
    if (!prev) {
      buckets.set(k, { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 });
    } else {
      prev.h = Math.max(prev.h, b.h);
      prev.l = Math.min(prev.l, b.l);
      prev.c = b.c;
      prev.v += b.v || 0;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.t - b.t);
}

async function fetchYahooChart(symbol, params) {
  const qs = new URLSearchParams(params).toString();
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  let lastErr = "Yahoo fetch failed";
  for (const host of hosts) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`;
      const r = await fetch(url, {
        headers: {
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          accept: "application/json",
        },
        cf: { cacheTtl: 25, cacheEverything: true },
      });
      if (!r.ok) { lastErr = `HTTP ${r.status}`; continue; }
      const j = await r.json();
      const res = j?.chart?.result?.[0];
      if (!res?.timestamp?.length) {
        lastErr = j?.chart?.error?.description || "Empty Yahoo result";
        continue;
      }
      const ts = res.timestamp;
      const q = res.indicators?.quote?.[0] || {};
      const out = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
        if (![o, h, l, c].every((x) => typeof x === "number" && Number.isFinite(x))) continue;
        out.push({
          t: ts[i],
          o: Number(o),
          h: Math.max(o, h, c),
          l: Math.min(o, l, c),
          c: Number(c),
          v: Number(q.volume?.[i] || 0),
        });
      }
      if (out.length) return { bars: out, meta: res.meta || {}, source: "yahoo" };
    } catch (e) {
      lastErr = String(e);
    }
  }
  throw new Error(lastErr);
}

async function fetchBinanceKlines(binanceSym, interval, startSec, endSec, limit = 1000) {
  const ivMap = { "15m": "15m", "1h": "1h", "4h": "4h", "1d": "1d" };
  const iv = ivMap[interval] || "1h";
  const u = new URL("https://data-api.binance.vision/api/v3/klines");
  u.searchParams.set("symbol", binanceSym);
  u.searchParams.set("interval", iv);
  u.searchParams.set("limit", String(Math.min(1000, limit)));
  if (startSec) u.searchParams.set("startTime", String(startSec * 1000));
  if (endSec) u.searchParams.set("endTime", String(endSec * 1000));
  const r = await fetch(u.toString(), { cf: { cacheTtl: 20, cacheEverything: true } });
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  const arr = await r.json();
  if (!Array.isArray(arr) || !arr.length) throw new Error("Empty Binance data");
  return {
    bars: arr.map((k) => ({
      t: Math.floor(k[0] / 1000),
      o: Number(k[1]),
      h: Number(k[2]),
      l: Number(k[3]),
      c: Number(k[4]),
      v: Number(k[5]),
    })),
    source: "binance",
  };
}

export async function fetchMarketBars(symbol, timeframe = "1h", opts = {}) {
  const sym = sanitizeSymbol(symbol);
  const tf = TF_SECONDS[timeframe] ? timeframe : "1h";
  const fetchIv = tf === "4h" ? "1h" : tf;
  const inst = findInstrument(sym);

  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = opts.startTs ? Math.floor(Date.parse(opts.startTs) / 1000) : null;
  const endSec = opts.endTs ? Math.floor(Date.parse(opts.endTs) / 1000) : nowSec;

  // Include warmup lookback (~240 bars) before startSec when backtesting custom windows
  const barSec = TF_SECONDS[tf];
  const warmupStart = startSec ? Math.max(946684800, startSec - 240 * barSec) : null;

  let params;
  if (warmupStart && Number.isFinite(warmupStart) && Number.isFinite(endSec) && endSec > warmupStart) {
    // Respect Yahoo intraday horizon limits cleanly
    const maxLookback = fetchIv === "15m" ? 55 * 86400 : fetchIv === "1h" ? 720 * 86400 : 20 * 365 * 86400;
    const p1 = Math.max(warmupStart, nowSec - maxLookback);
    params = { period1: String(p1), period2: String(Math.min(nowSec, endSec + barSec)), interval: fetchIv };
  } else {
    const defaultRange = fetchIv === "15m" ? "30d" : fetchIv === "1h" ? "180d" : "5y";
    params = { range: opts.range || defaultRange, interval: fetchIv };
  }

  let data;
  try {
    data = await fetchYahooChart(sym, params);
  } catch (yErr) {
    if (inst.binance) {
      data = await fetchBinanceKlines(inst.binance, tf, warmupStart, endSec, 1000);
    } else {
      throw yErr;
    }
  }

  let bars = tf === "4h" && data.source === "yahoo" ? resampleTo4h(data.bars) : data.bars;
  if (opts.closedOnly) {
    bars = bars.filter((b) => b.t + barSec <= nowSec);
  }
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2] || last;
  return {
    symbol: sym,
    instrument: inst,
    timeframe: tf,
    source: data.source,
    bars,
    last_price: last ? last.c : null,
    change_pct: last && prev && prev.c ? Number((((last.c - prev.c) / prev.c) * 100).toFixed(3)) : 0,
    sessions: activeSessions(),
  };
}
