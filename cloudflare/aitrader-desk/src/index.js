// aitrader-desk: live status page, owner-only Telegram commands, self-healing workflow dispatcher,
// and watchdog for the GitHub Actions bot. Trading execution stays in Python; this Worker only reads
// the journal files committed to the repository and serves zero-external-CDN Persian UI & telemetry.

import { fontResponse } from "./font.js";

const FILES = {
  state: "journal/paper_state.json",
  equity: "journal/paper_equity.csv",
  signals: "journal/signals.csv",
  trades: "journal/paper_trades.csv",
  forward: "journal/forward_tests.csv",
  news: "journal/news_view.json",
  health: "journal/health.json",
  veto: "journal/veto_audit.json",
  debates: "journal/ai_debates.json",
};

const SYMBOLS = ["EURUSD", "XAUUSD"];
const USD_SIDE = { EURUSD: 1, XAUUSD: 1 };
const FA = { LONG: "خرید", SHORT: "فروش", WAIT: "صبر", trending: "روند‌دار", ranging: "رنج", transition: "گذار" };
const SYM_FA = { EURUSD: "یورو/دلار", XAUUSD: "طلا" };
const HYP_FA = {
  gold_london_breakout_short: "فروش طلا در شکست کف رنج آسیا",
  gold_overnight_long: "خرید شبانه طلا",
  gold_day_long: "کنترل: خرید طلا در جلسه روزانه",
};

// ------------------------------------------------------------------ data & stats

async function getText(env, path) {
  try {
    const r = await fetch(`${env.REPO_RAW}/${path}`, { cf: { cacheTtl: 60, cacheEverything: true } });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

function tail(text, n) {
  if (!text) return text;
  const lines = text.trimEnd().split("\n");
  return lines.length <= n + 1 ? text : [lines[0], ...lines.slice(-n)].join("\n");
}

function parseCSV(text) {
  if (!text) return [];
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function simpleCSV(text) {
  if (!text) return [];
  const lines = text.trimEnd().split("\n");
  const head = (lines.shift() || "").split(",");
  return lines.filter(Boolean).map((l) => {
    const c = l.split(",");
    return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ""]));
  });
}

function equitySeries(text, maxRows = 1400, points = 300) {
  if (!text) return [];
  const lines = text.trimEnd().split("\n");
  const head = lines[0].split(",");
  const col = (k) => head.indexOf(k);
  const [it, ia, is, ic] = ["time", "tactical", "swing", "combined"].map(col);
  const start = Math.max(1, lines.length - maxRows);
  const step = Math.max(1, Math.floor((lines.length - start) / points));
  const out = [];
  for (let i = start; i < lines.length; i += step) {
    const c = lines[i].split(",");
    out.push({ time: c[it], tactical: c[ia], swing: c[is], combined: c[ic] });
  }
  const lastLine = lines[lines.length - 1].split(",");
  if (out.length && out[out.length - 1].time !== lastLine[it]) {
    out.push({ time: lastLine[it], tactical: lastLine[ia], swing: lastLine[is], combined: lastLine[ic] });
  }
  return out;
}

const json = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };

function cadenceStats(equityText) {
  if (!equityText) return null;
  const lines = equityText.trimEnd().split("\n").slice(1);
  if (lines.length < 2) return null;
  const times = lines.map((l) => Date.parse(l.split(",")[0])).filter(Number.isFinite);
  if (times.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < times.length; i++) {
    const h = (times[i] - times[i - 1]) / 3600000;
    if (h < 20) gaps.push(h);
  }
  gaps.sort((a, b) => a - b);
  const spanDays = Math.max(1, (times[times.length - 1] - times[0]) / 86400000);
  const expected = Math.round(spanDays * (6 / 7) * 24);
  return {
    total_runs: times.length,
    span_days: Number(spanDays.toFixed(1)),
    runs_per_day: Number((times.length / spanDays).toFixed(2)),
    coverage_pct: expected > 0 ? Math.min(100, Number(((100 * times.length) / expected).toFixed(1))) : null,
    median_gap_h: gaps.length ? Number(gaps[Math.floor(gaps.length / 2)].toFixed(2)) : null,
  };
}

function tradeStats(trades) {
  if (!trades?.length) return { n: 0 };
  let wins = 0, grossWin = 0, grossLoss = 0, sumR = 0, curLoss = 0, maxLoss = 0;
  const reasons = {};
  for (const t of trades) {
    const r = Number(t.r_multiple);
    const p = Number(t.pnl_usd);
    if (Number.isFinite(r)) sumR += r;
    if (Number.isFinite(p)) {
      if (p > 0) { wins++; grossWin += p; curLoss = 0; }
      else { grossLoss += Math.abs(p); curLoss++; maxLoss = Math.max(maxLoss, curLoss); }
    }
    const rs = t.reason || "other";
    reasons[rs] = (reasons[rs] || 0) + 1;
  }
  const n = trades.length;
  return {
    n,
    win_rate: Number((wins / n).toFixed(3)),
    avg_r: Number((sumR / n).toFixed(3)),
    profit_factor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : null,
    total_pnl: Number((grossWin - grossLoss).toFixed(2)),
    max_losing_streak: maxLoss,
    exit_reasons: reasons,
  };
}

function exposureStats(state) {
  if (!state) return { swing_net_usd_pct: 0, tactical_net_risk_pct: 0 };
  let swUsd = 0;
  for (const [sym, p] of Object.entries(state.swing?.positions || {})) {
    swUsd += (Number(p.frac) || 0) * (USD_SIDE[sym] || 1);
  }
  let tacUsd = 0;
  for (const [sym, p] of Object.entries(state.tactical?.positions || {})) {
    const dir = p.side === "LONG" ? 1 : p.side === "SHORT" ? -1 : 0;
    tacUsd += dir * (USD_SIDE[sym] || 1) * (Number(p.risk_frac) || 0) * 100;
  }
  return {
    swing_net_usd_pct: Number((-swUsd * 100).toFixed(1)),
    tactical_net_risk_pct: Number((-tacUsd).toFixed(2)),
  };
}

async function loadAll(env) {
  const [state, equity, signals, trades, forward, news, health, veto, debates] = await Promise.all(
    Object.values(FILES).map((p) => getText(env, p))
  );
  const sig = simpleCSV(signals);
  const latest = {};
  let rawVetoes = 0;
  for (const s of sig) {
    latest[s.symbol] = s;
    if ((s.decision === "LONG" || s.decision === "SHORT") && s.ai_decision === "WAIT") rawVetoes++;
  }
  const allTrades = parseCSV(trades);
  const eq = equitySeries(equity);
  const last = eq.length ? new Date(eq[eq.length - 1].time) : null;
  const vetoDoc = json(veto) || { total_vetoes: rawVetoes, settled: 0, saved_losses: 0, missed_wins: 0, net_r_saved: 0, accuracy: null };
  return {
    state: json(state),
    equity: eq,
    latest,
    trades: allTrades.slice(-60),
    all_trades_csv: trades || "",
    trade_stats: tradeStats(allTrades),
    forward: parseCSV(forward),
    news: json(news),
    health: json(health),
    veto: vetoDoc,
    debates: json(debates),
    cadence: cadenceStats(equity),
    updated: last,
  };
}

