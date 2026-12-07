// Conversational AI Strategy Co-Builder + Admin AI Provider Vault (Encrypted Keys at Rest)
import { auditLog, decryptSecret, encryptSecret, maskKey } from "./auth.js";
import { sanitizeSymbol } from "./market.js";
import { ALLOWED_FIELDS, describeRuleFa } from "./strategy-engine.js";

const VALID_PROVIDERS = new Set(["offline_rule", "openai_compat", "anthropic", "groq", "gemini"]);
const VALID_OPS = new Set(["gt", "lt", "gte", "lte", "cross_above", "cross_below", "rising", "falling"]);
const VALID_TFS = new Set(["15m", "1h", "4h", "1d"]);

const clamp = (n, lo, hi, dflt) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt;
};

function sanitizeRule(rule) {
  if (!rule || typeof rule !== "object") return null;
  const left = String(rule.left || "").trim();
  const op = String(rule.op || "").trim();
  if (!ALLOWED_FIELDS.has(left) || !VALID_OPS.has(op)) return null;
  if (op === "rising" || op === "falling") {
    return { left, op, right: clamp(rule.right ?? 1, 1, 10, 1) };
  }
  const rStr = typeof rule.right === "string" ? rule.right.trim() : "";
  if (rStr && ALLOWED_FIELDS.has(rStr)) {
    return { left, op, right: rStr };
  }
  const num = Number(rule.right);
  if (!Number.isFinite(num)) return null;
  return { left, op, right: Number(num.toFixed(4)) };
}

export function sanitizeSpec(candidate, fallback) {
  const base = fallback && typeof fallback === "object" ? fallback : {
    symbol: "EURUSD=X",
    timeframe: "1h",
    direction: "both",
    entry: { logic: "AND", long: [], short: [] },
    filters: { exclude_hours_utc: [21, 22, 23], sessions: ["asia", "london", "ny"] },
    risk: {
      initial_capital: 10000, risk_per_trade_pct: 0.5, stop_type: "atr", stop_mult: 1.8,
      take_profit_rr: 2.5, partial_at_r: 1.0, partial_pct: 50, move_sl_be: true,
      trailing_atr: 0, time_stop_bars: 72, dd_throttle_pct: 6, dd_halt_pct: 12,
      cooldown_bars: 3, spread_bps: 0.9, slippage_bps: 0.25,
    },
  };
  const c = candidate && typeof candidate === "object" ? candidate : {};
  let symbol;
  try { symbol = sanitizeSymbol(c.symbol || base.symbol || "EURUSD=X"); }
  catch { symbol = sanitizeSymbol(base.symbol || "EURUSD=X"); }
  const timeframe = VALID_TFS.has(c.timeframe) ? c.timeframe : (VALID_TFS.has(base.timeframe) ? base.timeframe : "1h");
  const direction = ["both", "long", "short"].includes(c.direction) ? c.direction : (base.direction || "both");

  const cEntry = c.entry && typeof c.entry === "object" ? c.entry : {};
  const bEntry = base.entry && typeof base.entry === "object" ? base.entry : {};
  const logic = cEntry.logic === "OR" ? "OR" : (bEntry.logic === "OR" ? "OR" : "AND");

  const longClean = Array.isArray(cEntry.long) ? cEntry.long.map(sanitizeRule).filter(Boolean).slice(0, 8) : null;
  const shortClean = Array.isArray(cEntry.short) ? cEntry.short.map(sanitizeRule).filter(Boolean).slice(0, 8) : null;
  const longFinal = longClean && longClean.length ? longClean : (Array.isArray(bEntry.long) ? bEntry.long.map(sanitizeRule).filter(Boolean) : []);
  const shortFinal = shortClean && shortClean.length ? shortClean : (Array.isArray(bEntry.short) ? bEntry.short.map(sanitizeRule).filter(Boolean) : []);

  const cFilters = c.filters && typeof c.filters === "object" ? c.filters : {};
  const bFilters = base.filters && typeof base.filters === "object" ? base.filters : {};
  const exHours = Array.isArray(cFilters.exclude_hours_utc)
    ? cFilters.exclude_hours_utc.map((h) => Math.trunc(Number(h))).filter((h) => Number.isFinite(h) && h >= 0 && h <= 23)
    : (Array.isArray(bFilters.exclude_hours_utc) ? bFilters.exclude_hours_utc : [21, 22, 23]);
  const sessions = Array.isArray(cFilters.sessions)
    ? cFilters.sessions.filter((s) => ["asia", "london", "ny"].includes(s))
    : (Array.isArray(bFilters.sessions) && bFilters.sessions.length ? bFilters.sessions : ["asia", "london", "ny"]);

  const br = base.risk && typeof base.risk === "object" ? base.risk : {};
  const cr = c.risk && typeof c.risk === "object" ? c.risk : {};
  const risk = {
    initial_capital: clamp(cr.initial_capital ?? br.initial_capital, 100, 10000000, 10000),
    risk_per_trade_pct: clamp(cr.risk_per_trade_pct ?? br.risk_per_trade_pct, 0.05, 5, 0.5),
    stop_type: cr.stop_type === "pct" ? "pct" : (br.stop_type === "pct" ? "pct" : "atr"),
    stop_mult: clamp(cr.stop_mult ?? br.stop_mult, 0.25, 10, 1.8),
    take_profit_rr: clamp(cr.take_profit_rr ?? br.take_profit_rr, 0.5, 15, 2.5),
    partial_at_r: clamp(cr.partial_at_r ?? br.partial_at_r, 0, 5, 1.0),
    partial_pct: clamp(cr.partial_pct ?? br.partial_pct, 0, 90, 50),
    move_sl_be: typeof cr.move_sl_be === "boolean" ? cr.move_sl_be : (typeof br.move_sl_be === "boolean" ? br.move_sl_be : true),
    trailing_atr: clamp(cr.trailing_atr ?? br.trailing_atr, 0, 6, 0),
    time_stop_bars: Math.round(clamp(cr.time_stop_bars ?? br.time_stop_bars, 0, 500, 72)),
    dd_throttle_pct: clamp(cr.dd_throttle_pct ?? br.dd_throttle_pct, 1, 40, 6),
    dd_halt_pct: clamp(cr.dd_halt_pct ?? br.dd_halt_pct, 2, 60, 12),
    cooldown_bars: Math.round(clamp(cr.cooldown_bars ?? br.cooldown_bars, 0, 48, 3)),
    spread_bps: clamp(cr.spread_bps ?? br.spread_bps, 0, 100, 1.0),
    slippage_bps: clamp(cr.slippage_bps ?? br.slippage_bps, 0, 100, 0.3),
  };

  return {
    symbol,
    timeframe,
    direction,
    entry: { logic, long: longFinal, short: shortFinal },
    filters: { exclude_hours_utc: exHours, sessions: sessions.length ? sessions : ["asia", "london", "ny"] },
    risk,
  };
}

