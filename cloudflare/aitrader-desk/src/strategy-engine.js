// Safe Declarative Strategy DSL, Fast Indicator Engine, Causal Backtester, Trade X-Ray & Presets.
// Zero eval(). Every rule is evaluated causally on closed bars and fills on next bar open + cost.

export const ALLOWED_FIELDS = new Set([
  "open", "high", "low", "close", "volume",
  "ema9", "ema20", "ema50", "ema100", "ema200",
  "sma20", "sma50", "atr14", "rsi14", "rsi3", "adx14",
  "bb_mid", "bb_up", "bb_lo", "bb_z",
  "macd", "macd_sig", "macd_hist",
  "stoch_k", "stoch_d",
  "don_hi", "don_lo", "vwap",
  "bull_engulf", "bear_engulf", "pin_bull", "pin_bear",
]);

export const FIELD_LABELS_FA = {
  close: "قیمت بسته شدن", open: "قیمت باز شدن", high: "سقف کندل", low: "کف کندل",
  ema9: "EMA(9)", ema20: "EMA(20)", ema50: "EMA(50)", ema100: "EMA(100)", ema200: "EMA(200)",
  sma20: "SMA(20)", sma50: "SMA(50)", atr14: "ATR(14)", rsi14: "RSI(14)", rsi3: "RSI(3)",
  adx14: "ADX(14)", bb_mid: "میانه بولینگر", bb_up: "باند بالای بولینگر", bb_lo: "باند پایین بولینگر",
  bb_z: "Z-Score بولینگر", macd: "MACD", macd_sig: "سیگنال MACD", macd_hist: "هیستوگرام MACD",
  stoch_k: "استوکاستیک K", stoch_d: "استوکاستیک D", don_hi: "سقف دانچیان ۲۰", don_lo: "کف دانچیان ۲۰",
  vwap: "VWAP روزانه", bull_engulf: "انگلف صعودی", bear_engulf: "انگلف نزولی",
  pin_bull: "پین‌بار صعودی", pin_bear: "پین‌بار نزولی",
};

export const OP_LABELS_FA = {
  gt: "بزرگ‌تر از", lt: "کوچک‌تر از", gte: "بزرگ‌تر مساوی", lte: "کوچک‌تر مساوی",
  cross_above: "عبور رو به بالا از", cross_below: "عبور رو به پایین از",
  rising: "در حال افزایش", falling: "در حال کاهش",
};