// ------------------------------------------------------------------ formatting

const n = (x) => (x === "" || x == null ? NaN : Number(x));
const money = (x) => {
  const v = n(x);
  return (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};
const pct = (x, d = 2) => (Number.isFinite(n(x)) ? (n(x) >= 0 ? "+" : "") + (n(x) * 100).toFixed(d) + "%" : "–");
const sgn = (x, d = 2) => (Number.isFinite(n(x)) ? (n(x) >= 0 ? "+" : "") + n(x).toFixed(d) : "–");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const utc = (d) => (d ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "–");

function marketOpen(now = new Date()) {
  const d = now.getUTCDay(), h = now.getUTCHours();
  return (d === 0 && h >= 21) || (d >= 1 && d <= 4) || (d === 5 && h < 21);
}

function expectRuns(now = new Date()) {
  const d = now.getUTCDay(), h = now.getUTCHours();
  return !((d === 6 && h >= 1) || (d === 0 && h < 21));
}

function staleMinutes(d, now = new Date()) {
  return d.updated ? (now - d.updated) / 60000 : Infinity;
}

function books(d) {
  const st = d.state;
  if (!st) return null;
  const init = st.initial || 10000;
  const t = st.tactical, s = st.swing;
  return {
    init, t, s, total: t.equity + s.equity,
    tRet: t.equity / init - 1, sRet: s.equity / init - 1,
    tDD: t.equity / t.peak - 1, sDD: s.equity / s.peak - 1,
    totRet: (t.equity + s.equity) / (2 * init) - 1,
  };
}

function forwardStats(rows) {
  const out = {};
  for (const r of rows) {
    if (Number(r.side) === 0) continue;
    const o = (out[r.hypothesis] ||= { n: 0, sum: 0, wins: 0 });
    o.n += 1; o.sum += n(r.net_bp); o.wins += n(r.net_bp) > 0 ? 1 : 0;
  }
  return out;
}

// ------------------------------------------------------------------ GitHub workflow trigger

async function dispatchWorkflow(env) {
  if (!env.GH_TRIGGER_TOKEN || !env.REPO_SLUG) {
    return { ok: false, reason: "GH_TRIGGER_TOKEN تنظیم نشده است" };
  }
  const ref = env.REPO_BRANCH || "ccr-131f7ec0-kdgwmt";
  const url = `https://api.github.com/repos/${env.REPO_SLUG}/actions/workflows/paper-trading.yml/dispatches`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.GH_TRIGGER_TOKEN}`,
        accept: "application/vnd.github+json",
        "user-agent": "aitrader-desk-worker",
        "content-type": "application/json",
      },
      body: JSON.stringify({ ref }),
    });
    if (r.status === 204 || r.ok) return { ok: true };
    return { ok: false, reason: `GitHub ${r.status}` };
  } catch (e) {
    return { ok: false, reason: String(e) };
  }
}

// ------------------------------------------------------------------ Telegram texts

const HELP = [
  "ربات میز معاملاتی یورو و طلا (حساب دمو · نسخه ۲٫۱)",
  "",
  "/status وضعیت حساب و آخرین تصمیم‌ها",
  "/eurusd تحلیل یورو/دلار",
  "/gold تحلیل طلا",
  "/positions پوزیشن‌های باز و در معرض دلاری",
  "/ai مناظره هوش مصنوعی و کارنامه وتو",
  "/risk مدیریت ریسک، افت سرمایه و هم‌جهتی دلار",
  "/health سلامت داده‌ها، دروازه ML و نرخ اجراها",
  "/forward آزمون رو به جلو فرضیه‌ها",
  "/news جمع‌بندی اخبار",
  "/run اجرای دستی چرخهٔ ربات روی گیت‌هاب",
  "/dashboard لینک داشبورد زنده",
  "",
  "هر سؤال دیگری هم بنویسید، با داده‌های لحظه‌ای ربات جواب داده می‌شود. همه‌چیز تحلیل است، نه توصیه سرمایه‌گذاری.",
].join("\n");

const MENU_KEYBOARD = {
  keyboard: [
    [{ text: "/status" }, { text: "/eurusd" }, { text: "/gold" }],
    [{ text: "/positions" }, { text: "/ai" }, { text: "/risk" }],
    [{ text: "/health" }, { text: "/forward" }, { text: "/news" }],
  ],
  resize_keyboard: true,
};

function statusText(d) {
  const b = books(d);
  const ts = d.trade_stats;
  const lines = ["وضعیت حساب دمو (v" + (d.health?.strategy_version || "2.1") + ")"];
  if (b) {
    lines.push(
      `تاکتیکی ساعتی (آزمایشی): ${money(b.t.equity)} (${pct(b.tRet)}) | افت ${pct(b.tDD)}`,
      `سوئینگ روزانه: ${money(b.s.equity)} (${pct(b.sRet)}) | افت ${pct(b.sDD)}`,
      `جمع دو دفتر: ${money(b.total)} (${pct(b.totRet)})`
    );
  }
  if (ts.n) {
    lines.push(`معاملات بسته‌شده: ${ts.n} · برد ${(ts.win_rate * 100).toFixed(0)}% · PF ${ts.profit_factor ?? "–"} · میانگین ${sgn(ts.avg_r)}R`);
  }
  lines.push("");
  for (const sym of SYMBOLS) {
    const s = d.latest[sym];
    if (!s) continue;
    lines.push(`${sym} ${s.price} → ${FA[s.ai_decision || s.decision] || s.decision} | سوگیری ${sgn(s.bias)} | میز ${sgn(s.composite, 3)}`);
  }
  const stale = staleMinutes(d);
  lines.push(
    "",
    `آخرین اجرای ربات: ${utc(d.updated)}` + (Number.isFinite(stale) ? ` (${Math.round(stale)} دقیقه پیش)` : ""),
    `بازار: ${marketOpen() ? "باز" : "بسته"}` + (d.cadence ? ` · پوشش ساعتی: ${d.cadence.coverage_pct}%` : "")
  );
  return lines.join("\n");
}

function symbolText(d, sym) {
  const s = d.latest[sym];
  if (!s) return `داده‌ای برای ${sym} نیست.`;
  const dec = s.ai_decision || s.decision;
  const lines = [
    `${sym} (${SYM_FA[sym]}) · ${s.time_utc.slice(0, 16)} UTC`,
    `قیمت: ${s.price}`,
    `تصمیم: ${FA[dec] || dec}` + (s.ai_decision && s.ai_decision !== s.decision ? ` (موتور کمّی: ${FA[s.decision]})` : ""),
    `سوگیری روزانه: ${sgn(s.bias)} (معامله فقط وقتی |سوگیری| ≥ 0.5)`,
    `برآیند میز ساعتی: ${sgn(s.composite, 3)} · رژیم: ${FA[s.regime] || s.regime}`,
  ];
  if (s.entry) {
    lines.push(`${dec === "WAIT" ? "پلن مشروط" : "پلن"}: ورود ${s.entry} · حد ضرر ${s.stop} · تارگت ۱ ${s.tp1} · تارگت نهایی ${s.tp2}`);
  }
  const sw = d.state?.swing?.positions?.[sym];
  if (sw) lines.push(`دفتر سوئینگ: ${(sw.frac * 100).toFixed(0)}% سرمایه دفتر`);
  const nv = d.news?.view?.symbols?.[sym];
  if (nv) lines.push("", `اخبار: ${sgn(nv.score)}${nv.event_risk ? " (ریسک رویداد)" : ""}`, nv.rationale_fa || "");
  return lines.join("\n");
}

function positionsText(d) {
  const st = d.state;
  if (!st) return "داده حساب در دسترس نیست.";
  const ex = exposureStats(st);
  const lines = [`در معرض دلاری خالص سوئینگ: ${ex.swing_net_usd_pct > 0 ? "+" : ""}${ex.swing_net_usd_pct}% (مثبت = خرید دلار)`, "", "پوزیشن‌های تاکتیکی:"];
  const tp = Object.entries(st.tactical.positions || {});
  if (!tp.length) lines.push("پوزیشن بازی نیست.");
  for (const [sym, p] of tp) {
    lines.push(`${sym} ${FA[p.side] || p.side} · ورود ${p.entry} · حد ضرر ${p.stop} · TP1 ${p.tp1} · TP2 ${p.tp2} · ریسک ${money(p.risk_usd)}`);
  }
  lines.push("", "دفتر سوئینگ (درصد سرمایه دفتر):");
  for (const [sym, p] of Object.entries(st.swing.positions || {})) lines.push(`${sym}: ${(p.frac * 100).toFixed(0)}%`);
  return lines.join("\n");
}

function forwardText(d) {
  const fs = forwardStats(d.forward);
  const lines = ["آزمون رو به جلو (فقط ثبت، بدون معامله؛ از ۱۲ اکتبر ۲۰۲۶):"];
  for (const [k, label] of Object.entries(HYP_FA)) {
    const o = fs[k];
    lines.push(o ? `${label}: ${o.n} معامله · میانگین ${sgn(o.sum / o.n)} واحد پایه · برد ${Math.round((100 * o.wins) / o.n)}%`
                 : `${label}: هنوز معامله‌ای ثبت نشده`);
  }
  return lines.join("\n");
}

function newsText(d) {
  const v = d.news?.view;
  if (!v) return "هنوز جمع‌بندی خبری ثبت نشده.";
  const lines = [`جمع‌بندی اخبار (${v.n_headlines} تیتر، ${d.news.scored_at.slice(0, 16).replace("T", " ")} UTC):`, v.theme_fa || ""];
  for (const sym of SYMBOLS) {
    const s = v.symbols?.[sym];
    if (s) lines.push("", `${sym}: ${sgn(s.score)}${s.event_risk ? " · ریسک رویداد" : ""}`, s.rationale_fa || "");
  }
  return lines.join("\n");
}

function aiText(d) {
  const v = d.veto || {};
  const acc = v.accuracy != null ? `${Math.round(v.accuracy * 100)}%` : "–";
  const lines = [
    `کارنامهٔ وتوهای هوش مصنوعی: ${v.total_vetoes || 0} وتو | مختومه: ${v.settled || 0} | جلوگیری از ضرر: ${v.saved_losses || 0} | سود ازدست‌رفته: ${v.missed_wins || 0} | دقت: ${acc} | جمع R ذخیره‌شده: ${sgn(v.net_r_saved || 0)}R`,
  ];
  for (const sym of SYMBOLS) {
    const db = d.debates?.[sym];
    if (!db) continue;
    lines.push("", `آخرین مناظره ${sym} (${db.time_utc?.slice(0, 16)} · اطمینان ${db.conviction ?? "–"}/100):`, db.summary_fa || "");
  }
  if (!d.debates) lines.push("", "هنوز مناظرهٔ ذخیره‌شدهٔ جدیدی ثبت نشده است (پس از اولین چرخهٔ نسخهٔ جدید پر می‌شود).");
  return lines.join("\n");
}

function riskText(d) {
  const b = books(d);
  const ex = exposureStats(d.state);
  const lines = ["وضعیت ریسک و هم‌جهتی:"];
  if (b) {
    const tacTh = b.tDD <= -0.06 ? "فعال (ریسک نصف)" : "عادی (۰٫۵٪)";
    lines.push(
      `افت تاکتیکی: ${pct(b.tDD)} · ترمز ۶٪: ${tacTh}`,
      `افت سوئینگ: ${pct(b.sDD)} · خالص دلاری: ${ex.swing_net_usd_pct > 0 ? "+" : ""}${ex.swing_net_usd_pct}%`,
      "کاهش خودکار هم‌جهتی دلار: تاکتیکی ×۰٫۵، سوئینگ ×۰٫۸۵",
      "سقف ریسک خبری: فقط در نزدیکی رویداد ۶ساعته تقویم یا شوک شدید (≥۰٫۶۵)"
    );
  }
  const latestRf = d.latest?.EURUSD?.risk_frac || d.latest?.XAUUSD?.risk_frac;
  if (latestRf) lines.push(`ضریب ریسک آخرین سیگنال: ${(Number(latestRf) * 100).toFixed(2)}%`);
  return lines.join("\n");
}

function healthText(d, env) {
  const lines = ["سلامت فنی سامانه:"];
  if (d.cadence) {
    lines.push(`پوشش ساعتی کل: ${d.cadence.coverage_pct}% (${d.cadence.total_runs} اجرا در ${d.cadence.span_days} روز · میانه فاصله ${d.cadence.median_gap_h} ساعت)`);
  }
  lines.push(`راه‌انداز خودکار کلودفلر به گیت‌هاب: ${env.GH_TRIGGER_TOKEN ? "فعال" : "خاموش (نیازمند GH_TRIGGER_TOKEN)"}`);
  const syms = d.health?.symbols || {};
  for (const sym of SYMBOLS) {
    const h = syms[sym];
    if (!h) continue;
    const dh = h.data_health || {};
    lines.push(
      `${sym}: کندل ${h.last_h1_bar?.slice(0, 16) || "–"} | ماکرو=${dh.macro_ok ? "OK" : "ERR"} | همتا=${dh.peer_ok ? "OK" : "ERR"} | COT=${dh.cot_ok ? "OK" : "ERR"} | ML=${(h.ml_skill || 0) > 0 ? "فعال" : "خاموش (OOS<0.55)"}`
    );
  }
  if (!Object.keys(syms).length) lines.push("سند سلامت (health.json) پس از اولین چرخه نسخه ۲٫۱ ساخته می‌شود.");
  return lines.join("\n");
}

// ------------------------------------------------------------------ Telegram plumbing

async function tg(env, method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  return r.ok;
}

async function reply(env, chat, text, markup = null) {
  const chunks = [];
  for (let i = 0; i < text.length; i += 3900) chunks.push(text.slice(i, i + 3900));
  for (let i = 0; i < chunks.length; i++) {
    const body = { chat_id: chat, text: chunks[i], disable_web_page_preview: true };
    if (markup && i === chunks.length - 1) body.reply_markup = markup;
    await tg(env, "sendMessage", body);
  }
}

async function askGroq(env, question, d) {
  const hour = new Date().toISOString().slice(0, 13);
  const key = `qa:${hour}`;
  const used = Number((await env.KV.get(key)) || 0);
  if (used >= Number(env.QA_PER_HOUR || 20)) return "سقف سؤال در این ساعت پر شده است. کمی بعد دوباره بپرسید.";
  await env.KV.put(key, String(used + 1), { expirationTtl: 3700 });
  const ctx = {
    now_utc: new Date().toISOString(), market_open: marketOpen(), last_bot_run_utc: d.updated?.toISOString(),
    accounts: books(d), exposure: exposureStats(d.state), trade_stats: d.trade_stats,
    swing_positions: d.state?.swing?.positions, tactical_positions: d.state?.tactical?.positions,
    latest_signals: d.latest, veto_audit: d.veto,
    news: d.news?.view ? { theme_fa: d.news.view.theme_fa, symbols: d.news.view.symbols } : null,
    forward_tests: forwardStats(d.forward), recent_closed_trades: d.trades.slice(-10),
  };
  const system = [
    "تو دستیار میز معاملاتی aitrader هستی و به صاحب حساب دمو، به فارسی ساده و کوتاه جواب می‌دهی.",
    "فقط از داده‌های JSON زیر استفاده کن و هیچ قیمت، سطح یا عددی از خودت نساز. اگر داده‌ای نیست، صادقانه بگو.",
    "قوانین نسخه ۲٫۱: فقط در جهت سوگیری روزانه قوی (|bias| ≥ 0.5) با تأیید میز تحلیلگر (composite > 0.05 و اجماع ≥ ۵۰٪) و گارد ساختار H4/D1 و دروازه مهارت ML معامله می‌کند.",
    "ریسک ۰٫۵٪، ۵۰٪ در +1R و سر به سر، تارگت 2.5R یا ۷۲ ساعت؛ حد ضرر ۱٫۲ تا ۳ ATR. ریسک خبری فقط در تقویم ۶ ساعته یا شوک شدید نصف می‌شود.",
    "در پایان یک جمله کوتاه بگو که این تحلیل است، نه توصیه سرمایه‌گذاری.",
    "داده‌ها:", JSON.stringify(ctx),
  ].join("\n");
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: env.GROQ_MODEL, temperature: 0.2, max_completion_tokens: 1200, reasoning_effort: "low",
                             messages: [{ role: "system", content: system }, { role: "user", content: question.slice(0, 1500) }] }),
    });
    if (!r.ok) return `هوش مصنوعی در دسترس نیست (کد ${r.status}). دستورهای /status و /gold و /eurusd همچنان کار می‌کنند.`;
    const out = await r.json();
    return out?.choices?.[0]?.message?.content?.trim() || "پاسخی دریافت نشد.";
  } catch {
    return "خطا در تماس با هوش مصنوعی. لطفاً دوباره امتحان کنید.";
  }
}

async function handleUpdate(env, update, origin) {
  const msg = update.message || update.edited_message;
  if (!msg?.text) return;
  const chat = String(msg.chat.id);
  if (chat !== String(env.TELEGRAM_CHAT_ID)) {
    const sk = `stranger:${chat}`;
    if (!(await env.KV.get(sk))) {
      await env.KV.put(sk, "1", { expirationTtl: 86400 });
      await reply(env, chat, "این ربات خصوصی است.");
    }
    return;
  }
  const text = msg.text.trim();
  const first = text.split(/\s+/)[0].toLowerCase().replace(/@\w+$/, "");
  const cmd = first.startsWith("/") ? first : text;
  const d = await loadAll(env);
  if (cmd === "/run") {
    const res = await dispatchWorkflow(env);
    await reply(env, chat, res.ok ? "چرخهٔ جدید ربات در گیت‌هاب شروع شد (نتیجه تا ۲-۳ دقیقه ثبت می‌شود)." : `اجرا ممکن نشد: ${res.reason}`);
    return;
  }
  const routes = {
    "/start": () => HELP, "/help": () => HELP, "راهنما": () => HELP,
    "/status": () => statusText(d), "وضعیت": () => statusText(d),
    "/eurusd": () => symbolText(d, "EURUSD"), "/euro": () => symbolText(d, "EURUSD"), "یورو": () => symbolText(d, "EURUSD"),
    "/gold": () => symbolText(d, "XAUUSD"), "/xauusd": () => symbolText(d, "XAUUSD"), "طلا": () => symbolText(d, "XAUUSD"),
    "/positions": () => positionsText(d), "/forward": () => forwardText(d), "/news": () => newsText(d),
    "/ai": () => aiText(d), "/risk": () => riskText(d), "/health": () => healthText(d, env),
    "/dashboard": () => `داشبورد زنده: ${origin}/` + (env.DASHBOARD_URL ? `\nداشبورد کامل پژوهش: ${env.DASHBOARD_URL}` : ""),
  };
  const out = routes[cmd] ? routes[cmd]() : await askGroq(env, text, d);
  const withMenu = cmd === "/start" || cmd === "/help" || cmd === "/status";
  await reply(env, chat, out, withMenu ? MENU_KEYBOARD : null);
}

// ------------------------------------------------------------------ watchdog & self-healing dispatch

async function watchdog(env) {
  const d = await loadAll(env);
  const now = new Date();
  const stale = staleMinutes(d, now);
  const limit = Number(env.STALE_MINUTES || 150);
  const dispatchAfter = Number(env.DISPATCH_AFTER_MINUTES || 75);

  let dispatched = null;
  if (expectRuns(now) && stale > dispatchAfter && env.GH_TRIGGER_TOKEN) {
    const lastDisp = Number((await env.KV.get("watchdog:last_dispatch_ms")) || 0);
    if (Date.now() - lastDisp > 50 * 60000) {
      dispatched = await dispatchWorkflow(env);
      if (dispatched.ok) await env.KV.put("watchdog:last_dispatch_ms", String(Date.now()), { expirationTtl: 7200 });
    }
  }

  const down = await env.KV.get("watchdog:down");
  if (expectRuns(now) && stale > limit) {
    if (!(await env.KV.get("watchdog:alerted"))) {
      await reply(env, env.TELEGRAM_CHAT_ID,
        `هشدار نگهبان: ربات معاملاتی ${Number.isFinite(stale) ? Math.round(stale) + " دقیقه" : "مدتی"} است ژورنالش را به‌روز نکرده ` +
        `(آخرین اجرا ${utc(d.updated)}).${dispatched?.ok ? " (درخواست اجرای جبرانی ارسال شد)" : ""} بررسی Actions: ${env.REPO_URL.replace("/tree/", "/actions?query=branch%3A")}`);
      await env.KV.put("watchdog:alerted", now.toISOString(), { expirationTtl: 6 * 3600 });
    }
    await env.KV.put("watchdog:down", "1");
  } else if (down && stale <= limit) {
    await reply(env, env.TELEGRAM_CHAT_ID, `ربات دوباره فعال است. آخرین اجرا: ${utc(d.updated)}`);
    await env.KV.delete("watchdog:down");
    await env.KV.delete("watchdog:alerted");
  }
  await env.KV.put("watchdog:last_check", JSON.stringify({ at: now.toISOString(), stale_min: Math.round(stale), dispatched: dispatched?.ok ?? null }));
}

// ------------------------------------------------------------------ page & SVGs

function equityAndDdSvg(rows, init) {
  const pts = rows.map((r) => ({
    t: Date.parse(r.time),
    c: (n(r.combined) / (2 * init) - 1) * 100,
    a: (n(r.tactical) / init - 1) * 100,
    s: (n(r.swing) / init - 1) * 100,
  })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.c));
  if (pts.length < 2) return `<p class="muted">منحنی سرمایه پس از چند اجرای ربات نمایش داده می‌شود.</p>`;

  let pkC = -Infinity, pkA = -Infinity, pkS = -Infinity;
  const ddPts = pts.map((q) => {
    const vC = 1 + q.c / 100, vA = 1 + q.a / 100, vS = 1 + q.s / 100;
    pkC = Math.max(pkC, vC); pkA = Math.max(pkA, vA); pkS = Math.max(pkS, vS);
    return { t: q.t, c: (vC / pkC - 1) * 100, a: (vA / pkA - 1) * 100, s: (vS / pkS - 1) * 100 };
  });

  function renderSvg(arr, id, isDd) {
    const W = 740, H = 220, L = 54, R = 14, T = 12, B = 24;
    const t0 = arr[0].t, t1 = arr[arr.length - 1].t;
    const vals = arr.flatMap((q) => [q.a, q.s, q.c]);
    let lo = Math.min(...vals, 0), hi = Math.max(...vals, 0);
    if (hi - lo < 0.8) { const m = (hi + lo) / 2; lo = m - 0.4; hi = m + 0.4; }
    const X = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const line = (f) => arr.map((q, i) => `${i ? "L" : "M"}${X(q.t).toFixed(1)},${Y(f(q)).toFixed(1)}`).join("");
    const ticks = [lo, isDd ? (lo / 2) : 0, hi].map((v) =>
      `<text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v > 0 ? "+" : ""}${v.toFixed(2)}%</text>` +
      `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="${Math.abs(v) < 0.01 ? "zero" : "grid"}"/>`
    ).join("");
    const d0 = new Date(t0).toISOString().slice(0, 10), d1 = new Date(t1).toISOString().slice(0, 10);
    return `<svg id="${id}" viewBox="0 0 ${W} ${H}" role="img" class="eq ${isDd ? "hidden" : ""}">${ticks}
      <path d="${line((q) => q.a)}" class="a"/><path d="${line((q) => q.s)}" class="s"/><path d="${line((q) => q.c)}" class="c"/>
      <text x="${L}" y="${H - 6}">${d0}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${d1}</text></svg>`;
  }

  return `${renderSvg(pts, "svg-eq", false)}${renderSvg(ddPts, "svg-dd", true)}
    <div class="legend"><span class="lc">حساب ترکیبی</span><span class="la">دفتر تاکتیکی</span><span class="ls">دفتر سوئینگ</span></div>`;
}

function symbolCard(d, sym) {
  const s = d.latest[sym];
  if (!s) return "";
  const dec = s.ai_decision || s.decision;
  const bias = n(s.bias);
  const pos = ((1 - bias) / 2) * 100;
  const nv = d.news?.view?.symbols?.[sym];
  const sw = d.state?.swing?.positions?.[sym];
  const dh = d.health?.symbols?.[sym]?.data_health;
  return `<article class="card">
    <div class="row"><span class="sym">${sym}</span><span class="pill ${esc(dec)}">${FA[dec] || esc(dec)}</span></div>
    <div class="kv">
      <div><span>قیمت</span><b>${esc(s.price)}</b></div>
      <div><span>میز ساعتی</span><b>${sgn(s.composite, 3)}</b></div>
      <div><span>رژیم</span><b class="fa">${FA[s.regime] || esc(s.regime)}</b></div>
    </div>
    <div class="meter-l"><span>سوگیری روزانه <b class="num">${sgn(bias)}</b></span><span>${esc(s.time_utc.slice(0, 16))} UTC</span></div>
    <div class="meter"><i style="left:calc(${pos.toFixed(0)}% - 2px)"></i></div>
    <div class="meter-l ltr"><span>bullish +1</span><span>0</span><span>-1 bearish</span></div>
    ${s.entry ? `<h3>${dec === "WAIT" ? "پلن مشروط" : "پلن معامله"}</h3>
    <div class="plan"><div><span>ورود</span><b>${esc(s.entry)}</b></div><div><span>حد ضرر</span><b>${esc(s.stop)}</b></div>
      <div><span>تارگت ۱</span><b>${esc(s.tp1)}</b></div><div><span>تارگت نهایی</span><b>${esc(s.tp2)}</b></div></div>` : ""}
    <p class="muted small">${sw ? `دفتر سوئینگ: <b class="num">${(sw.frac * 100).toFixed(0)}%</b> سرمایه دفتر. ` : ""}
      ${nv ? `اخبار: <b class="num">${sgn(nv.score)}</b>${nv.event_risk ? " · ریسک رویداد" : ""}. ${esc(nv.rationale_fa || "")}` : ""}</p>
    ${dh ? `<div class="feed-row"><span class="chip ${dh.macro_ok ? "ok" : "warn"}">ماکرو</span><span class="chip ${dh.peer_ok ? "ok" : "warn"}">همتا</span><span class="chip ${dh.cot_ok ? "ok" : "warn"}">COT</span><span class="chip">${(d.health.symbols[sym].ml_skill || 0) > 0 ? "ML فعال" : "ML خاموش (نویز)"}</span></div>` : ""}
  </article>`;
}

function page(d, env, origin) {
  const b = books(d);
  const stale = staleMinutes(d);
  const alive = !expectRuns() || stale <= Number(env.STALE_MINUTES || 150);
  const ex = exposureStats(d.state);
  const ts = d.trade_stats;
  const kpi = (label, val, sub1, cls1, sub2) => `<div class="kpi"><span>${label}</span><b>${val}</b>
    <small class="${cls1 || "muted"}">${sub1}</small>${sub2 ? `<small class="muted">${sub2}</small>` : ""}</div>`;
  const tpos = Object.entries(d.state?.tactical?.positions || {});
  const fs = forwardStats(d.forward);
  const trades = d.trades.slice(-30).reverse();
  const v = d.news?.view;
  const veto = d.veto || {};
  const sc = d.health?.scorecard;

  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="300">
<title>میز معاملاتی زنده · aitrader</title>
<style>
@font-face{font-family:"Vazirmatn";src:url("/fonts/vazirmatn.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{--bg:#f4f5f7;--surface:#ffffff;--surface2:#f9fafb;--fg:#151c24;--muted:#5a6675;--line:#dfe4ec;--brass:#a8741f;--buy:#157f52;--sell:#b83831;--wait:#646282;
--buy-bg:#e2f4ea;--sell-bg:#fae5e3;--wait-bg:#ecebf4;--brass-bg:#f7efe1;color-scheme:light}
:root[data-theme="dark"]{--bg:#0d1117;--surface:#151b23;--surface2:#1b222c;--fg:#e6edf3;--muted:#8d98a7;--line:#26303d;--brass:#dfa84c;
--buy:#44c78d;--sell:#f0756b;--wait:#a8a6c9;--buy-bg:#122e24;--sell-bg:#381c1c;--wait-bg:#242338;--brass-bg:#2b2314;color-scheme:dark}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0d1117;--surface:#151b23;--surface2:#1b222c;--fg:#e6edf3;--muted:#8d98a7;--line:#26303d;--brass:#dfa84c;
--buy:#44c78d;--sell:#f0756b;--wait:#a8a6c9;--buy-bg:#122e24;--sell-bg:#381c1c;--wait-bg:#242338;--brass-bg:#2b2314;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14.5px/1.75 Vazirmatn,"Segoe UI",Tahoma,sans-serif}
.wrap{max-width:1140px;margin:0 auto;padding:20px 16px 56px;display:flex;flex-direction:column;gap:18px}
h1{font-size:1.45rem;margin:0;font-weight:800}h2{font-size:1.1rem;margin:0 0 10px;font-weight:700}h3{font-size:.92rem;color:var(--muted);margin:10px 0 6px}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px;border-bottom:2px solid var(--fg);padding-bottom:12px}
.eyebrow{font-size:.73rem;letter-spacing:.07em;color:var(--brass);font-weight:800}
.muted{color:var(--muted)}.small{font-size:.82rem}.good{color:var(--buy)}.bad{color:var(--sell)}.hidden{display:none}
.num,.kv b,.plan b,.kpi b,td.num{font-family:ui-monospace,"SFMono-Regular","Cascadia Mono",Consolas,monospace;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}
.status{display:inline-flex;gap:7px;flex-wrap:wrap;margin-top:6px}.badge{border-radius:999px;padding:2px 10px;font-size:.78rem;font-weight:700;background:var(--wait-bg);color:var(--wait)}
.badge.on{background:var(--buy-bg);color:var(--buy)}.badge.off{background:var(--sell-bg);color:var(--sell)}
.btn{border:1px solid var(--line);background:var(--surface2);color:var(--fg);border-radius:8px;padding:5px 11px;font:inherit;font-size:.8rem;font-weight:600;cursor:pointer}
.btn.active,.btn:hover{border-color:var(--brass);color:var(--brass)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:16px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(195px,1fr));gap:12px}
.card,.kpi{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;min-width:0}
.kpi{display:flex;flex-direction:column;gap:2px}.kpi span{font-size:.78rem;color:var(--muted)}.kpi b{font-size:1.38rem;text-align:right}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.sym{font-family:ui-monospace,Consolas,monospace;font-weight:700;font-size:1.18rem}
.pill{border-radius:999px;padding:2px 12px;font-weight:800;font-size:.86rem}.pill.LONG{background:var(--buy-bg);color:var(--buy)}
.pill.SHORT{background:var(--sell-bg);color:var(--sell)}.pill.WAIT{background:var(--wait-bg);color:var(--wait)}
.kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}.kv div,.plan div{display:flex;flex-direction:column}
.kv span,.plan span{font-size:.74rem;color:var(--muted)}.kv b.fa{font-family:inherit;direction:rtl}
.meter{position:relative;height:10px;border-radius:5px;background:linear-gradient(90deg,var(--buy),var(--line) 50%,var(--sell));direction:ltr}
.meter i{position:absolute;top:-4px;width:4px;height:18px;border-radius:2px;background:var(--fg)}
.meter-l{display:flex;justify-content:space-between;font-size:.72rem;color:var(--muted)}.ltr{direction:ltr}
.plan{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;background:var(--brass-bg);border-radius:8px;padding:10px}
.feed-row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.chip{font-size:.72rem;border:1px solid var(--line);border-radius:6px;padding:1px 7px;color:var(--muted)}.chip.ok{border-color:var(--buy);color:var(--buy)}.chip.warn{border-color:var(--sell);color:var(--sell)}
table{border-collapse:collapse;width:100%;font-size:.86rem}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:right}
th{font-size:.74rem;color:var(--muted)}.scroll{overflow-x:auto}
svg.eq{width:100%;height:auto;font:11px ui-monospace,Consolas,monospace;fill:var(--muted);direction:ltr}svg.eq path{fill:none;stroke-width:2}
svg.eq .c{stroke:var(--brass)}svg.eq .a{stroke:#3498db;stroke-width:1.4}svg.eq .s{stroke:#9b59b6;stroke-width:1.4}svg.eq .grid{stroke:var(--line)}svg.eq .zero{stroke:var(--muted);stroke-dasharray:3 3}
.legend{display:flex;gap:14px;font-size:.78rem;color:var(--muted);margin-top:6px}.legend span:before{content:"";display:inline-block;width:12px;height:3px;margin-inline-end:6px;vertical-align:middle}
.lc:before{background:var(--brass)}.la:before{background:#3498db}.ls:before{background:#9b59b6}
.bar-bg{height:7px;background:var(--line);border-radius:4px;overflow:hidden;min-width:80px}.bar-fg{height:7px;background:var(--buy)}
a{color:var(--brass);text-decoration:none}a:hover{text-decoration:underline}footer{font-size:.79rem;color:var(--muted);border-top:1px solid var(--line);padding-top:12px}
@media (max-width:540px){.plan{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style></head><body><div class="wrap">
<header class="top">
  <div>
    <div class="eyebrow">AI TRADING DESK · PAPER ACCOUNT · v${esc(d.health?.strategy_version || "2.1")}</div>
    <h1>میز معاملاتی زنده یورو و طلا</h1>
    <div class="status">
      <span class="badge ${alive ? "on" : "off"}">ربات ${alive ? "فعال" : "متوقف"}</span>
      <span class="badge ${marketOpen() ? "on" : ""}">بازار ${marketOpen() ? "باز" : "بسته"}</span>
      ${d.cadence ? `<span class="badge">پوشش اجرا: <span class="num">${d.cadence.coverage_pct}%</span> (${d.cadence.runs_per_day}/روز)</span>` : ""}
      <span class="badge">خالص دلاری سوئینگ: <span class="num">${ex.swing_net_usd_pct > 0 ? "+" : ""}${ex.swing_net_usd_pct}%</span></span>
    </div>
  </div>
  <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
    <button class="btn" id="theme-toggle" type="button">تغییر تم روشن/تیره</button>
    <div class="muted small">آخرین اجرا: <span class="num">${utc(d.updated)}</span></div>
  </div>
</header>

${b ? `<div class="kpis">
  ${kpi("جمع دو دفتر", money(b.total), `<span class="num">${pct(b.totRet)}</span> بازده کل`, b.totRet >= 0 ? "good" : "bad", `شروع: ${esc(d.state?.created?.slice(0, 10) || "–")}`)}
  ${kpi("تاکتیکی ساعتی (آزمایشی)", money(b.t.equity), `<span class="num">${pct(b.tRet)}</span> بازده`, b.tRet >= 0 ? "good" : "bad", `افت <span class="num">${pct(b.tDD)}</span>`)}
  ${kpi("سوئینگ روزانه (اصلی)", money(b.s.equity), `<span class="num">${pct(b.sRet)}</span> بازده`, b.sRet >= 0 ? "good" : "bad", `افت <span class="num">${pct(b.sDD)}</span>`)}
  ${kpi("آمار معاملات بسته‌شده", ts.n ? `${ts.n} معامله` : "۰ معامله", ts.n ? `برد <span class="num">${Math.round(ts.win_rate * 100)}%</span> · PF <span class="num">${ts.profit_factor ?? "–"}</span>` : "–", (ts.profit_factor || 0) >= 1 ? "good" : "bad", ts.n ? `میانگین <span class="num">${sgn(ts.avg_r)}R</span>` : "")}