export async function getAiSettings(env, includeSecret = false) {
  let row = null;
  try {
    row = await env.DB.prepare("SELECT * FROM ai_settings WHERE id = 'default'").first();
  } catch {}
  const base = {
    id: "default",
    provider: row?.provider && VALID_PROVIDERS.has(row.provider) ? row.provider : "offline_rule",
    base_url: row?.base_url || "",
    model: row?.model || "",
    api_key_mask: row?.api_key_mask || "",
    has_key: Boolean(row?.api_key_enc),
    temperature: Number.isFinite(Number(row?.temperature)) ? Number(row.temperature) : 0.25,
    max_tokens: Number.isFinite(Number(row?.max_tokens)) ? Number(row.max_tokens) : 2200,
    enabled: row ? Number(row.enabled) === 1 : true,
    updated_at: row?.updated_at || null,
  };
  if (includeSecret) {
    if (row?.api_key_enc) base.api_key_plain = await decryptSecret(env, row.api_key_enc);
    else if (base.provider === "groq" && env.GROQ_API_KEY) base.api_key_plain = env.GROQ_API_KEY;
  }
  return base;
}

export async function saveAiSettings(env, patch, adminUserId) {
  const existing = await env.DB.prepare("SELECT * FROM ai_settings WHERE id = 'default'").first();
  const provider = VALID_PROVIDERS.has(patch.provider) ? patch.provider : (existing?.provider || "offline_rule");
  const baseUrl = typeof patch.base_url === "string" ? patch.base_url.trim().slice(0, 300) : (existing?.base_url || "");
  const model = typeof patch.model === "string" ? patch.model.trim().slice(0, 120) : (existing?.model || "");
  const temperature = clamp(patch.temperature ?? existing?.temperature, 0, 1.5, 0.25);
  const maxTokens = Math.round(clamp(patch.max_tokens ?? existing?.max_tokens, 256, 8192, 2200));
  const enabled = typeof patch.enabled === "boolean" ? (patch.enabled ? 1 : 0) : (existing ? Number(existing.enabled) : 1);

  let apiKeyEnc = existing?.api_key_enc || "";
  let apiKeyMask = existing?.api_key_mask || "";
  if (patch.clear_key === true) {
    apiKeyEnc = "";
    apiKeyMask = "";
  } else if (typeof patch.api_key === "string" && patch.api_key.trim().length > 0) {
    const raw = patch.api_key.trim();
    apiKeyEnc = await encryptSecret(env, raw);
    apiKeyMask = maskKey(raw);
  }

  const now = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO ai_settings (id, provider, base_url, model, api_key_enc, api_key_mask, temperature, max_tokens, enabled, updated_at)
    VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      provider = excluded.provider,
      base_url = excluded.base_url,
      model = excluded.model,
      api_key_enc = excluded.api_key_enc,
      api_key_mask = excluded.api_key_mask,
      temperature = excluded.temperature,
      max_tokens = excluded.max_tokens,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
  `).bind(provider, baseUrl, model, apiKeyEnc, apiKeyMask, temperature, maxTokens, enabled, now).run();

  await auditLog(env, adminUserId, "ai_settings_update", {
    provider,
    model,
    base_url: baseUrl,
    enabled: Boolean(enabled),
    has_key: Boolean(apiKeyEnc),
  });
  return getAiSettings(env, false);
}

function buildSystemPrompt(strategyRow, currentSpec, latestBt) {
  const fieldsList = Array.from(ALLOWED_FIELDS).join(", ");
  const opsList = Array.from(VALID_OPS).join(", ");
  const btSummary = latestBt?.stats
    ? `Latest backtest metrics: trades=${latestBt.stats.trades}, win_rate=${latestBt.stats.win_rate}%, profit_factor=${latestBt.stats.profit_factor}, total_return=${latestBt.stats.total_return_pct}%, max_dd=${latestBt.stats.max_dd_pct}%, sharpe=${latestBt.stats.sharpe}, oos_pf=${latestBt.stats.oos_profit_factor}.`
    : "No backtest has been run yet on this strategy.";

  return `You are an institutional quantitative trading strategist inside a Persian fintech trading lab ("آزمایشگاه استراتژی هوشمند عماد").
Always reply in clear, concise Persian (Farsi), explaining your reasoning quantitatively (win rate, profit factor, risk/reward, drawdown control, regime fit).
You collaborate with the user to design, refine, backtest, or launch live paper runs for a trading strategy.

Current Strategy:
- Name: ${strategyRow?.name || "استراتژی جدید"}
- JSON Spec: ${JSON.stringify(currentSpec)}
- ${btSummary}

Allowed DSL Indicators (left, or string right): ${fieldsList}
Allowed Operators (op): ${opsList}
Note: for "rising" / "falling", set right to lookback bars integer (1..5). For indicators like "bull_engulf", "bear_engulf", "pin_bull", "pin_bear", compare with 1 using gte/gt.
Allowed Timeframes: "15m", "1h", "4h", "1d".
Allowed Symbols (examples): "EURUSD=X", "GBPUSD=X", "USDJPY=X", "GC=F", "SI=F", "CL=F", "BTC-USD", "ETH-USD", "SOL-USD", "^IXIC", "^GSPC".

OUTPUT FORMAT:
Return a single JSON object (no markdown outside JSON if possible, or inside \`\`\`json ... \`\`\`) with this exact schema:
{
  "reply": "پاسخ تحلیلی کامل به فارسی برای کاربر",
  "action": "none" | "propose" | "run_backtest" | "start_live",
  "backtest_hint": { "range_days": 90 } | null,
  "proposed_spec": <full updated strategy spec object matching current Spec schema, or null if purely answering a question without editing rules>
}
Rules for action:
- Use "propose" when updating rules, symbol, timeframe, or risk parameters based on discussion.
- Use "run_backtest" ONLY when the user explicitly asks to test/backtest now (still include proposed_spec if rules changed).
- Use "start_live" ONLY when the user explicitly asks to start live paper trading now.
- Use "none" for general analysis or Q&A without changes.
Never invent metrics you did not observe. Be realistic about risk.`;
}

function extractJsonObject(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], rawText].filter(Boolean);
  for (const cand of candidates) {
    const first = cand.indexOf("{");
    const last = cand.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(cand.slice(first, last + 1));
      } catch {}
    }
  }
  return null;
}