export const PRESET_STRATEGIES = [
  {
    id: "preset_emad_h1_v2",
    name: "مدل پیشنهادی عماد v2.1 (اجماع روند + ADX)",
    description: "مدل پرچم‌دار پلتفرم: هم‌جهت با روند بلندمدت EMA200، تایید مومنتوم EMA20/50 و قدرت روند ADX>18، بدون معامله در ساعات رول‌اور، سیو سود در +1R و تارگت 2.5R.",
    symbol: "EURUSD=X",
    timeframe: "1h",
    spec: {
      symbol: "EURUSD=X",
      timeframe: "1h",
      direction: "both",
      entry: {
        logic: "AND",
        long: [
          { left: "close", op: "gt", right: "ema200" },
          { left: "ema20", op: "gt", right: "ema50" },
          { left: "macd_hist", op: "gt", right: 0 },
          { left: "rsi14", op: "lt", right: 68 },
          { left: "adx14", op: "gt", right: 18 },
        ],
        short: [
          { left: "close", op: "lt", right: "ema200" },
          { left: "ema20", op: "lt", right: "ema50" },
          { left: "macd_hist", op: "lt", right: 0 },
          { left: "rsi14", op: "gt", right: 32 },
          { left: "adx14", op: "gt", right: 18 },
        ],
      },
      filters: { exclude_hours_utc: [21, 22, 23], sessions: ["asia", "london", "ny"] },
      risk: {
        initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 1.8,
        take_profit_rr: 2.5, partial_at_r: 1.0, partial_pct: 50, move_sl_be: true,
        trailing_atr: 0, time_stop_bars: 72, dd_throttle_pct: 6, dd_halt_pct: 12,
        cooldown_bars: 3, spread_bps: 0.9, slippage_bps: 0.25,
      },
    },
  },
  {
    id: "preset_pullback_sniper",
    name: "شکار پولبک در جهت روند (EMA200 + بولینگر)",
    description: "ورود در اصلاح‌های کوتاه به ناحیهٔ ارزش در جهت روند اصلی EMA50/200 با تایید مومنتوم RSI و نسبت ریسک به ریوارد ۲٫۲.",
    symbol: "GC=F",
    timeframe: "1h",
    spec: {
      symbol: "GC=F",
      timeframe: "1h",
      direction: "both",
      entry: {
        logic: "AND",
        long: [
          { left: "ema50", op: "gt", right: "ema200" },
          { left: "close", op: "gt", right: "ema200" },
          { left: "bb_z", op: "lt", right: -0.6 },
          { left: "rsi14", op: "rising", right: 1 },
        ],
        short: [
          { left: "ema50", op: "lt", right: "ema200" },
          { left: "close", op: "lt", right: "ema200" },
          { left: "bb_z", op: "gt", right: 0.6 },
          { left: "rsi14", op: "falling", right: 1 },
        ],
      },
      filters: { exclude_hours_utc: [21, 22, 23], sessions: ["london", "ny"] },
      risk: {
        initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 1.6,
        take_profit_rr: 2.2, partial_at_r: 1.0, partial_pct: 50, move_sl_be: true,
        trailing_atr: 0, time_stop_bars: 48, dd_throttle_pct: 6, dd_halt_pct: 12,
        cooldown_bars: 4, spread_bps: 1.2, slippage_bps: 0.3,
      },
    },
  },
  {
    id: "preset_london_breakout",
    name: "شکست کانال دانچیان در سشن لندن و نیویورک",
    description: "شکار حرکت‌های جهت‌دار پرقدرت هنگام شکست سقف/کف ۲۰ کندل اخیر در ساعات نقدینگی لندن و نیویورک.",
    symbol: "GBPUSD=X",
    timeframe: "1h",
    spec: {
      symbol: "GBPUSD=X",
      timeframe: "1h",
      direction: "both",
      entry: {
        logic: "AND",
        long: [
          { left: "close", op: "cross_above", right: "don_hi" },
          { left: "ema20", op: "gt", right: "ema50" },
          { left: "adx14", op: "gt", right: 20 },
        ],
        short: [
          { left: "close", op: "cross_below", right: "don_lo" },
          { left: "ema20", op: "lt", right: "ema50" },
          { left: "adx14", op: "gt", right: 20 },
        ],
      },
      filters: { exclude_hours_utc: [21, 22, 23], sessions: ["london", "ny"] },
      risk: {
        initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 1.8,
        take_profit_rr: 2.8, partial_at_r: 1.0, partial_pct: 50, move_sl_be: true,
        trailing_atr: 2.0, time_stop_bars: 60, dd_throttle_pct: 6, dd_halt_pct: 12,
        cooldown_bars: 4, spread_bps: 1.0, slippage_bps: 0.3,
      },
    },
  },
  {
    id: "preset_mean_reversion_range",
    name: "بازگشت به میانگین بولینگر (بازار رنج ADX<24)",
    description: "در بازارهای رنج که ADX پایین است، پس از خروج افراطی از باند بولینگر به سمت تعادل معامله می‌گیرد.",
    symbol: "EURUSD=X",
    timeframe: "1h",
    spec: {
      symbol: "EURUSD=X",
      timeframe: "1h",
      direction: "both",
      entry: {
        logic: "AND",
        long: [
          { left: "adx14", op: "lt", right: 24 },
          { left: "bb_z", op: "lt", right: -1.8 },
          { left: "rsi14", op: "lt", right: 35 },
        ],
        short: [
          { left: "adx14", op: "lt", right: 24 },
          { left: "bb_z", op: "gt", right: 1.8 },
          { left: "rsi14", op: "gt", right: 65 },
        ],
      },
      filters: { exclude_hours_utc: [21, 22, 23], sessions: ["asia", "london", "ny"] },
      risk: {
        initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 1.5,
        take_profit_rr: 1.8, partial_at_r: 0.9, partial_pct: 50, move_sl_be: true,
        trailing_atr: 0, time_stop_bars: 36, dd_throttle_pct: 6, dd_halt_pct: 12,
        cooldown_bars: 3, spread_bps: 0.9, slippage_bps: 0.25,
      },
    },
  },
  {
    id: "preset_crypto_trend_rider",
    name: "روندگیر و دنباله‌رو پیش‌رونده (کریپتو و طلا 4H)",
    description: "مدل روندگیر با توقف متحرک (Trailing Stop) روی ۴ساعته مناسب روندهای کشیدهٔ بیت‌کوین و طلا.",
    symbol: "BTC-USD",
    timeframe: "4h",
    spec: {
      symbol: "BTC-USD",
      timeframe: "4h",
      direction: "both",
      entry: {
        logic: "AND",
        long: [
          { left: "ema20", op: "gt", right: "ema50" },
          { left: "ema50", op: "gt", right: "ema200" },
          { left: "close", op: "gt", right: "ema20" },
          { left: "macd_hist", op: "gt", right: 0 },
        ],
        short: [
          { left: "ema20", op: "lt", right: "ema50" },
          { left: "ema50", op: "lt", right: "ema200" },
          { left: "close", op: "lt", right: "ema20" },
          { left: "macd_hist", op: "lt", right: 0 },
        ],
      },
      filters: { exclude_hours_utc: [], sessions: ["asia", "london", "ny"] },
      risk: {
        initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 2.0,
        take_profit_rr: 3.2, partial_at_r: 1.2, partial_pct: 40, move_sl_be: true,
        trailing_atr: 2.2, time_stop_bars: 96, dd_throttle_pct: 6, dd_halt_pct: 15,
        cooldown_bars: 2, spread_bps: 2.0, slippage_bps: 0.5,
      },
    },
  },
];

