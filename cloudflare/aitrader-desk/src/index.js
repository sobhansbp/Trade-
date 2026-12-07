// AI Trading Strategy Lab & Multi-User Live Desk on Cloudflare Workers + D1 + KV.
// Preserves legacy Global GitHub Desk (/desk, /api/status, /api/health, /api/trades.csv, /tg webhook)
// including Telegram commands (/ai, /risk, /health, /run) while serving the full Multi-User Studio at /.

import { fontResponse } from "./font.js";
import {
  auditLog,
  countUsers,
  createSession,
  deleteSession,
  getSessionUser,
  hashPassword,
  sessionCookie,
  uid,
  verifyPassword,
} from "./auth.js";
import { activeSessions, fetchMarketBars, INSTRUMENTS } from "./market.js";
import { PRESET_STRATEGIES, runBacktest } from "./strategy-engine.js";
import { chatWithStrategyAI, getAiSettings, sanitizeSpec, saveAiSettings, testAiConnection } from "./ai-desk.js";
import { processLiveRun, runAllActiveLiveRuns } from "./live-engine.js";
import {
  getLegacyHealthJson,
  getLegacyStatusJson,
  getLegacyTradesCsv,
  handleLegacyTelegramUpdate,
  renderLegacyDeskHtml,
  runGlobalWatchdog,
} from "./legacy-desk.js";
import { STYLES_CSS } from "./ui/styles.js";
import CHART_JS from "./ui/chart.client.js";
import APP_JS from "./ui/app.client.js";

const SEC_HEADERS = {
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "geolocation=(), camera=(), microphone=()",
};

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'";

function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...SEC_HEADERS,
      ...extraHeaders,
    },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function computeAssetVer() {
  const s = `${STYLES_CSS.length}:${CHART_JS.length}:${APP_JS.length}`;
  let h = 2166136261;
  for (const ch of [STYLES_CSS, CHART_JS, APP_JS]) {
    for (let i = 0; i < ch.length; i += Math.max(1, Math.floor(ch.length / 256))) {
      h = Math.imul(h ^ ch.charCodeAt(i), 16777619) >>> 0;
    }
  }
  return `${s.replace(/:/g, "_")}_${h.toString(36)}`;
}
const ASSET_VER = computeAssetVer();