async function callExternalLLM(cfg, systemPrompt, messages) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("AI timeout"), 24000);
  try {
    const provider = cfg.provider;
    const rawKeys = String(cfg.api_key_plain || "")
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!rawKeys.length) throw new Error("کلید API ثبت نشده است");

    // Round-robin start index so multiple keys share rate-limit budget and fail over cleanly on 401/429
    const startIdx = rawKeys.length > 1 ? Math.floor(Date.now() / 5000) % rawKeys.length : 0;
    const keys = rawKeys.map((_, idx) => rawKeys[(startIdx + idx) % rawKeys.length]);

    let lastErr = "خطا در اتصال";
    for (const key of keys) {
      try {
        if (provider === "openai_compat" || provider === "groq") {
          const defaultBase = provider === "groq" ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1";
          const base = (cfg.base_url || defaultBase).replace(/\/+$/, "");
          const model = cfg.model || (provider === "groq" ? "openai/gpt-oss-120b" : "gpt-4o-mini");
          const reqPayload = {
            model,
            temperature: cfg.temperature,
            max_tokens: cfg.max_tokens,
            messages: [{ role: "system", content: systemPrompt }, ...messages],
          };
          if (provider === "groq") reqPayload.response_format = { type: "json_object" };
          let r = await fetch(`${base}/chat/completions`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "authorization": `Bearer ${key}`,
            },
            body: JSON.stringify(reqPayload),
            signal: controller.signal,
          });
          let data = await r.json().catch(() => ({}));
          if (!r.ok && r.status === 400 && reqPayload.response_format) {
            delete reqPayload.response_format;
            r = await fetch(`${base}/chat/completions`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "authorization": `Bearer ${key}`,
              },
              body: JSON.stringify(reqPayload),
              signal: controller.signal,
            });
            data = await r.json().catch(() => ({}));
          }
          if (!r.ok) {
            lastErr = data?.error?.message || `HTTP ${r.status}`;
            if ((r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500) && keys.length > 1) continue;
            throw new Error(lastErr);
          }
          return { text: data?.choices?.[0]?.message?.content || "", model };
        }

        if (provider === "anthropic") {
          const base = (cfg.base_url || "https://api.anthropic.com/v1").replace(/\/+$/, "");
          const model = cfg.model || "claude-3-5-sonnet-latest";
          const r = await fetch(`${base}/messages`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-api-key": key,
              "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({
              model,
              max_tokens: cfg.max_tokens,
              temperature: cfg.temperature,
              system: systemPrompt,
              messages: messages.map((m) => ({
                role: m.role === "assistant" ? "assistant" : "user",
                content: String(m.content || ""),
              })),
            }),
            signal: controller.signal,
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            lastErr = data?.error?.message || `HTTP ${r.status}`;
            if ((r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500) && keys.length > 1) continue;
            throw new Error(lastErr);
          }
          const text = (data?.content || []).map((c) => c?.text || "").join("\n");
          return { text, model };
        }

        if (provider === "gemini") {
          const base = (cfg.base_url || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
          const model = cfg.model || "gemini-2.5-flash";
          const r = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: messages.map((m) => ({
                role: m.role === "assistant" ? "model" : "user",
                parts: [{ text: String(m.content || "") }],
              })),
              generationConfig: {
                temperature: cfg.temperature,
                maxOutputTokens: cfg.max_tokens,
              },
            }),
            signal: controller.signal,
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            lastErr = data?.error?.message || `HTTP ${r.status}`;
            if ((r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500) && keys.length > 1) continue;
            throw new Error(lastErr);
          }
          const text = data?.candidates?.[0]?.content?.parts?.map((p) => p?.text || "").join("\n") || "";
          return { text, model };
        }

        throw new Error(`ارائه‌دهنده ناشناخته: ${provider}`);
      } catch (innerErr) {
        lastErr = String(innerErr?.message || innerErr);
        if (keys.length === 1) throw innerErr;
      }
    }
    throw new Error(lastErr);
  } finally {
    clearTimeout(timer);
  }
}