// ------------------------------------------------------------------ Indicators (causal)

function emaArr(arr, n) {
  const out = new Array(arr.length).fill(NaN);
  const k = 2 / (n + 1);
  let sum = 0;
  let count = 0;
  let prev = NaN;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (!Number.isFinite(v)) continue;
    if (!Number.isFinite(prev)) {
      sum += v;
      count++;
      if (count === n) {
        prev = sum / n;
        out[i] = prev;
      }
    } else {
      prev = prev + k * (v - prev);
      out[i] = prev;
    }
  }
  return out;
}

function smaArr(arr, n) {
  const out = new Array(arr.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= n) sum -= arr[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

function rmaArr(arr, n) {
  const out = new Array(arr.length).fill(NaN);
  let sum = 0;
  let prev = NaN;
  for (let i = 0; i < arr.length; i++) {
    const v = Number.isFinite(arr[i]) ? arr[i] : 0;
    if (!Number.isFinite(prev)) {
      sum += v;
      if (i >= n - 1) { prev = sum / n; out[i] = prev; }
    } else {
      prev = prev + (v - prev) / n;
      out[i] = prev;
    }
  }
  return out;
}

export function computeIndicators(bars) {
  const n = bars.length;
  const open = bars.map((b) => b.o);
  const high = bars.map((b) => b.h);
  const low = bars.map((b) => b.l);
  const close = bars.map((b) => b.c);
  const volume = bars.map((b) => b.v || 0);

  // ATR(14) & ADX(14)
  const tr = new Array(n).fill(0);
  const pDm = new Array(n).fill(0);
  const mDm = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) { tr[0] = high[0] - low[0]; continue; }
    tr[i] = Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]));
    const up = high[i] - high[i - 1];
    const dn = low[i - 1] - low[i];
    pDm[i] = up > dn && up > 0 ? up : 0;
    mDm[i] = dn > up && dn > 0 ? dn : 0;
  }
  const atr14 = rmaArr(tr, 14);
  const smP = rmaArr(pDm, 14);
  const smM = rmaArr(mDm, 14);
  const dx = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(atr14[i]) || atr14[i] <= 0) continue;
    const pdi = 100 * (smP[i] / atr14[i]);
    const mdi = 100 * (smM[i] / atr14[i]);
    dx[i] = pdi + mdi > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
  }
  const adx14 = rmaArr(dx, 14);

  function rsiCalc(period) {
    const up = new Array(n).fill(0);
    const dn = new Array(n).fill(0);
    for (let i = 1; i < n; i++) {
      const d = close[i] - close[i - 1];
      up[i] = d > 0 ? d : 0;
      dn[i] = d < 0 ? -d : 0;
    }
    const au = rmaArr(up, period);
    const ad = rmaArr(dn, period);
    return close.map((_, i) => {
      if (!Number.isFinite(au[i]) || !Number.isFinite(ad[i])) return 50;
      if (ad[i] === 0) return au[i] > 0 ? 100 : 50;
      return 100 - 100 / (1 + au[i] / ad[i]);
    });
  }

  const ema9 = emaArr(close, 9);
  const ema20 = emaArr(close, 20);
  const ema50 = emaArr(close, 50);
  const ema100 = emaArr(close, 100);
  const ema200 = emaArr(close, 200);
  const sma20 = smaArr(close, 20);
  const sma50 = smaArr(close, 50);
  const rsi14 = rsiCalc(14);
  const rsi3 = rsiCalc(3);

  // Bollinger (20, 2)
  const bb_mid = sma20;
  const bb_up = new Array(n).fill(NaN);
  const bb_lo = new Array(n).fill(NaN);
  const bb_z = new Array(n).fill(0);
  for (let i = 19; i < n; i++) {
    let ss = 0;
    for (let k = i - 19; k <= i; k++) ss += (close[k] - bb_mid[i]) ** 2;
    const sd = Math.sqrt(ss / 20);
    bb_up[i] = bb_mid[i] + 2 * sd;
    bb_lo[i] = bb_mid[i] - 2 * sd;
    bb_z[i] = sd > 0 ? (close[i] - bb_mid[i]) / sd : 0;
  }

  // MACD (12, 26, 9)
  const e12 = emaArr(close, 12);
  const e26 = emaArr(close, 26);
  const macd = close.map((_, i) => (Number.isFinite(e12[i]) && Number.isFinite(e26[i]) ? e12[i] - e26[i] : NaN));
  const macd_sig = emaArr(macd.map((x) => (Number.isFinite(x) ? x : 0)), 9);
  const macd_hist = close.map((_, i) => (Number.isFinite(macd[i]) && Number.isFinite(macd_sig[i]) ? macd[i] - macd_sig[i] : NaN));

  // Stochastic (14, 3, 3)
  const rawK = new Array(n).fill(50);
  for (let i = 13; i < n; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - 13; k <= i; k++) { hi = Math.max(hi, high[k]); lo = Math.min(lo, low[k]); }
    rawK[i] = hi > lo ? (100 * (close[i] - lo)) / (hi - lo) : 50;
  }
  const stoch_k = smaArr(rawK, 3);
  const stoch_d = smaArr(stoch_k.map((x) => (Number.isFinite(x) ? x : 50)), 3);

  // Shifted Donchian 20 (strictly prior 20 bars, zero lookahead)
  const don_hi = new Array(n).fill(NaN);
  const don_lo = new Array(n).fill(NaN);
  for (let i = 20; i < n; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - 20; k < i; k++) { hi = Math.max(hi, high[k]); lo = Math.min(lo, low[k]); }
    don_hi[i] = hi;
    don_lo[i] = lo;
  }

  // Session UTC VWAP / TWAP
  const vwap = new Array(n).fill(NaN);
  let curDay = -1, pv = 0, vv = 0;
  for (let i = 0; i < n; i++) {
    const day = Math.floor(bars[i].t / 86400);
    if (day !== curDay) { curDay = day; pv = 0; vv = 0; }
    const tp = (high[i] + low[i] + close[i]) / 3;
    const w = volume[i] > 0 ? volume[i] : 1;
    pv += tp * w; vv += w;
    vwap[i] = pv / vv;
  }

  // Candlestick signals
  const bull_engulf = new Array(n).fill(0);
  const bear_engulf = new Array(n).fill(0);
  const pin_bull = new Array(n).fill(0);
  const pin_bear = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const body = Math.abs(close[i] - open[i]);
    const pbody = Math.abs(close[i - 1] - open[i - 1]);
    const rng = high[i] - low[i];
    if (close[i] > open[i] && close[i - 1] < open[i - 1] && close[i] >= open[i - 1] && open[i] <= close[i - 1] && body > pbody) bull_engulf[i] = 1;
    if (close[i] < open[i] && close[i - 1] > open[i - 1] && close[i] <= open[i - 1] && open[i] >= close[i - 1] && body > pbody) bear_engulf[i] = 1;
    if (rng > 0) {
      const lower = Math.min(open[i], close[i]) - low[i];
      const upper = high[i] - Math.max(open[i], close[i]);
      if (lower >= 2 * body && lower >= 0.55 * rng) pin_bull[i] = 1;
      if (upper >= 2 * body && upper >= 0.55 * rng) pin_bear[i] = 1;
    }
  }

  return {
    open, high, low, close, volume,
    ema9, ema20, ema50, ema100, ema200, sma20, sma50,
    atr14, rsi14, rsi3, adx14,
    bb_mid, bb_up, bb_lo, bb_z,
    macd, macd_sig, macd_hist,
    stoch_k, stoch_d, don_hi, don_lo, vwap,
    bull_engulf, bear_engulf, pin_bull, pin_bear,
  };
}