function appShellHtml() {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>پلتفرم معاملاتی عماد · آزمایشگاه هوشمند استراتژی</title>
  <link rel="stylesheet" href="/assets/styles.css?v=${ASSET_VER}">
</head>
<body>
  <div id="app"></div>
  <script defer src="/assets/chart.js?v=${ASSET_VER}"></script>
  <script defer src="/assets/app.js?v=${ASSET_VER}"></script>
</body>
</html>`;
}

async function requireUser(request, env) {
  const user = await getSessionUser(env, request);
  if (!user) return { error: jsonResp({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." }, 401) };
  return { user };
}

async function requireAdmin(request, env) {
  const auth = await requireUser(request, env);
  if (auth.error) return auth;
  if (auth.user.role !== "admin") {
    return { error: jsonResp({ error: "فقط مدیر سامانه به این بخش دسترسی دارد." }, 403) };
  }
  return auth;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const origin = url.origin;

    // ---------------------------------------------------------------- Static & Fonts
    if (path === "/fonts/vazirmatn.woff2") return fontResponse();
    if (path === "/health") return new Response("ok", { headers: SEC_HEADERS });

    const assetCc = url.searchParams.get("v") === ASSET_VER ? "public, max-age=31536000, immutable" : "no-cache, must-revalidate";
    if (path === "/assets/styles.css" && method === "GET") {
      return new Response(STYLES_CSS, {
        headers: { "content-type": "text/css; charset=utf-8", "cache-control": assetCc, ...SEC_HEADERS },
      });
    }
    if (path === "/assets/chart.js" && method === "GET") {
      return new Response(CHART_JS, {
        headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": assetCc, ...SEC_HEADERS },
      });
    }
    if (path === "/assets/app.js" && method === "GET") {
      return new Response(APP_JS, {
        headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": assetCc, ...SEC_HEADERS },
      });
    }
    if ((path === "/" || path === "/index.html") && method === "GET") {
      return new Response(appShellHtml(), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy": CSP_HEADER,
          ...SEC_HEADERS,
        },
      });
    }

    // ---------------------------------------------------------------- Legacy Global Desk & Telegram (/ai /risk /health /run)
    if (path === "/tg" && method === "POST") {
      if (env.TG_WEBHOOK_SECRET && request.headers.get("x-telegram-bot-api-secret-token") !== env.TG_WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      const update = await readJson(request);
      if (update) ctx.waitUntil(handleLegacyTelegramUpdate(env, update, origin).catch(() => {}));
      return new Response("ok");
    }
    if (path === "/desk" && method === "GET") {
      return new Response(await renderLegacyDeskHtml(env, origin), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60", ...SEC_HEADERS },
      });
    }
    if (path === "/api/trades.csv" && method === "GET") {
      return new Response(await getLegacyTradesCsv(env), {
        headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "public, max-age=60", ...SEC_HEADERS },
      });
    }
    if (path === "/api/health" && method === "GET") {
      return new Response(JSON.stringify(await getLegacyHealthJson(env), null, 1), {
        headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
      });
    }
    if (path === "/api/status" && method === "GET") {
      return new Response(JSON.stringify(await getLegacyStatusJson(env), null, 1), {
        headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
      });
    }

    // ---------------------------------------------------------------- Auth Endpoints
    if (path === "/api/auth/me" && method === "GET") {
      const user = await getSessionUser(env, request);
      if (user) {
        return jsonResp({ authenticated: true, needs_setup: false, user });
      }
      const nUsers = await countUsers(env);
      return jsonResp({ authenticated: false, needs_setup: nUsers === 0 });
    }

    if (path === "/api/auth/setup" && method === "POST") {
      const nUsers = await countUsers(env);
      if (nUsers > 0) return jsonResp({ error: "مدیر کل قبلاً راه‌اندازی شده است." }, 409);
      const body = await readJson(request);
      const username = String(body?.username || "").trim().toLowerCase();
      const displayName = String(body?.display_name || "مدیر کل").trim().slice(0, 60);
      const password = String(body?.password || "");
      if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
        return jsonResp({ error: "نام کاربری باید بین ۳ تا ۳۲ کاراکتر انگلیسی/عدد باشد." }, 400);
      }
      if (password.length < 6) {
        return jsonResp({ error: "رمز عبور باید حداقل ۶ کاراکتر باشد." }, 400);
      }
      const userId = uid("usr");
      const now = new Date().toISOString();
      const pwHash = await hashPassword(password);
      await env.DB.prepare(
        `INSERT INTO users (id, username, display_name, role, password_hash, active, ai_quota_day, created_at, last_login_at)
         VALUES (?, ?, ?, 'admin', ?, 1, 500, ?, ?)`
      ).bind(userId, username, displayName, pwHash, now, now).run();

      // Seed default preset strategy for admin convenience
      const preset = PRESET_STRATEGIES[0];
      await env.DB.prepare(
        `INSERT INTO strategies (id, user_id, name, description, symbol, timeframe, spec_json, is_preset, is_public, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`
      ).bind(uid("str"), userId, preset.name, preset.description, preset.symbol, preset.timeframe, JSON.stringify(preset.spec), now, now).run();

      const sess = await createSession(env, userId, request);
      await auditLog(env, userId, "admin_setup", { username });
      return jsonResp(
        { user: { id: userId, username, display_name: displayName, role: "admin", ai_quota_day: 500, ai_used_today: 0 } },
        201,
        { "set-cookie": sessionCookie(sess.token) }
      );
    }

    if (path === "/api/auth/login" && method === "POST") {
      const body = await readJson(request);
      const username = String(body?.username || "").trim().toLowerCase();
      const password = String(body?.password || "");
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const rlKey = `rl_login:${ip}:${username}`;
      if (env.KV) {
        const fails = Number((await env.KV.get(rlKey)) || 0);
        if (fails >= 10) return jsonResp({ error: "تعداد تلاش ناموفق زیاد است؛ ۱۵ دقیقه دیگر امتحان کنید." }, 429);
      }

      const row = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
      const ok = row && Number(row.active) === 1 && (await verifyPassword(password, row.password_hash));
      if (!ok) {
        if (env.KV) {
          const prev = Number((await env.KV.get(rlKey)) || 0);
          await env.KV.put(rlKey, String(prev + 1), { expirationTtl: 900 });
        }
        await auditLog(env, row?.id || null, "login_failed", { username, ip });
        return jsonResp({ error: "نام کاربری یا رمز عبور نادرست است." }, 401);
      }
      if (env.KV) await env.KV.delete(rlKey);

      const now = new Date().toISOString();
      await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now, row.id).run();
      const sess = await createSession(env, row.id, request);
      await auditLog(env, row.id, "login", { username });
      return jsonResp(
        {
          user: {
            id: row.id,
            username: row.username,
            display_name: row.display_name,
            role: row.role,
            ai_quota_day: row.ai_quota_day,
            ai_used_today: row.ai_used_today,
          },
        },
        200,
        { "set-cookie": sessionCookie(sess.token) }
      );
    }

    if (path === "/api/auth/logout" && method === "POST") {
      await deleteSession(env, request);
      return jsonResp({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
    }

    if (path === "/api/auth/password" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const body = await readJson(request);
      const cur = String(body?.current_password || "");
      const nxt = String(body?.new_password || "");
      if (nxt.length < 6) return jsonResp({ error: "رمز عبور جدید باید حداقل ۶ کاراکتر باشد." }, 400);
      const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(auth.user.id).first();
      if (!row || !(await verifyPassword(cur, row.password_hash))) {
        return jsonResp({ error: "رمز عبور فعلی نادرست است." }, 401);
      }
      const pwHash = await hashPassword(nxt);
      await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(pwHash, auth.user.id).run();
      await auditLog(env, auth.user.id, "user_change_password", { username: auth.user.username });
      return jsonResp({ ok: true });
    }

    // ---------------------------------------------------------------- Market Routes
    if (path === "/api/market/instruments" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      return jsonResp({ instruments: INSTRUMENTS, sessions: activeSessions() });
    }

    if (path === "/api/market/bars" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const symbol = url.searchParams.get("symbol") || "EURUSD=X";
      const timeframe = url.searchParams.get("timeframe") || "1h";
      const range = url.searchParams.get("range") || undefined;
      const startTs = url.searchParams.get("startTs") || undefined;
      const endTs = url.searchParams.get("endTs") || undefined;
      try {
        const data = await fetchMarketBars(symbol, timeframe, { range, startTs, endTs, closedOnly: false });
        return jsonResp({ ...data, bars: data.bars.slice(-1100) });
      } catch (e) {
        return jsonResp({ error: `دریافت داده بازار ناموفق بود: ${String(e?.message || e)}` }, 502);
      }
    }

    // ---------------------------------------------------------------- Strategies & Presets
    if (path === "/api/strategies" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const rows = await env.DB.prepare(
        "SELECT * FROM strategies WHERE user_id = ? OR is_public = 1 ORDER BY updated_at DESC LIMIT 60"
      ).bind(auth.user.id).all();
      return jsonResp({ presets: PRESET_STRATEGIES, strategies: rows.results || [] });
    }

    if (path === "/api/strategies" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      if (auth.user.role === "viewer") return jsonResp({ error: "حساب بیننده اجازه ساخت استراتژی ندارد." }, 403);
      const body = await readJson(request);
      const now = new Date().toISOString();

      let name = String(body?.name || "استراتژی جدید").trim().slice(0, 80);
      let description = String(body?.description || "").trim().slice(0, 400);
      let spec;

      if (body?.preset_id) {
        const pr = PRESET_STRATEGIES.find((p) => p.id === body.preset_id);
        if (!pr) return jsonResp({ error: "مدل پیشنهادی یافت نشد." }, 404);
        name = pr.name;
        description = pr.description;
        spec = sanitizeSpec(pr.spec);
      } else {
        spec = sanitizeSpec({
          symbol: body?.symbol || "EURUSD=X",
          timeframe: body?.timeframe || "1h",
          ...(body?.spec || {}),
        }, PRESET_STRATEGIES[0].spec);
      }

      const id = uid("str");
      await env.DB.prepare(
        `INSERT INTO strategies (id, user_id, name, description, symbol, timeframe, spec_json, is_preset, is_public, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`
      ).bind(id, auth.user.id, name, description, spec.symbol, spec.timeframe, JSON.stringify(spec), now, now).run();

      const strategy = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(id).first();
      return jsonResp({ strategy }, 201);
    }

    const stratMatch = path.match(/^\/api\/strategies\/([a-zA-Z0-9_-]+)(?:\/(chat|backtests))?$/);
    if (stratMatch) {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const [, stratId, subRoute] = stratMatch;
      const row = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(stratId).first();
      if (!row) return jsonResp({ error: "استراتژی یافت نشد." }, 404);
      if (row.user_id !== auth.user.id && !row.is_public && auth.user.role !== "admin") {
        return jsonResp({ error: "دسترسی مجاز نیست." }, 403);
      }

      if (!subRoute && method === "PUT") {
        if (row.user_id !== auth.user.id && auth.user.role !== "admin") return jsonResp({ error: "مالک استراتژی نیستید." }, 403);
        if (auth.user.role === "viewer") return jsonResp({ error: "دسترسی فقط خواندنی." }, 403);
        const body = await readJson(request);
        const oldSpec = JSON.parse(row.spec_json || "{}");
        const nextSpec = sanitizeSpec({ ...(body?.spec || oldSpec), symbol: body?.symbol || body?.spec?.symbol || row.symbol, timeframe: body?.timeframe || body?.spec?.timeframe || row.timeframe }, oldSpec);
        const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : row.name;
        const now = new Date().toISOString();
        await env.DB.prepare(
          "UPDATE strategies SET name=?, symbol=?, timeframe=?, spec_json=?, version=version+1, updated_at=? WHERE id=?"
        ).bind(name, nextSpec.symbol, nextSpec.timeframe, JSON.stringify(nextSpec), now, row.id).run();
        const updated = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(row.id).first();
        return jsonResp({ strategy: updated });
      }

      if (!subRoute && method === "DELETE") {
        if (row.user_id !== auth.user.id && auth.user.role !== "admin") return jsonResp({ error: "مالک استراتژی نیستید." }, 403);
        await env.DB.prepare("DELETE FROM strategies WHERE id = ?").bind(row.id).run();
        return jsonResp({ ok: true });
      }

      if (subRoute === "chat" && method === "GET") {
        const msgs = await env.DB.prepare(
          "SELECT id, role, content, proposed_spec_json, action, created_at FROM strategy_chats WHERE strategy_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 60"
        ).bind(row.id, auth.user.id).all();
        return jsonResp({ messages: msgs.results || [] });
      }
      if (subRoute === "chat" && method === "DELETE") {
        await env.DB.prepare(
          "DELETE FROM strategy_chats WHERE strategy_id = ? AND user_id = ?"
        ).bind(row.id, auth.user.id).run();
        return jsonResp({ ok: true });
      }

      if (subRoute === "backtests" && method === "GET") {
        const bts = await env.DB.prepare(
          "SELECT * FROM backtest_runs WHERE strategy_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 8"
        ).bind(row.id, auth.user.id).all();
        const list = bts.results || [];
        const latestRow = list[0];
        let latest = null;
        if (latestRow) {
          latest = {
            id: latestRow.id,
            strategy_id: latestRow.strategy_id,
            symbol: latestRow.symbol,
            timeframe: latestRow.timeframe,
            start_ts: latestRow.start_ts,
            end_ts: latestRow.end_ts,
            stats: JSON.parse(latestRow.stats_json),
            trades: JSON.parse(latestRow.trades_json),
            equity: JSON.parse(latestRow.equity_json),
            created_at: latestRow.created_at,
          };
        }
        return jsonResp({ latest, count: list.length });
      }
    }

    // ---------------------------------------------------------------- Conversational AI Co-Builder
    if (path === "/api/ai/chat" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      if (auth.user.role === "viewer") return jsonResp({ error: "حساب بیننده امکان گفتگو ندارد." }, 403);
      const body = await readJson(request);
      const stratId = String(body?.strategy_id || "");
      const message = String(body?.message || "").trim();
      if (!stratId || !message) return jsonResp({ error: "شناسه استراتژی و پیام الزامی است." }, 400);

      const strat = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(stratId).first();
      if (!strat) return jsonResp({ error: "استراتژی یافت نشد." }, 404);
      if (strat.user_id !== auth.user.id && !strat.is_public && auth.user.role !== "admin") {
        return jsonResp({ error: "دسترسی غیرمجاز." }, 403);
      }

      // Daily quota management
      const today = new Date().toISOString().slice(0, 10);
      let used = auth.user.ai_quota_date === today ? Number(auth.user.ai_used_today || 0) : 0;
      if (auth.user.role !== "admin" && used >= Number(auth.user.ai_quota_day || 80)) {
        return jsonResp({ error: "سقف پیام روزانه هوش مصنوعی شما تکمیل شده است." }, 429);
      }

      const histRes = await env.DB.prepare(
        "SELECT role, content FROM strategy_chats WHERE strategy_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 12"
      ).bind(stratId, auth.user.id).all();
      const history = (histRes.results || []).reverse();

      const btRow = await env.DB.prepare(
        "SELECT stats_json FROM backtest_runs WHERE strategy_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1"
      ).bind(stratId, auth.user.id).first();
      const latestBt = btRow ? { stats: JSON.parse(btRow.stats_json) } : null;

      const userMsgId = uid("msg");
      const nowUser = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO strategy_chats (id, strategy_id, user_id, role, content, action, created_at) VALUES (?, ?, ?, 'user', ?, 'none', ?)"
      ).bind(userMsgId, stratId, auth.user.id, message.slice(0, 2000), nowUser).run();

      const aiRes = await chatWithStrategyAI(env, auth.user, strat, history, message, latestBt);
      const asstId = uid("msg");
      const nowAsst = new Date().toISOString();
      const proposedStr = aiRes.proposed_spec ? JSON.stringify(aiRes.proposed_spec) : null;
      await env.DB.prepare(
        "INSERT INTO strategy_chats (id, strategy_id, user_id, role, content, proposed_spec_json, action, created_at) VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)"
      ).bind(asstId, stratId, auth.user.id, aiRes.reply, proposedStr, aiRes.action || "none", nowAsst).run();

      await env.DB.prepare("UPDATE users SET ai_used_today = ?, ai_quota_date = ? WHERE id = ?")
        .bind(used + 1, today, auth.user.id).run();

      return jsonResp({
        assistant_message: {
          id: asstId,
          role: "assistant",
          content: aiRes.reply,
          proposed_spec_json: proposedStr,
          action: aiRes.action || "none",
          created_at: nowAsst,
        },
        proposed_spec: aiRes.proposed_spec,
        action: aiRes.action,
        backtest_hint: aiRes.backtest_hint || null,
        provider_used: aiRes.provider_used,
        model_used: aiRes.model_used,
      });
    }

    // ---------------------------------------------------------------- System Status & Saved AI Prompts
    if (path === "/api/system/status" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const aiCfg = await getAiSettings(env, false);
      const liveStat = await env.DB.prepare(
        "SELECT COUNT(*) AS active_cnt, MAX(last_checked_at) AS last_chk FROM live_runs WHERE user_id = ? AND status = 'running'"
      ).bind(auth.user.id).first();
      let watchdog = null;
      if (env.KV) {
        try {
          const wRaw = await env.KV.get("watchdog:last_check");
          if (wRaw) watchdog = JSON.parse(wRaw);
        } catch {}
      }
      return jsonResp({
        execution_mode: "paper_only",
        ai_mode: aiCfg.enabled && aiCfg.provider !== "offline_rule" && aiCfg.has_key ? "external_llm" : "offline_quant",
        ai_provider: aiCfg.provider,
        ai_model: aiCfg.model || "quant-persian-v1",
        cron_schedule: "*/5 * * * *",
        active_live_runs: Number(liveStat?.active_cnt || 0),
        last_live_check_at: liveStat?.last_chk || null,
        watchdog,
      });
    }

    if (path === "/api/prompts" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const rows = await env.DB.prepare(
        "SELECT id, title, prompt, category, usage_count, created_at FROM saved_prompts WHERE user_id = ? ORDER BY created_at DESC LIMIT 60"
      ).bind(auth.user.id).all();
      return jsonResp({ prompts: rows.results || [] });
    }

    if (path === "/api/prompts" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      if (auth.user.role === "viewer") return jsonResp({ error: "حساب بیننده اجازه ذخیره ندارد." }, 403);
      const body = await readJson(request);
      const prompt = String(body?.prompt || "").trim().slice(0, 1000);
      const title = String(body?.title || prompt.slice(0, 42)).trim().slice(0, 80);
      const category = ["strategy", "backtest", "optimize", "custom"].includes(body?.category) ? body.category : "custom";
      if (!prompt) return jsonResp({ error: "متن دستور خالی است." }, 400);
      const id = uid("prm");
      const now = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO saved_prompts (id, user_id, title, prompt, category, usage_count, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)"
      ).bind(id, auth.user.id, title, prompt, category, now).run();
      return jsonResp({ prompt: { id, title, prompt, category, usage_count: 0, created_at: now } }, 201);
    }

    const promptMatch = path.match(/^\/api\/prompts\/([a-zA-Z0-9_-]+)$/);
    if (promptMatch && method === "DELETE") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      await env.DB.prepare("DELETE FROM saved_prompts WHERE id = ? AND user_id = ?").bind(promptMatch[1], auth.user.id).run();
      return jsonResp({ ok: true });
    }

    // ---------------------------------------------------------------- Custom Backtest & Comparator
    if (path === "/api/backtest" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const body = await readJson(request);
      const stratId = body?.strategy_id ? String(body.strategy_id) : null;
      let strat = stratId ? await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(stratId).first() : null;
      if (strat && strat.user_id !== auth.user.id && !strat.is_public && auth.user.role !== "admin") {
        return jsonResp({ error: "دسترسی غیرمجاز به این استراتژی." }, 403);
      }

      const fallbackSpec = strat ? JSON.parse(strat.spec_json) : PRESET_STRATEGIES[0].spec;
      const cleanSpec = sanitizeSpec(body?.spec || fallbackSpec, fallbackSpec);
      const symbol = cleanSpec.symbol = body?.symbol ? sanitizeSpec({ symbol: body.symbol }, cleanSpec).symbol : cleanSpec.symbol;
      const timeframe = cleanSpec.timeframe = body?.timeframe ? sanitizeSpec({ timeframe: body.timeframe }, cleanSpec).timeframe : cleanSpec.timeframe;

      try {
        const mkt = await fetchMarketBars(symbol, timeframe, {
          startTs: body?.start_ts,
          endTs: body?.end_ts,
          closedOnly: true,
        });
        const bt = runBacktest(mkt.bars, cleanSpec, {
          startTs: body?.start_ts,
          endTs: body?.end_ts,
          risk: cleanSpec.risk,
        });

        let btId = uid("bt");
        if (strat) {
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT INTO backtest_runs (id, strategy_id, user_id, symbol, timeframe, start_ts, end_ts, params_json, stats_json, trades_json, equity_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            btId, strat.id, auth.user.id, symbol, timeframe, bt.start_ts, bt.end_ts,
            JSON.stringify(cleanSpec.risk), JSON.stringify(bt.stats),
            JSON.stringify(bt.trades.slice(-250)), JSON.stringify(bt.equity.slice(-500)), now
          ).run();

          if (strat.user_id === auth.user.id) {
            await env.DB.prepare("UPDATE strategies SET last_bt_summary_json = ?, updated_at = ? WHERE id = ?")
              .bind(JSON.stringify(bt.stats), now, strat.id).run();
          }
        }

        return jsonResp({
          backtest: { id: btId, strategy_id: strat?.id || null, symbol, timeframe, ...bt },
          bars: mkt.bars.slice(-1100),
        });
      } catch (e) {
        return jsonResp({ error: `خطای اجرای بک‌تست: ${String(e?.message || e)}` }, 400);
      }
    }

    if (path === "/api/compare" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const body = await readJson(request);
      const ids = Array.isArray(body?.strategy_ids) ? body.strategy_ids.slice(0, 4) : [];
      if (ids.length < 2) return jsonResp({ error: "حداقل دو استراتژی انتخاب کنید." }, 400);
      const cleanBase = sanitizeSpec({ symbol: body?.symbol || "EURUSD=X", timeframe: body?.timeframe || "1h" });

      const mkt = await fetchMarketBars(cleanBase.symbol, cleanBase.timeframe, {
        startTs: body?.start_ts,
        endTs: body?.end_ts,
        closedOnly: true,
      });

      const results = [];
      for (const id of ids) {
        const sRow = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(id).first();
        if (!sRow) continue;
        if (sRow.user_id !== auth.user.id && !sRow.is_public && auth.user.role !== "admin") continue;
        const spec = sanitizeSpec(JSON.parse(sRow.spec_json || "{}"));
        const bt = runBacktest(mkt.bars, spec, { startTs: body?.start_ts, endTs: body?.end_ts, risk: spec.risk });
        results.push({ id: sRow.id, name: sRow.name, stats: bt.stats, equity: bt.equity });
      }
      return jsonResp({ symbol: cleanBase.symbol, timeframe: cleanBase.timeframe, results });
    }

    // ---------------------------------------------------------------- Live Paper Tests
    if (path === "/api/live" && method === "GET") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const all = auth.user.role === "admin" && url.searchParams.get("all") === "1";
      const q = all
        ? await env.DB.prepare("SELECT * FROM live_runs ORDER BY started_at DESC LIMIT 40").all()
        : await env.DB.prepare("SELECT * FROM live_runs WHERE user_id = ? ORDER BY started_at DESC LIMIT 40").bind(auth.user.id).all();
      return jsonResp({ runs: q.results || [] });
    }

    if (path === "/api/live" && method === "POST") {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      if (auth.user.role === "viewer") return jsonResp({ error: "حساب بیننده اجازه شروع لایوتست ندارد." }, 403);
      const body = await readJson(request);
      const strat = await env.DB.prepare("SELECT * FROM strategies WHERE id = ?").bind(String(body?.strategy_id || "")).first();
      if (!strat) return jsonResp({ error: "استراتژی یافت نشد." }, 404);
      if (strat.user_id !== auth.user.id && !strat.is_public && auth.user.role !== "admin") {
        return jsonResp({ error: "دسترسی غیرمجاز." }, 403);
      }

      if (auth.user.role !== "admin") {
        const cnt = await env.DB.prepare("SELECT COUNT(*) AS c FROM live_runs WHERE user_id = ? AND status = 'running'").bind(auth.user.id).first();
        if (Number(cnt?.c || 0) >= 5) return jsonResp({ error: "حداکثر ۵ لایوتست هم‌زمان فعال برای هر کاربر مجاز است." }, 400);
      }

      const cleanSpec = sanitizeSpec(body?.spec || JSON.parse(strat.spec_json || "{}"));
      const symbol = body?.symbol ? sanitizeSpec({ symbol: body.symbol }, cleanSpec).symbol : cleanSpec.symbol;
      const timeframe = body?.timeframe ? sanitizeSpec({ timeframe: body.timeframe }, cleanSpec).timeframe : cleanSpec.timeframe;
      const cap = Math.max(100, Math.min(10000000, Number(body?.initial_capital ?? cleanSpec.risk.initial_capital) || 10000));
      const durHours = Number(body?.duration_hours || 0);
      const now = new Date();
      const endsAt = durHours > 0 ? new Date(now.getTime() + durHours * 3600000).toISOString() : null;

      const id = uid("live");
      await env.DB.prepare(
        `INSERT INTO live_runs (id, strategy_id, user_id, name, symbol, timeframe, status, initial_capital, equity, peak, spec_json, params_json, started_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id, strat.id, auth.user.id, String(body?.name || strat.name).slice(0, 90),
        symbol, timeframe, cap, cap, cap,
        JSON.stringify(cleanSpec), JSON.stringify({ risk: cleanSpec.risk }),
        now.toISOString(), endsAt
      ).run();

      const row = await env.DB.prepare("SELECT * FROM live_runs WHERE id = ?").bind(id).first();
      try { await processLiveRun(env, row); } catch {}
      const fresh = await env.DB.prepare("SELECT * FROM live_runs WHERE id = ?").bind(id).first();
      return jsonResp({ run: fresh }, 201);
    }

    const liveMatch = path.match(/^\/api\/live\/([a-zA-Z0-9_-]+)(?:\/(step))?$/);
    if (liveMatch) {
      const auth = await requireUser(request, env);
      if (auth.error) return auth.error;
      const [, liveId, sub] = liveMatch;
      const row = await env.DB.prepare("SELECT * FROM live_runs WHERE id = ?").bind(liveId).first();
      if (!row) return jsonResp({ error: "اجرای زنده یافت نشد." }, 404);
      if (row.user_id !== auth.user.id && auth.user.role !== "admin") return jsonResp({ error: "دسترسی غیرمجاز." }, 403);

      if (sub === "step" && method === "POST") {
        const res = await processLiveRun(env, row);
        const fresh = await env.DB.prepare("SELECT * FROM live_runs WHERE id = ?").bind(liveId).first();
        return jsonResp({ result: res, run: fresh });
      }
      if (!sub && method === "PATCH") {
        const body = await readJson(request);
        const nextStatus = ["running", "paused", "stopped"].includes(body?.status) ? body.status : row.status;
        await env.DB.prepare("UPDATE live_runs SET status = ? WHERE id = ?").bind(nextStatus, liveId).run();
        const fresh = await env.DB.prepare("SELECT * FROM live_runs WHERE id = ?").bind(liveId).first();
        return jsonResp({ run: fresh });
      }
      if (!sub && method === "DELETE") {
        await env.DB.prepare("DELETE FROM live_runs WHERE id = ?").bind(liveId).run();
        return jsonResp({ ok: true });
      }
    }

    // ---------------------------------------------------------------- Admin Routes
    if (path === "/api/admin/users" && method === "GET") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      const rows = await env.DB.prepare(
        "SELECT id, username, display_name, role, active, notes, ai_quota_day, ai_used_today, ai_quota_date, created_at, last_login_at FROM users ORDER BY created_at ASC"
      ).all();
      return jsonResp({ users: rows.results || [] });
    }

    if (path === "/api/admin/users" && method === "POST") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      const body = await readJson(request);
      const username = String(body?.username || "").trim().toLowerCase();
      const displayName = String(body?.display_name || username).trim().slice(0, 60);
      const password = String(body?.password || "");
      const role = ["admin", "trader", "viewer"].includes(body?.role) ? body.role : "trader";
      const quota = Math.max(5, Math.min(2000, Number(body?.ai_quota_day) || 80));

      if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return jsonResp({ error: "نام کاربری نامعتبر است." }, 400);
      if (password.length < 6) return jsonResp({ error: "رمز عبور حداقل ۶ کاراکتر باشد." }, 400);

      const exists = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(username).first();
      if (exists) return jsonResp({ error: "این نام کاربری قبلاً ثبت شده است." }, 409);

      const userId = uid("usr");
      const pwHash = await hashPassword(password);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO users (id, username, display_name, role, password_hash, active, ai_quota_day, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      ).bind(userId, username, displayName, role, pwHash, quota, now).run();

      await auditLog(env, auth.user.id, "admin_create_user", { target: username, role, quota });
      return jsonResp({ id: userId, username, display_name: displayName, role, active: 1, ai_quota_day: quota }, 201);
    }

    const adminUserMatch = path.match(/^\/api\/admin\/users\/([a-zA-Z0-9_-]+)$/);
    if (adminUserMatch && method === "PATCH") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      const targetId = adminUserMatch[1];
      const existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first();
      if (!existing) return jsonResp({ error: "کاربر یافت نشد." }, 404);
      const body = await readJson(request);

      if (typeof body?.password === "string" && body.password.length > 0) {
        if (body.password.length < 6) return jsonResp({ error: "رمز حداقل ۶ کاراکتر باشد." }, 400);
        const pwHash = await hashPassword(body.password);
        await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(pwHash, targetId).run();
        await auditLog(env, auth.user.id, "admin_reset_password", { target: existing.username });
      }
      if (typeof body?.active === "boolean") {
        if (targetId === auth.user.id && !body.active) return jsonResp({ error: "نمی‌توانید حساب خودتان را مسدود کنید." }, 400);
        await env.DB.prepare("UPDATE users SET active = ? WHERE id = ?").bind(body.active ? 1 : 0, targetId).run();
        if (!body.active) await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(targetId).run();
        await auditLog(env, auth.user.id, "admin_toggle_user", { target: existing.username, active: body.active });
      }
      if (typeof body?.ai_quota_day === "number") {
        await env.DB.prepare("UPDATE users SET ai_quota_day = ? WHERE id = ?").bind(Math.max(0, Math.min(5000, body.ai_quota_day)), targetId).run();
      }
      return jsonResp({ ok: true });
    }

    if (path === "/api/admin/ai-settings" && method === "GET") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      return jsonResp({ settings: await getAiSettings(env, false) });
    }

    if (path === "/api/admin/ai-settings" && method === "PUT") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      const body = await readJson(request);
      const settings = await saveAiSettings(env, body || {}, auth.user.id);
      return jsonResp({ settings });
    }

    if (path === "/api/admin/ai-settings/test" && method === "POST") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      return jsonResp(await testAiConnection(env));
    }

    if (path === "/api/admin/audit" && method === "GET") {
      const auth = await requireAdmin(request, env);
      if (auth.error) return auth.error;
      const rows = await env.DB.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40").all();
      return jsonResp({ logs: rows.results || [] });
    }

    return jsonResp({ error: "مسیر یافت نشد." }, 404);
  },

  async scheduled(event, env, ctx) {
    // Every 5 minutes: process active multi-user Live Paper Tests
    ctx.waitUntil(runAllActiveLiveRuns(env));
    // Minute 35..39 hourly: run global GitHub watchdog
    const min = new Date(event?.scheduledTime || Date.now()).getUTCMinutes();
    if (min >= 35 && min <= 39) {
      ctx.waitUntil(runGlobalWatchdog(env));
    }
  },
};