export async function testAiConnection(env) {
  const cfg = await getAiSettings(env, true);
  if (cfg.provider === "offline_rule" || !cfg.has_key || !cfg.api_key_plain) {
    return {
      ok: true,
      mode: "offline_rule",
      provider: cfg.provider,
      message: "موتور کوانت داخلی (بدون نیاز به API خارجی) فعال و آماده است. برای اتصال مدل زبانی خارجی، ارائه‌دهنده و کلید API را وارد کنید.",
    };
  }
  const t0 = Date.now();
  try {
    const res = await callExternalLLM(cfg, "Return exact JSON: {\"ok\":true,\"status\":\"connected\"}", [
      { role: "user", content: "Connection health ping. Reply JSON only." },
    ]);
    return {
      ok: true,
      mode: "external",
      provider: cfg.provider,
      model: res.model,
      latency_ms: Date.now() - t0,
      reply_preview: String(res.text || "").slice(0, 140),
    };
  } catch (e) {
    return {
      ok: false,
      mode: "external",
      provider: cfg.provider,
      latency_ms: Date.now() - t0,
      error: String(e?.message || e),
    };
  }
}

function offlineQuantAssistant(currentSpec, userMessage, latestBt) {
  const msg = String(userMessage || "").trim();
  const low = msg.toLowerCase();

  // Handle explicit slash command shortcuts first
  if (low === "/help" || low === "دستورات") {
    return {
      reply: [
        "دستورات سریع دستیار استراتژی:",
        "• /backtest 90d — اجرای فوری بک‌تست روی بازه دلخواه (مثلا 30d / 90d / 180d)",
        "• /live — راه‌اندازی لایو تست زنده روی سرور",
        "• /optimize — بهینه‌سازی فیلتر روند و کاهش افت سرمایه بر اساس آخرین بک‌تست",
        "• /explain — توضیح ساده قوانین فعلی و نتایج",
        "• /risk 0.5 — تنظیم درصد ریسک هر معامله",
        "• /swing یا /scalp — تغییر سریع ساختار به معاملات نوسانی ۴ ساعته یا اسکالپ ۱۵ دقیقه",
      ].join("\n"),
      proposed_spec: null,
      action: "none",
      backtest_hint: null,
      provider_used: "offline_rule",
      model_used: "quant-persian-v1",
    };
  }

  const next = JSON.parse(JSON.stringify(currentSpec));
  const changes = [];

  if (low.startsWith("/scalp")) {
    next.timeframe = "15m";
    next.risk.time_stop_bars = 36;
    changes.push("ساختار برای اسکالپ ۱۵ دقیقه (توقف زمانی ۳۶ کندل) تنظیم شد");
  } else if (low.startsWith("/swing")) {
    next.timeframe = "4h";
    next.risk.time_stop_bars = 48;
    next.risk.take_profit_rr = Math.max(2.5, next.risk.take_profit_rr || 2.5);
    changes.push("ساختار برای نوسان‌گیری ۴ ساعته تنظیم شد");
  }

  // 1) Symbol intent
  const symMap = [
    [/طلا|xau|gold|gc=f/, "GC=F", "طلا (XAU/Gold)"],
    [/نقره|silver|si=f/, "SI=F", "نقره"],
    [/نفت|oil|wti|cl=f/, "CL=F", "نفت خام WTI"],
    [/بیت\s*کوین|بیت|btc/, "BTC-USD", "بیت‌کوین"],
    [/اتریوم|eth/, "ETH-USD", "اتریوم"],
    [/سولانا|sol/, "SOL-USD", "سولانا"],
    [/یورو|eurusd|eur\/usd/, "EURUSD=X", "یورو/دلار"],
    [/پوند|gbpusd|gbp/, "GBPUSD=X", "پوند/دلار"],
    [/ین|usdjpy|jpy/, "USDJPY=X", "دلار/ین"],
    [/فرانک|usdchf|chf/, "USDCHF=X", "دلار/فرانک"],
    [/نزدک|nasdaq|ixic/, "^IXIC", "نزدک"],
    [/اس.?اند.?پی|sp500|gspc/, "^GSPC", "S&P 500"],
  ];
  for (const [re, sym, label] of symMap) {
    if (re.test(low)) {
      if (next.symbol !== sym) {
        next.symbol = sym;
        changes.push(`نماد معاملاتی روی «${label}» تنظیم شد`);
      }
      break;
    }
  }

  // 2) Timeframe intent
  const tfMap = [
    [/15m|۱۵\s*دقیقه|15\s*دقیقه|اسکالپ/, "15m", "۱۵ دقیقه"],
    [/4h|۴\s*ساعت|4\s*ساعت/, "4h", "۴ ساعته"],
    [/1d|روزانه|دیلی|daily/, "1d", "روزانه"],
    [/1h|۱\s*ساعت|1\s*ساعت|ساعتی/, "1h", "۱ ساعته"],
  ];
  for (const [re, tf, label] of tfMap) {
    if (re.test(low)) {
      if (next.timeframe !== tf) {
        next.timeframe = tf;
        changes.push(`تایم‌فریم به «${label}» تغییر کرد`);
      }
      break;
    }
  }

  // 3) Direction
  if (/فقط\s*خرید|long\s*only|صرفا\s*لانگ/.test(low)) {
    next.direction = "long";
    changes.push("جهت معاملات به «فقط خرید (Long)» محدود شد");
  } else if (/فقط\s*فروش|short\s*only|صرفا\s*شورت/.test(low)) {
    next.direction = "short";
    changes.push("جهت معاملات به «فقط فروش (Short)» محدود شد");
  } else if (/دوطرفه|هم خرید هم فروش|both/.test(low)) {
    next.direction = "both";
    changes.push("جهت معاملات به «دوطرفه» تنظیم شد");
  }

  // 4) Strategy archetype construction / replacement
  if (/پولبک|pullback|بولینگر|اشباع|بازگشت|mean/.test(low)) {
    next.entry = {
      logic: "AND",
      long: [
        { left: "close", op: "gt", right: "ema200" },
        { left: "bb_z", op: "lt", right: -0.6 },
        { left: "rsi14", op: "lt", right: 44 },
        { left: "rsi14", op: "rising", right: 1 },
      ],
      short: [
        { left: "close", op: "lt", right: "ema200" },
        { left: "bb_z", op: "gt", right: 0.6 },
        { left: "rsi14", op: "gt", right: 56 },
        { left: "rsi14", op: "falling", right: 1 },
      ],
    };
    changes.push("قوانین به مدل «پولبک هوشمند به باند ارزش (EMA200 + Bollinger + چرخش RSI)» بازطراحی شد");
  } else if (/شکست|breakout|دانچیان|donchian/.test(low)) {
    next.entry = {
      logic: "AND",
      long: [
        { left: "close", op: "gte", right: "don_hi" },
        { left: "close", op: "gt", right: "ema100" },
        { left: "adx14", op: "gt", right: 20 },
      ],
      short: [
        { left: "close", op: "lte", right: "don_lo" },
        { left: "close", op: "lt", right: "ema100" },
        { left: "adx14", op: "gt", right: 20 },
      ],
    };
    changes.push("قوانین به مدل «شکست کانال ۲۰ کندلی دانچیان + فیلتر روند EMA100 و قدرت ADX>20» تنظیم شد");
  } else if (/پین|انگلف|پرایس\s*اکشن|الگو|کندل/.test(low)) {
    next.entry = {
      logic: "AND",
      long: [
        { left: "close", op: "gt", right: "ema50" },
        { left: "pin_bull", op: "gte", right: 1 },
        { left: "rsi14", op: "lt", right: 62 },
      ],
      short: [
        { left: "close", op: "lt", right: "ema50" },
        { left: "pin_bear", op: "gte", right: 1 },
        { left: "rsi14", op: "gt", right: 38 },
      ],
    };
    changes.push("قوانین بر پایه «پرایس اکشن کندلی (Pin Bar) در جهت EMA50» چیده شد");
  } else if (/مکدی|macd|مومنتوم|تقاطع|کراس/.test(low)) {
    next.entry = {
      logic: "AND",
      long: [
        { left: "close", op: "gt", right: "ema200" },
        { left: "ema9", op: "cross_above", right: "ema20" },
        { left: "macd_hist", op: "gt", right: 0 },
        { left: "adx14", op: "gt", right: 18 },
      ],
      short: [
        { left: "close", op: "lt", right: "ema200" },
        { left: "ema9", op: "cross_below", right: "ema20" },
        { left: "macd_hist", op: "lt", right: 0 },
        { left: "adx14", op: "gt", right: 18 },
      ],
    };
    changes.push("قوانین بر پایه «تقاطع EMA9/EMA20 + تایید هیستوگرام MACD و روند EMA200» ساخته شد");
  }

  // 5) Numeric parameter tweaks
  const riskMatch = msg.match(/(?:ریسک|risk)\s*(?:هر\s*معامله)?\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i);
  if (riskMatch) {
    next.risk.risk_per_trade_pct = clamp(riskMatch[1].replace(",", "."), 0.1, 5, next.risk.risk_per_trade_pct);
    changes.push(`ریسک هر معامله روی ${next.risk.risk_per_trade_pct}٪ تنظیم شد`);
  }
  const rrMatch = msg.match(/(?:ریوارد|تارگت|هدف|rr|tp)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i);
  if (rrMatch) {
    next.risk.take_profit_rr = clamp(rrMatch[1].replace(",", "."), 0.8, 12, next.risk.take_profit_rr);
    changes.push(`نسبت تارگت (R:R) به ${next.risk.take_profit_rr} تغییر کرد`);
  }
  const slMatch = msg.match(/(?:حد\s*ضرر|استاپ|sl)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i);
  if (slMatch) {
    next.risk.stop_mult = clamp(slMatch[1].replace(",", "."), 0.4, 8, next.risk.stop_mult);
    changes.push(`ضریب حد ضرر (ATR) روی ${next.risk.stop_mult} قرار گرفت`);
  }
  const capMatch = msg.match(/(?:سرمایه|بالانس|capital)\s*[:=]?\s*(\d+)/i);
  if (capMatch) {
    next.risk.initial_capital = clamp(capMatch[1], 100, 10000000, next.risk.initial_capital);
    changes.push(`سرمایه اولیه به ${next.risk.initial_capital} دلار تغییر یافت`);
  }
  if (/تریل|trailing/.test(low)) {
    next.risk.trailing_atr = next.risk.trailing_atr > 0 ? next.risk.trailing_atr : 1.6;
    changes.push(`حد ضرر متحرک (Trailing ${next.risk.trailing_atr}×ATR) فعال شد`);
  }

  // 6) Improve / optimize existing backtest if user asks for diagnosis/improvement
  if (/\/optimize|بهتر|بهینه|دراوداون|ضرر|اصلاح|تقویت|فیلتر|بهبود/.test(low)) {
    const st = latestBt?.stats;
    if (!next.entry.long.some((r) => r.left === "adx14")) {
      next.entry.long.push({ left: "adx14", op: "gt", right: 18 });
      next.entry.short.push({ left: "adx14", op: "gt", right: 18 });
      changes.push("فیلتر ADX>18 برای حذف بازارهای خنثی و کم‌رمق اضافه شد");
    }
    if (st && st.max_dd_pct > 10) {
      next.risk.risk_per_trade_pct = Math.max(0.25, Number((next.risk.risk_per_trade_pct * 0.7).toFixed(2)));
      next.risk.partial_at_r = 1.0;
      next.risk.partial_pct = 50;
      next.risk.move_sl_be = true;
      changes.push(`به دلیل افت سرمایه قبلی (${st.max_dd_pct}٪)، ریسک به ${next.risk.risk_per_trade_pct}٪ کاهش یافت و سیو سود +1R + ریسک‌فری فعال شد`);
    } else if (next.risk.cooldown_bars < 3) {
      next.risk.cooldown_bars = 3;
      changes.push("دوره خنک‌سازی بین معاملات روی ۳ کندل تنظیم شد تا از اورترید جلوگیری شود");
    }
  }

  // 7) Action intent & date range hint
  let action = changes.length ? "propose" : "none";
  let backtestHint = null;
  const daysMatch = msg.match(/(\d+)\s*(?:روز|day|d\b)/i);
  const monthsMatch = msg.match(/(\d+)\s*(?:ماه|month|m\b)/i);
  if (daysMatch) backtestHint = { range_days: clamp(daysMatch[1], 3, 730, 90) };
  else if (monthsMatch) backtestHint = { range_days: clamp(Number(monthsMatch[1]) * 30, 7, 730, 90) };
  else if (/هفته|week/.test(low)) backtestHint = { range_days: 14 };
  else if (/امسال|سال/.test(low)) backtestHint = { range_days: 365 };

  if (/^\/live\b|لایو\s*تست|روی\s*لایو|اجرای\s*زنده|live\s*test|start\s*live/.test(low)) {
    action = "start_live";
  } else if (/^\/backtest\b|بک.?تست|backtest|تست\s*کن|تستش\s*کن|آزمایش\s*کن|شبیه.?سازی/.test(low)) {
    action = "run_backtest";
  }

  const sanitized = sanitizeSpec(next, currentSpec);
  const longDesc = sanitized.entry.long.map(describeRuleFa).join(" و ") || "بدون شرط خرید";
  const shortDesc = sanitized.entry.short.map(describeRuleFa).join(" و ") || "بدون شرط فروش";

  const lines = [];
  if (changes.length) {
    lines.push("بر اساس درخواست شما، تنظیمات زیر روی مدل اعمال شد:");
    for (const ch of changes) lines.push(`• ${ch}`);
  } else if (action === "run_backtest") {
    lines.push("در حال آماده‌سازی و اجرای بک‌تست با قوانین فعلی استراتژی روی داده‌های واقعی بازار...");
  } else if (action === "start_live") {
    lines.push("در حال راه‌اندازی لایوتست زنده (Live Paper) با پارامترهای تاییدشده روی سرور...");
  } else {
    lines.push("من دستیارت کوانت استراتژی هستم. می‌توانید به زبان ساده درباره نماد (مثل طلا، یورو/دلار، بیت‌کوین)، تایم‌فریم، قوانین ورود (EMA، RSI، بولینگر، دانچیان، MACD، پین‌بار)، ریسک و حد ضرر با من صحبت کنید یا بگویید «بک‌تست ۹۰ روزه بگیر» و «لایو تست شروع کن».");
  }

  lines.push("");
  lines.push(`خلاصه منطق فعلی روی ${sanitized.symbol} (${sanitized.timeframe}):`);
  if (sanitized.direction !== "short") lines.push(`• شرایط خرید (Long): ${longDesc}`);
  if (sanitized.direction !== "long") lines.push(`• شرایط فروش (Short): ${shortDesc}`);
  lines.push(`• مدیریت ریسک: ریسک ${sanitized.risk.risk_per_trade_pct}٪ | SL ${sanitized.risk.stop_mult} ATR | تارگت ${sanitized.risk.take_profit_rr}R | سیو سود در ${sanitized.risk.partial_at_r}R`);

  if (latestBt?.stats && !changes.length && action === "none") {
    const s = latestBt.stats;
    lines.push(`• آخرین بک‌تست: ${s.trades} معامله، نرخ برد ${s.win_rate}٪، فاکتور سود ${s.profit_factor}، بازده ${s.total_return_pct}٪ و بیشینه افت ${s.max_dd_pct}٪.`);
  }

  return {
    reply: lines.join("\n"),
    proposed_spec: changes.length ? sanitized : null,
    action,
    backtest_hint: backtestHint,
    provider_used: "offline_rule",
    model_used: "quant-persian-v1",
  };
}