// ------------------------------------------------------------------ Rule evaluation

function valAt(ind, operand, i) {
  if (typeof operand === "number") return operand;
  const arr = ALLOWED_FIELDS.has(operand) ? ind[operand] : null;
  return arr ? arr[i] : NaN;
}

function fmtNum(v) {
  if (!Number.isFinite(v)) return "–";
  const abs = Math.abs(v);
  if (abs >= 100) return v.toFixed(2);
  if (abs >= 1) return v.toFixed(4);
  return v.toFixed(5);
}

export function describeRuleFa(rule) {
  const l = FIELD_LABELS_FA[rule.left] || rule.left;
  const o = OP_LABELS_FA[rule.op] || rule.op;
  if (rule.op === "rising" || rule.op === "falling") return `${l} ${o}`;
  const r = typeof rule.right === "number" ? rule.right : (FIELD_LABELS_FA[rule.right] || rule.right);
  return `${l} ${o} ${r}`;
}

function evalRule(ind, rule, i) {
  const lv = valAt(ind, rule.left, i);
  if (!Number.isFinite(lv)) return { ok: false, note: "" };
  const lName = FIELD_LABELS_FA[rule.left] || rule.left;
  if (rule.op === "rising" || rule.op === "falling") {
    const lag = Math.max(1, Math.min(10, Number(rule.right) || 1));
    if (i < lag) return { ok: false, note: "" };
    const prev = valAt(ind, rule.left, i - lag);
    if (!Number.isFinite(prev)) return { ok: false, note: "" };
    const ok = rule.op === "rising" ? lv > prev : lv < prev;
    return { ok, note: `${lName} = ${fmtNum(lv)} (${OP_LABELS_FA[rule.op]} از ${fmtNum(prev)})` };
  }
  const rv = valAt(ind, rule.right, i);
  if (!Number.isFinite(rv)) return { ok: false, note: "" };
  const rName = typeof rule.right === "number" ? String(rule.right) : `${FIELD_LABELS_FA[rule.right] || rule.right} (${fmtNum(rv)})`;

  if (rule.op === "cross_above" || rule.op === "cross_below") {
    if (i < 1) return { ok: false, note: "" };
    const lp = valAt(ind, rule.left, i - 1);
    const rp = valAt(ind, rule.right, i - 1);
    if (!Number.isFinite(lp) || !Number.isFinite(rp)) return { ok: false, note: "" };
    const ok = rule.op === "cross_above" ? (lp <= rp && lv > rv) : (lp >= rp && lv < rv);
    return { ok, note: `${lName} (${fmtNum(lv)}) ${OP_LABELS_FA[rule.op]} ${rName}` };
  }
  const ops = { gt: lv > rv, lt: lv < rv, gte: lv >= rv, lte: lv <= rv };
  const ok = Boolean(ops[rule.op]);
  return { ok, note: `${lName} (${fmtNum(lv)}) ${OP_LABELS_FA[rule.op] || rule.op} ${rName}` };
}