</div>` : ""}

<div class="grid">${SYMBOLS.map((s) => symbolCard(d, s)).join("")}</div>

<section class="card">
  <div class="row" style="margin-bottom:8px">
    <h2 style="margin:0">عملکرد حساب و ریسک افت سرمایه</h2>
    <div style="display:flex;gap:6px">
      <button class="btn active" id="btn-eq" type="button">بازده درصدی</button>
      <button class="btn" id="btn-dd" type="button">منحنی افت (Drawdown)</button>
    </div>
  </div>
  ${equityAndDdSvg(d.equity, d.state?.initial || 10000)}
</section>

<div class="grid">
  <section class="card">
    <h2>پوزیشن‌های تاکتیکی و ممیزی وتوهای هوش مصنوعی</h2>
    ${tpos.length ? `<div class="scroll"><table><thead><tr><th>نماد</th><th>جهت</th><th>ورود</th><th>حد ضرر</th><th>TP1</th><th>TP2</th><th>ریسک</th></tr></thead><tbody>
    ${tpos.map(([sym, p]) => `<tr><td class="num">${sym}</td><td>${FA[p.side] || esc(p.side)}</td><td class="num">${esc(p.entry)}</td><td class="num">${esc(p.stop)}</td><td class="num">${esc(p.tp1)}</td><td class="num">${esc(p.tp2)}</td><td class="num">${money(p.risk_usd)}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted small">پوزیشن تاکتیکی بازی نیست (ورود فقط با اجماع ≥۵۰٪ و هم‌جهتی ساختار H4/D1).</p>`}
    <h3>کارنامهٔ وتوی هوش مصنوعی (AI Veto Audit)</h3>
    <p class="small">کل وتوها: <b class="num">${veto.total_vetoes || 0}</b> · مختومه: <b class="num">${veto.settled || 0}</b> · جلوگیری از ضرر: <b class="good num">${veto.saved_losses || 0}</b> · سود ازدست‌رفته: <b class="bad num">${veto.missed_wins || 0}</b> · جمع R ذخیره‌شده: <b class="num">${sgn(veto.net_r_saved || 0)}R</b></p>
  </section>
  <section class="card">
    <h2>آزمون رو به جلو فرضیه‌ها</h2>
    <p class="muted small">فقط ثبت می‌شوند، بدون معامله؛ قاعده‌ها از ۱۲ اکتبر ۲۰۲۶ قفل شده‌اند.</p>
    <div class="scroll"><table><thead><tr><th>فرضیه</th><th>معامله</th><th>میانگین خالص (bp)</th><th>برد</th></tr></thead><tbody>
    ${Object.entries(HYP_FA).map(([k, label]) => { const o = fs[k]; return `<tr><td>${label}</td><td class="num">${o ? o.n : 0}</td><td class="num">${o ? sgn(o.sum / o.n) : "–"}</td><td class="num">${o ? Math.round((100 * o.wins) / o.n) + "%" : "–"}</td></tr>`; }).join("")}
    </tbody></table></div>
  </section>
</div>

${d.debates ? `<section class="card"><h2>آخرین مناظرهٔ میز هوش مصنوعی (Bull / Bear)</h2><div class="grid">${SYMBOLS.map((s) => {
  const db = d.debates[s]; if (!db) return "";
  return `<div><div class="row"><b>${s}</b><span class="pill ${esc(db.final_decision)}">${FA[db.final_decision] || esc(db.final_decision)} · اطمینان <span class="num">${db.conviction ?? "–"}</span></span></div><p class="small">${esc(db.summary_fa || "")}</p></div>`;
}).join("")}</div></section>` : ""}

${trades.length ? `<section class="card">
  <div class="row" style="margin-bottom:8px">
    <h2 style="margin:0">معاملات بسته‌شده (${ts.n})</h2>
    <div style="display:flex;gap:6px;align-items:center">
      <select id="sym-filter" class="btn"><option value="">همه نمادها</option><option value="EURUSD">EURUSD</option><option value="XAUUSD">XAUUSD</option></select>
      <a class="btn" href="/api/trades.csv">خروجی CSV</a>
    </div>
  </div>
  <div class="scroll"><table id="trades-tbl"><thead><tr><th>زمان</th><th>نماد</th><th>جهت</th><th>ورود</th><th>خروج</th><th>نتیجه</th><th>سود/زیان</th></tr></thead><tbody>
  ${trades.map((r) => `<tr data-sym="${esc(r.symbol)}"><td class="num">${esc(String(r.closed).slice(0, 16))}</td><td class="num">${esc(r.symbol)}</td><td>${FA[r.side] || esc(r.side)}</td><td class="num">${esc(r.entry)}</td><td class="num">${esc(r.exit)}</td><td class="num">${esc(r.reason)} ${sgn(r.r_multiple)}R</td><td class="num ${n(r.pnl_usd) >= 0 ? "good" : "bad"}">${money(r.pnl_usd)}</td></tr>`).join("")}
  </tbody></table></div></section>` : ""}

${v ? `<section class="card"><h2>جمع‌بندی اخبار</h2><p>${esc(v.theme_fa || "")}</p><p class="muted small">${v.n_headlines} تیتر · ${esc(v.model || "")} · ${esc(String(d.news.scored_at).slice(0, 16).replace("T", " "))} UTC</p></section>` : ""}

${sc ? `<section class="card"><h2>کارنامه فنی و نمره‌دهی اجزای سامانه (${sc.overall}/10)</h2><div class="scroll"><table><thead><tr><th>بخش</th><th>نمره</th><th>شاخص</th><th>توضیح</th></tr></thead><tbody>
${sc.sections.map((x) => `<tr><td><b>${esc(x.title_fa)}</b></td><td class="num">${x.score}/10</td><td><div class="bar-bg"><div class="bar-fg" style="width:${x.score * 10}%"></div></div></td><td class="small muted">${esc(x.evidence)}</td></tr>`).join("")}
</tbody></table></div></section>` : ""}

<section class="card"><h2>دسترسی و API</h2>
  <p>ربات تلگرام: <a href="https://t.me/Tradeinfoirbot">@Tradeinfoirbot</a> (دستورهای <span class="num">/status /gold /eurusd /ai /risk /health /forward</span> و پرسش آزاد) ·
  کد و ژورنال: <a href="${esc(env.REPO_URL)}">گیت‌هاب</a> ·
  JSON زنده: <a href="${origin}/api/status">/api/status</a> ·
  سلامت: <a href="${origin}/api/health">/api/health</a>
  ${env.DASHBOARD_URL ? ` · پژوهش کامل: <a href="${esc(env.DASHBOARD_URL)}">claude.ai</a>` : ""}</p>
</section>
<footer>حساب کاغذی است و هیچ سفارشی به بروکر ارسال نمی‌شود. تحلیل است، نه توصیه سرمایه‌گذاری.</footer>
</div>
<script>
(function(){
  var r=document.documentElement;
  try{var t=localStorage.getItem('desk_theme');if(t)r.setAttribute('data-theme',t);}catch(e){}
  var tb=document.getElementById('theme-toggle');
  if(tb)tb.onclick=function(){
    var cur=r.getAttribute('data-theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
    var nxt=cur==='dark'?'light':'dark'; r.setAttribute('data-theme',nxt);
    try{localStorage.setItem('desk_theme',nxt);}catch(e){}
  };
  var be=document.getElementById('btn-eq'),bd=document.getElementById('btn-dd'),se=document.getElementById('svg-eq'),sd=document.getElementById('svg-dd');
  if(be&&bd&&se&&sd){
    be.onclick=function(){se.classList.remove('hidden');sd.classList.add('hidden');be.classList.add('active');bd.classList.remove('active');};
    bd.onclick=function(){sd.classList.remove('hidden');se.classList.add('hidden');bd.classList.add('active');be.classList.remove('active');};
  }
  var sf=document.getElementById('sym-filter'),tbl=document.getElementById('trades-tbl');
  if(sf&&tbl)sf.onchange=function(){
    var v=sf.value; tbl.querySelectorAll('tbody tr').forEach(function(tr){tr.style.display=(!v||tr.dataset.sym===v)?'':'none';});
  };
})();
</script>
</body></html>`;
}

// ------------------------------------------------------------------ entry points

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/fonts/vazirmatn.woff2") return fontResponse();

    if (url.pathname === "/tg" && request.method === "POST") {
      if (request.headers.get("x-telegram-bot-api-secret-token") !== env.TG_WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      const update = await request.json().catch(() => null);
      if (update) ctx.waitUntil(handleUpdate(env, update, origin).catch(() => {}));
      return new Response("ok");
    }
    if (url.pathname === "/health") return new Response("ok");

    const cacheable = request.method === "GET" && ["/", "/index.html", "/api/status", "/api/health", "/api/trades.csv"].includes(url.pathname);
    const cacheKey = new Request(origin + url.pathname);
    if (cacheable) {
      const hit = await caches.default.match(cacheKey);
      if (hit) return hit;
    }
    const put = (resp) => { ctx.waitUntil(caches.default.put(cacheKey, resp.clone())); return resp; };

    if (url.pathname === "/api/trades.csv") {
      const csvText = await getText(env, FILES.trades);
      return put(new Response(csvText || "", {
        headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "public, max-age=60" },
      }));
    }
    if (url.pathname === "/api/health") {
      const d = await loadAll(env);
      const body = {
        updated: d.updated, market_open: marketOpen(), stale_minutes: Math.round(staleMinutes(d)),
        cadence: d.cadence, worker_dispatcher: Boolean(env.GH_TRIGGER_TOKEN),
        health: d.health, veto_audit: d.veto,
      };
      return put(new Response(JSON.stringify(body, null, 1), {
        headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
      }));
    }
    if (url.pathname === "/api/status") {
      const d = await loadAll(env);
      const body = {
        updated: d.updated, market_open: marketOpen(), stale_minutes: Math.round(staleMinutes(d)),
        accounts: books(d), exposure: exposureStats(d.state), trade_stats: d.trade_stats,
        cadence: d.cadence, latest: d.latest, positions: d.state?.tactical?.positions,
        swing: d.state?.swing?.positions, forward: forwardStats(d.forward),
        veto_audit: d.veto, health: d.health,
        news: d.news?.view ? { theme_fa: d.news.view.theme_fa, symbols: d.news.view.symbols } : null,
      };
      return put(new Response(JSON.stringify(body, null, 1), {
        headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
      }));
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const d = await loadAll(env);
      return put(new Response(page(d, env, origin), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" },
      }));
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(watchdog(env));
  },
};