export async function chatWithStrategyAI(env, user, strategyRow, historyRows, userMessage, latestBt) {
  let currentSpec;
  try {
    currentSpec = sanitizeSpec(JSON.parse(strategyRow.spec_json || "{}"));
  } catch {
    currentSpec = sanitizeSpec({});
  }

  const cfg = await getAiSettings(env, true);
  const useExternal = cfg.enabled && cfg.provider !== "offline_rule" && Boolean(cfg.api_key_plain);

  if (useExternal) {
    try {
      const systemPrompt = buildSystemPrompt(strategyRow, currentSpec, latestBt);
      const recent = (historyRows || []).slice(-10).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      }));
      recent.push({ role: "user", content: userMessage });
      const raw = await callExternalLLM(cfg, systemPrompt, recent);
      const parsed = extractJsonObject(raw.text);
      if (parsed && typeof parsed.reply === "string") {
        const action = ["none", "propose", "run_backtest", "start_live"].includes(parsed.action)
          ? parsed.action
          : (parsed.proposed_spec ? "propose" : "none");
        const proposed = parsed.proposed_spec ? sanitizeSpec(parsed.proposed_spec, currentSpec) : null;
        return {
          reply: parsed.reply,
          proposed_spec: proposed,
          action,
          backtest_hint: parsed.backtest_hint || null,
          provider_used: cfg.provider,
          model_used: raw.model,
        };
      }
      return {
        reply: raw.text || "پاسخی از مدل دریافت نشد.",
        proposed_spec: null,
        action: "none",
        backtest_hint: null,
        provider_used: cfg.provider,
        model_used: raw.model,
      };
    } catch (e) {
      const fb = offlineQuantAssistant(currentSpec, userMessage, latestBt);
      return {
        ...fb,
        fallback_reason: String(e?.message || e),
        reply: `⚠ اتصال به مدل خارجی (${cfg.provider}) موقتاً با خطا روبرو شد (${String(e?.message || e).slice(0, 90)}) و پاسخ توسط موتور کوانت داخلی تولید گردید:\n\n${fb.reply}`,
      };
    }
  }

  return offlineQuantAssistant(currentSpec, userMessage, latestBt);
}