function barSessionOk(tSec, filters) {
  if (!filters) return true;
  const h = new Date(tSec * 1000).getUTCHours();
  if (Array.isArray(filters.exclude_hours_utc) && filters.exclude_hours_utc.includes(h)) return false;
  if (Array.isArray(filters.sessions) && filters.sessions.length && filters.sessions.length < 3) {
    const inAsia = h >= 0 && h < 7;
    const inLondon = h >= 7 && h < 16;
    const inNy = h >= 12 && h < 21;
    const match = (filters.sessions.includes("asia") && inAsia)
      || (filters.sessions.includes("london") && inLondon)
      || (filters.sessions.includes("ny") && inNy);
    if (!match) return false;
  }
  return true;
}

export function evaluateSignalAt(ind, bars, spec, i) {
  const entry = spec.entry || {};
  const filters = spec.filters || {};
  if (!barSessionOk(bars[i].t, filters)) return { side: 0, reasons: [] };
  const dir = spec.direction || "both";
  const logic = (entry.logic || "AND").toUpperCase();

  function checkSide(rules) {
    if (!Array.isArray(rules) || !rules.length) return { ok: false, reasons: [] };
    const res = rules.map((r) => evalRule(ind, r, i));
    const ok = logic === "OR" ? res.some((x) => x.ok) : res.every((x) => x.ok);
    return { ok, reasons: res.filter((x) => x.ok).map((x) => x.note) };
  }

  if (dir !== "short_only") {
    const L = checkSide(entry.long);
    if (L.ok) return { side: 1, reasons: L.reasons };
  }
  if (dir !== "long_only") {
    const S = checkSide(entry.short);
    if (S.ok) return { side: -1, reasons: S.reasons };
  }
  return { side: 0, reasons: [] };
}

// ------------------------------------------------------------------ Backtester + Trade X-Ray

export function computeStopDist(ind, i, side, risk) {
  const price = ind.close[i];
  const atr = Number.isFinite(ind.atr14[i]) && ind.atr14[i] > 0 ? ind.atr14[i] : price * 0.005;
  const stType = risk.stop_type || "atr";
  const mult = Math.max(0.4, Math.min(8.0, Number(risk.stop_mult) || 1.8));
  if (stType === "pct") return Math.max(price * (mult / 100), atr * 0.5);
  return Math.max(atr * mult, price * 0.0002);
}

export function runBacktest(bars, spec, opts = {}) {
  if (!bars || bars.length < 30) {
    return { error: "حداقل ۳۰ کندل برای بک‌تست نیاز است.", stats: { trades: 0 }, trades: [], equity: [] };
  }
  const ind = computeIndicators(bars);
  const risk = { ...(PRESET_STRATEGIES[0].spec.risk), ...(spec.risk || {}), ...(opts.risk || {}) };

  const startSec = opts.startTs ? Math.floor(Date.parse(opts.startTs) / 1000) : bars[Math.min(200, Math.floor(bars.length * 0.15))].t;
  const endSec = opts.endTs ? Math.floor(Date.parse(opts.endTs) / 1000) : bars[bars.length - 1].t;
  let startIdx = bars.findIndex((b) => b.t >= startSec);
  if (startIdx < 20) startIdx = Math.min(20, bars.length - 3);
  let endIdx = bars.length - 1;
  while (endIdx > startIdx && bars[endIdx].t > endSec) endIdx--;
  if (endIdx - startIdx < 5) {
    return { error: "در بازهٔ زمانی انتخاب‌شده کندل کافی وجود ندارد.", stats: { trades: 0 }, trades: [], equity: [] };
  }

  const initEq = Math.max(100, Number(risk.initial_capital) || 10000);
  const spreadFrac = (Number(risk.spread_bps) || 0.9) / 10000;
  const slipFrac = (Number(risk.slippage_bps) || 0.25) / 10000;
  const baseRf = Math.max(0.0005, Math.min(0.10, (Number(risk.risk_per_trade_pct) || 0.5) / 100));
  const ddTh = (Number(risk.dd_throttle_pct) || 6) / 100;
  const ddHa = (Number(risk.dd_halt_pct) || 12) / 100;
  const rrTarget = Math.max(0.5, Math.min(10, Number(risk.take_profit_rr) || 2.5));
  const partAtR = Number(risk.partial_at_r) || 1.0;
  const partFrac = Math.max(0, Math.min(0.9, (Number(risk.partial_pct) ?? 50) / 100));
  const moveBe = risk.move_sl_be !== false;
  const trailAtr = Math.max(0, Number(risk.trailing_atr) || 0);
  const timeStop = Math.max(2, Math.min(500, Number(risk.time_stop_bars) || 72));
  const cooldown = Math.max(0, Math.min(48, Number(risk.cooldown_bars) ?? 3));

  let equity = initEq;
  let peak = initEq;
  const trades = [];
  const eqCurve = [{ t: bars[startIdx].t, equity: initEq, dd: 0 }];

  let i = startIdx;
  while (i < endIdx - 1) {
    const dd = 1 - equity / peak;
    if (dd >= ddHa) { i++; continue; }
    const sig = evaluateSignalAt(ind, bars, spec, i);
    if (sig.side === 0) { i++; continue; }

    const rf = dd >= ddTh ? baseRf * 0.5 : baseRf;
    const stopDist = computeStopDist(ind, i, sig.side, risk);
    const openNext = bars[i + 1].o;
    const costPerUnit = openNext * (spreadFrac / 2 + slipFrac);
    const entryPx = openNext + sig.side * costPerUnit;
    let stopPx = entryPx - sig.side * stopDist;
    const stop0 = stopPx;
    const tp1Px = entryPx + sig.side * partAtR * stopDist;
    const tp2Px = entryPx + sig.side * rrTarget * stopDist;
    const riskUsd = equity * rf;
    const units = riskUsd / stopDist;

    let partial = false;
    let realizedR = 0;
    let remFrac = 1.0;
    let mfeR = 0;
    let maeR = 0;
    let exitIdx = Math.min(endIdx, i + timeStop);
    let exitPx = bars[exitIdx].c;
    let exitReason = "time";
    let exitNoteFa = `پس از ${timeStop} کندل بدون رسیدن به تارگت یا حد ضرر در پایان پنجره زمانی بسته شد`;

    for (let j = i + 1; j <= Math.min(endIdx, i + timeStop); j++) {
      const b = bars[j];
      const favMove = sig.side > 0 ? (b.h - entryPx) / stopDist : (entryPx - b.l) / stopDist;
      const advMove = sig.side > 0 ? (b.l - entryPx) / stopDist : (entryPx - b.h) / stopDist;
      mfeR = Math.max(mfeR, favMove);
      maeR = Math.min(maeR, advMove);

      // 1) Worst-case stop check first inside the bar
      if ((sig.side > 0 && b.l <= stopPx) || (sig.side < 0 && b.h >= stopPx)) {
        exitIdx = j;
        exitPx = stopPx;
        if (j > i + 1 && ((sig.side > 0 && b.o < stopPx) || (sig.side < 0 && b.o > stopPx))) exitPx = b.o;
        exitPx -= sig.side * (openNext * slipFrac);
        realizedR += remFrac * sig.side * (exitPx - entryPx) / stopDist;
        if (partial && moveBe) {
          exitReason = "breakeven";
          exitNoteFa = `ابتدا ${Math.round(partFrac * 100)}٪ در TP1 (+${partAtR}R) ذخیره شد و استاپ به سر‌به‌سر آمد؛ باقی معامله روی نقطه ورود بسته شد.`;
        } else if (trailAtr > 0 && ((sig.side > 0 && stopPx > stop0) || (sig.side < 0 && stopPx < stop0))) {
          exitReason = "trailing";
          exitNoteFa = `حد ضرر متحرک (Trailing ${trailAtr}×ATR) پس از حرکت سودده فعال و سود معامله قفل شد.`;
        } else {
          exitReason = "stop";
          exitNoteFa = `قیمت به حد ضرر ساختاری (${fmtNum(stopPx)}) برخورد کرد تا جلوی زیان بزرگ‌تر گرفته شود.`;
        }
        break;
      }

      // 2) Target TP2 check
      if ((sig.side > 0 && b.h >= tp2Px) || (sig.side < 0 && b.l <= tp2Px)) {
        exitIdx = j;
        exitPx = tp2Px;
        realizedR += remFrac * sig.side * (tp2Px - entryPx) / stopDist;
        exitReason = "target";
        exitNoteFa = partial
          ? `۵۰٪ در +${partAtR}R سیو شد و باقی معامله دقیقاً به تارگت نهایی (+${rrTarget}R) رسید.`
          : `معامله مستقیماً به تارگت نهایی (+${rrTarget}R) رسید.`;
        break;
      }

      // 3) Partial TP1 + Move to Breakeven
      if (!partial && partFrac > 0 && ((sig.side > 0 && b.h >= tp1Px) || (sig.side < 0 && b.l <= tp1Px))) {
        realizedR += partFrac * partAtR;
        remFrac -= partFrac;
        partial = true;
        if (moveBe) stopPx = entryPx + sig.side * costPerUnit;
      }

      // 4) Optional Trailing Stop update at close
      if (trailAtr > 0 && Number.isFinite(ind.atr14[j])) {
        const cand = b.c - sig.side * trailAtr * ind.atr14[j];
        if (sig.side > 0 && cand > stopPx && b.c > entryPx) stopPx = cand;
        if (sig.side < 0 && cand < stopPx && b.c < entryPx) stopPx = cand;
      }

      // 5) Time exit at horizon end
      if (j === Math.min(endIdx, i + timeStop)) {
        exitIdx = j;
        exitPx = b.c - sig.side * (openNext * (spreadFrac / 2));
        realizedR += remFrac * sig.side * (exitPx - entryPx) / stopDist;
        exitReason = "time";
        break;
      }
    }

    const pnlUsd = riskUsd * realizedR;
    const spreadCostUsd = units * openNext * (spreadFrac + 2 * slipFrac);
    equity += pnlUsd;
    peak = Math.max(peak, equity);
    eqCurve.push({ t: bars[exitIdx].t, equity: Number(equity.toFixed(2)), dd: Number((equity / peak - 1).toFixed(4)) });

    trades.push({
      id: `tr_${trades.length + 1}`,
      side: sig.side > 0 ? "LONG" : "SHORT",
      signal_idx: i,
      entry_idx: i + 1,
      exit_idx: exitIdx,
      signal_time: new Date(bars[i].t * 1000).toISOString(),
      entry_time: new Date(bars[i + 1].t * 1000).toISOString(),
      exit_time: new Date(bars[exitIdx].t * 1000).toISOString(),
      entry: entryPx,
      exit: exitPx,
      stop0,
      tp1: tp1Px,
      tp2: tp2Px,
      bars_held: exitIdx - (i + 1) + 1,
      risk_pct: Number((rf * 100).toFixed(2)),
      risk_usd: Number(riskUsd.toFixed(2)),
      spread_cost_usd: Number(spreadCostUsd.toFixed(2)),
      pnl_usd: Number(pnlUsd.toFixed(2)),
      r_multiple: Number(realizedR.toFixed(2)),
      mfe_r: Number(mfeR.toFixed(2)),
      mae_r: Number(maeR.toFixed(2)),
      reason_exit: exitReason,
      entry_reasons_fa: sig.reasons,
      exit_reason_fa: exitNoteFa,
      equity_after: Number(equity.toFixed(2)),
    });

    i = exitIdx + Math.max(1, cooldown);
  }

  const stats = summarizeStats(trades, eqCurve, initEq, bars[startIdx].t, bars[endIdx].t);
  const mc = quickMonteCarlo(trades, initEq);
  return { stats, trades, equity: eqCurve, monte_carlo: mc, start_ts: new Date(bars[startIdx].t * 1000).toISOString(), end_ts: new Date(bars[endIdx].t * 1000).toISOString() };
}

function summarizeStats(trades, eqCurve, initEq, t0, t1) {
  const n = trades.length;
  const years = Math.max((t1 - t0) / (365.25 * 86400), 1 / 365);
  if (!n) return { trades: 0, total_return_pct: 0, final_equity: initEq, max_dd_pct: 0, win_rate: 0, avg_r: 0, profit_factor: 0, sharpe: 0 };
  const rs = trades.map((t) => t.r_multiple);
  const pnls = trades.map((t) => t.pnl_usd);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r <= 0);
  const grossW = pnls.filter((p) => p > 0).reduce((a, b) => a + b, 0);
  const grossL = Math.abs(pnls.filter((p) => p <= 0).reduce((a, b) => a + b, 0));
  const finalEq = trades[n - 1].equity_after;
  const totalRet = (finalEq / initEq - 1) * 100;
  const maxDd = Math.min(...eqCurve.map((p) => p.dd)) * 100;
  const meanR = rs.reduce((a, b) => a + b, 0) / n;
  const sdR = n > 1 ? Math.sqrt(rs.reduce((a, b) => a + (b - meanR) ** 2, 0) / (n - 1)) : 0;
  const tradesPerYr = n / years;
  const sharpe = sdR > 0 ? (meanR / sdR) * Math.sqrt(tradesPerYr) : 0;

  let curLoss = 0, maxLossStreak = 0, curWin = 0, maxWinStreak = 0;
  const reasons = {};
  for (const t of trades) {
    if (t.pnl_usd > 0) { curWin++; maxWinStreak = Math.max(maxWinStreak, curWin); curLoss = 0; }
    else { curLoss++; maxLossStreak = Math.max(maxLossStreak, curLoss); curWin = 0; }
    reasons[t.reason_exit] = (reasons[t.reason_exit] || 0) + 1;
  }
  const split = Math.floor(n * 0.7);
  const isAvgR = split > 0 ? rs.slice(0, split).reduce((a, b) => a + b, 0) / split : 0;
  const oosAvgR = n - split > 0 ? rs.slice(split).reduce((a, b) => a + b, 0) / (n - split) : 0;

  return {
    trades: n,
    years: Number(years.toFixed(2)),
    final_equity: Number(finalEq.toFixed(2)),
    total_return_pct: Number(totalRet.toFixed(2)),
    cagr_pct: Number(((Math.pow(Math.max(0.01, finalEq / initEq), 1 / years) - 1) * 100).toFixed(2)),
    win_rate: Number(((wins.length / n) * 100).toFixed(1)),
    avg_r: Number(meanR.toFixed(3)),
    profit_factor: grossL > 0 ? Number((grossW / grossL).toFixed(2)) : (grossW > 0 ? 99 : 0),
    sharpe: Number(sharpe.toFixed(2)),
    max_dd_pct: Number(maxDd.toFixed(2)),
    max_losing_streak: maxLossStreak,
    max_winning_streak: maxWinStreak,
    avg_mfe_r: Number((trades.reduce((a, t) => a + t.mfe_r, 0) / n).toFixed(2)),
    avg_mae_r: Number((trades.reduce((a, t) => a + t.mae_r, 0) / n).toFixed(2)),
    exit_reasons: reasons,
    is_avg_r: Number(isAvgR.toFixed(3)),
    oos_avg_r: Number(oosAvgR.toFixed(3)),
  };
}

function quickMonteCarlo(trades, initEq, paths = 350) {
  if (trades.length < 8) return null;
  const rets = trades.map((t) => (t.risk_usd / Math.max(100, t.equity_after - t.pnl_usd)) * t.r_multiple);
  const horizon = Math.min(trades.length, 100);
  const finals = [], maxDds = [];
  let seed = 1337;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let p = 0; p < paths; p++) {
    let eq = initEq, pk = initEq, mdd = 0;
    for (let k = 0; k < horizon; k++) {
      eq *= Math.max(0.05, 1 + rets[Math.floor(rand() * rets.length)]);
      pk = Math.max(pk, eq);
      mdd = Math.min(mdd, eq / pk - 1);
    }
    finals.push(eq / initEq - 1);
    maxDds.push(mdd);
  }
  finals.sort((a, b) => a - b);
  maxDds.sort((a, b) => a - b);
  return {
    horizon_trades: horizon,
    median_return_pct: Number((finals[Math.floor(paths * 0.5)] * 100).toFixed(1)),
    p10_return_pct: Number((finals[Math.floor(paths * 0.1)] * 100).toFixed(1)),
    p90_return_pct: Number((finals[Math.floor(paths * 0.9)] * 100).toFixed(1)),
    p95_max_dd_pct: Number((maxDds[Math.floor(paths * 0.05)] * 100).toFixed(1)),
    p_loss_pct: Number(((finals.filter((x) => x < 0).length / paths) * 100).toFixed(1)),
  };
}
