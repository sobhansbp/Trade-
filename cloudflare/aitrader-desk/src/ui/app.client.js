// Frontend Application for Multi-User AI Trading Strategy Lab & Live Desk
// Security: zero innerHTML on user/external content; all DOM built safely via textContent.

(function () {
  const root = document.getElementById("app");
  const state = {
    user: null,
    needsSetup: false,
    tab: "studio",
    instruments: [],
    presets: [],
    strategies: [],
    activeStrategyId: null,
    activeSpec: null,
    symbol: "EURUSD=X",
    timeframe: "1h",
    market: null,
    chatMessages: [],
    backtest: null,
    selectedTrade: null,
    liveRuns: [],
    activeLiveId: null,
    compareResult: null,
    adminUsers: [],
    aiSettings: null,
    auditLogs: [],
    autoRefresh: true,
    busy: {},
    bannerDismissed: false,
    sysStatus: null,
    showSysDrawer: false,
    savedPrompts: [],
    aiSubTab: "chat",
    btTab: "summary",
    symCat: "همه",
    showRightPanel: true,
    showLeftPanel: true,
    showPasswordBox: false,
    panels: { market: true, presets: false, myStrats: true, btConfig: false, btAdv: false, btReport: true, rules: false },
    chartType: "candles",
    activeTool: "cross",
    magnet: true,
    autoScale: true,
    chartFullscreen: false,
    wideChart: false,
    indMenuOpen: false,
    notePrompt: null,
    overlays: { ema9: false, ema20: true, ema50: true, ema200: true, bb: false, vwap: false, don: false, vol: true, rsi: true, macd: false },
  };

  function loadDrawings(sym) {
    try {
      const raw = localStorage.getItem(`aitrader_drawings_${sym}`);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }
  function saveDrawings(sym, list) {
    try { localStorage.setItem(`aitrader_drawings_${sym}`, JSON.stringify((list || []).slice(-80))); } catch {}
  }

  let chartInst = null;
  let refreshTimer = null;
  let dateStartVal = "";
  let dateEndVal = "";

  // Init default date inputs (last 90 days in YYYY-MM-DDTHH:MM UTC/local format)
  function setDatePreset(days) {
    const end = new Date();
    const start = new Date(end.getTime() - days * 86400000);
    dateEndVal = end.toISOString().slice(0, 16);
    dateStartVal = start.toISOString().slice(0, 16);
  }
  setDatePreset(90);

  // ------------------------------------------------------------------ Helpers

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = String(v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "value") node.value = v;
        else if (k === "checked") node.checked = Boolean(v);
        else if (k === "disabled") node.disabled = Boolean(v);
        else node.setAttribute(k, String(v));
      }
    }
    const appendChildSafe = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) {
        for (const item of c) appendChildSafe(item);
        return;
      }
      node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    for (const c of children) appendChildSafe(c);
    return node;
  }

  function toast(msg, isErr = false) {
    document.querySelectorAll(".toast").forEach((x) => x.remove());
    const t = el("div", { class: `toast${isErr ? " err" : ""}`, text: msg });
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body && typeof opts.body === "object" && !(opts.body instanceof FormData)) {
      headers["content-type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    const r = await fetch(path, { credentials: "same-origin", ...opts, headers });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error || `خطای سرور (${r.status})`);
    return data;
  }

  function fmtPx(v) {
    const x = Number(v);
    if (!Number.isFinite(x)) return "-";
    const a = Math.abs(x);
    if (a >= 1000) return x.toFixed(1);
    if (a >= 10) return x.toFixed(2);
    if (a >= 1) return x.toFixed(4);
    return x.toFixed(5);
  }

  function fmtMoney(v) {
    const x = Number(v);
    if (!Number.isFinite(x)) return "-";
    return (x < 0 ? "-$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtDateFa(iso) {
    if (!iso) return "-";
    try {
      return new Date(iso).toISOString().slice(0, 16).replace("T", " ");
    } catch { return String(iso); }
  }

  function roleLabel(role) {
    return { admin: "مدیر کل", trader: "معامله‌گر", viewer: "بیننده" }[role] || role;
  }

  function activeStrategy() {
    return state.strategies.find((s) => s.id === state.activeStrategyId) || state.strategies[0] || null;
  }

  // ------------------------------------------------------------------ Data Loaders

  async function bootstrap() {
    try {
      const savedTheme = localStorage.getItem("aitrader_theme");
      if (savedTheme === "light" || savedTheme === "dark") document.documentElement.setAttribute("data-theme", savedTheme);
    } catch {}
    try {
      const me = await api("/api/auth/me");
      state.needsSetup = Boolean(me.needs_setup);
      if (me.authenticated && me.user) {
        state.user = me.user;
        await loadWorkspaceData();
      }
    } catch (e) {
      toast(e.message, true);
    }
    render();
    startAutoRefresh();
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && (state.chartFullscreen || state.indMenuOpen || state.notePrompt)) {
        state.chartFullscreen = false;
        state.indMenuOpen = false;
        state.notePrompt = null;
        render();
        if (chartInst) chartInst.scheduleDraw();
      }
    });
  }

  async function loadWorkspaceData() {
    const [instRes, stratRes, liveRes, sysRes, prmRes] = await Promise.all([
      api("/api/market/instruments"),
      api("/api/strategies"),
      api("/api/live"),
      api("/api/system/status").catch(() => null),
      api("/api/prompts").catch(() => ({ prompts: [] })),
    ]);
    state.instruments = instRes.instruments || [];
    state.presets = stratRes.presets || [];
    state.strategies = stratRes.strategies || [];
    state.liveRuns = liveRes.runs || [];
    state.sysStatus = sysRes;
    state.savedPrompts = prmRes.prompts || [];

    if (!state.activeStrategyId && state.strategies.length) {
      await selectStrategy(state.strategies[0].id, false);
    } else if (!state.strategies.length && state.presets.length) {
      // Auto-select market view even before cloning a strategy
      await loadMarketBars();
    } else {
      await loadMarketBars();
    }
    if (state.user?.role === "admin") {
      loadAdminData().catch(() => {});
    }
  }

  async function savePromptItem(title, prompt, category = "custom") {
    if (!String(prompt || "").trim()) { toast("متن دستور خالی است", true); return; }
    try {
      const res = await api("/api/prompts", { method: "POST", body: { title: title || prompt.slice(0, 36), prompt, category } });
      state.savedPrompts.unshift(res.prompt);
      toast("دستور ذخیره شد ★");
      render();
    } catch (e) { toast(e.message, true); }
  }

  async function deletePromptItem(id) {
    try {
      await api(`/api/prompts/${id}`, { method: "DELETE" });
      state.savedPrompts = state.savedPrompts.filter((p) => p.id !== id);
      render();
    } catch (e) { toast(e.message, true); }
  }

  async function clearChatHistory() {
    if (!state.activeStrategyId) return;
    try {
      await api(`/api/strategies/${state.activeStrategyId}/chat`, { method: "DELETE" });
      state.chatMessages = [];
      toast("گفتگو پاک شد");
      render();
    } catch (e) { toast(e.message, true); }
  }

  async function loadAdminData() {
    const [uRes, aiRes, logRes] = await Promise.all([
      api("/api/admin/users"),
      api("/api/admin/ai-settings"),
      api("/api/admin/audit"),
    ]);
    state.adminUsers = uRes.users || [];
    state.aiSettings = aiRes.settings || null;
    state.auditLogs = logRes.logs || [];
  }

  async function loadMarketBars(keepViewport = false) {
    try {
      const range = state.timeframe === "15m" ? "30d" : state.timeframe === "1h" ? "180d" : "5y";
      const data = await api(`/api/market/bars?symbol=${encodeURIComponent(state.symbol)}&timeframe=${encodeURIComponent(state.timeframe)}&range=${range}`);
      state.market = data;
      if (chartInst) {
        chartInst.setSymbolMeta(state.symbol, state.timeframe);
        const liveRun = state.liveRuns.find((r) => r.id === state.activeLiveId && r.symbol === state.symbol);
        let openPos = null;
        try { openPos = liveRun?.position_json ? JSON.parse(liveRun.position_json) : null; } catch {}
        chartInst.setData({
          bars: data.bars || [],
          trades: state.backtest?.trades || [],
          openPosition: openPos,
          selectedTradeId: state.selectedTrade?.id || null,
          keepViewport,
          drawings: loadDrawings(state.symbol),
        });
      }
      updateTopMarketStrip();
    } catch (e) {
      toast(`خطا در دریافت چارت: ${e.message}`, true);
    }
  }

  async function selectStrategy(id, shouldRender = true) {
    state.activeStrategyId = id;
    const s = state.strategies.find((x) => x.id === id);
    if (!s) return;
    try { state.activeSpec = JSON.parse(s.spec_json); } catch { state.activeSpec = null; }
    if (state.activeSpec?.symbol) state.symbol = state.activeSpec.symbol;
    if (state.activeSpec?.timeframe) state.timeframe = state.activeSpec.timeframe;
    state.backtest = null;
    state.selectedTrade = null;
    const [chatRes, btRes] = await Promise.all([
      api(`/api/strategies/${id}/chat`).catch(() => ({ messages: [] })),
      api(`/api/strategies/${id}/backtests`).catch(() => ({ latest: null })),
    ]);
    state.chatMessages = chatRes.messages || [];
    if (btRes.latest) state.backtest = btRes.latest;
    await loadMarketBars(false);
    if (shouldRender) render();
  }

  function startAutoRefresh() {
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(() => {
      if (state.user && state.autoRefresh && state.tab === "studio") {
        loadMarketBars(true);
      }
    }, 20000);
  }

  function updateTopMarketStrip() {
    const pxEl = document.getElementById("chart-live-px");
    if (pxEl && state.market) {
      const ch = state.market.change_pct || 0;
      pxEl.textContent = `${fmtPx(state.market.last_price)} (${ch >= 0 ? "+" : ""}${ch}%)`;
      pxEl.className = `num ${ch >= 0 ? "good" : "bad"}`;
    }
  }

  // ------------------------------------------------------------------ Actions

  async function handleLoginSubmit(username, password) {
    state.busy.auth = true; render();
    try {
      const res = await api("/api/auth/login", { method: "POST", body: { username, password } });
      state.user = res.user;
      state.needsSetup = false;
      await loadWorkspaceData();
      toast(`خوش آمدید ${res.user.display_name}`);
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy.auth = false; render();
    }
  }

  async function handleSetupSubmit(username, displayName, password) {
    state.busy.auth = true; render();
    try {
      const res = await api("/api/auth/setup", { method: "POST", body: { username, display_name: displayName, password } });
      state.user = res.user;
      state.needsSetup = false;
      await loadWorkspaceData();
      toast("حساب مدیر کل ایجاد و پلتفرم آماده بهره‌برداری شد.");
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy.auth = false; render();
    }
  }

  async function clonePreset(presetId) {
    try {
      const res = await api("/api/strategies", { method: "POST", body: { preset_id: presetId } });
      state.strategies.unshift(res.strategy);
      await selectStrategy(res.strategy.id, true);
      toast(`مدل «${res.strategy.name}» به آزمایشگاه شما اضافه شد.`);
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function createCustomStrategy() {
    const name = "استراتژی اختصاصی جدید";
    try {
      const res = await api("/api/strategies", {
        method: "POST",
        body: { name, symbol: state.symbol, timeframe: state.timeframe },
      });
      state.strategies.unshift(res.strategy);
      await selectStrategy(res.strategy.id, true);
      toast("استراتژی خام جدید ساخته شد. با هوش مصنوعی در سمت چپ برای چیدن قوانین گفتگو کنید.");
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function saveActiveSpec() {
    if (!state.activeStrategyId || !state.activeSpec) return;
    try {
      state.activeSpec.symbol = state.symbol;
      state.activeSpec.timeframe = state.timeframe;
      const res = await api(`/api/strategies/${state.activeStrategyId}`, {
        method: "PUT",
        body: { symbol: state.symbol, timeframe: state.timeframe, spec: state.activeSpec },
      });
      const idx = state.strategies.findIndex((s) => s.id === res.strategy.id);
      if (idx >= 0) state.strategies[idx] = res.strategy;
      toast("تنظیمات و قوانین استراتژی ذخیره شد.");
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function runCustomBacktest(overrideHint = null) {
    if (!state.activeStrategyId || !state.activeSpec) {
      toast("ابتدا یک استراتژی از لیست انتخاب یا از مدل‌های پیشنهادی کپی کنید.", true);
      return;
    }
    state.busy.backtest = true; render();
    try {
      if (overrideHint?.range_days) setDatePreset(overrideHint.range_days);
      const startIso = dateStartVal ? new Date(dateStartVal + ":00Z").toISOString() : undefined;
      const endIso = dateEndVal ? new Date(dateEndVal + ":00Z").toISOString() : undefined;
      state.activeSpec.symbol = state.symbol;
      state.activeSpec.timeframe = state.timeframe;
      const res = await api("/api/backtest", {
        method: "POST",
        body: {
          strategy_id: state.activeStrategyId,
          symbol: state.symbol,
          timeframe: state.timeframe,
          start_ts: startIso,
          end_ts: endIso,
          spec: state.activeSpec,
        },
      });
      state.backtest = res.backtest;
      state.selectedTrade = (res.backtest?.trades || []).slice(-1)[0] || null;
      state.panels.btReport = true;
      state.btTab = "summary";
      if (res.bars?.length && state.market) state.market.bars = res.bars;
      toast(`بک‌تست کامل شد: ${res.backtest.stats.trades} معامله | بازده ${res.backtest.stats.total_return_pct}%`);
    } catch (e) {
      toast(`خطای بک‌تست: ${e.message}`, true);
    } finally {
      state.busy.backtest = false;
      render();
      if (chartInst && state.selectedTrade) chartInst.focusTrade(state.selectedTrade);
    }
  }

  async function sendChat(text) {
    if (!text.trim() || !state.activeStrategyId) return;
    state.busy.chat = true;
    state.chatMessages.push({ role: "user", content: text.trim(), created_at: new Date().toISOString() });
    render();
    try {
      const res = await api("/api/ai/chat", {
        method: "POST",
        body: { strategy_id: state.activeStrategyId, message: text.trim() },
      });
      state.chatMessages.push(res.assistant_message);
      if (res.proposed_spec) {
        state.activeSpec = res.proposed_spec;
        if (res.proposed_spec.symbol) state.symbol = res.proposed_spec.symbol;
        if (res.proposed_spec.timeframe) state.timeframe = res.proposed_spec.timeframe;
        // Persist automatically to active strategy
        await api(`/api/strategies/${state.activeStrategyId}`, {
          method: "PUT",
          body: { symbol: state.symbol, timeframe: state.timeframe, spec: state.activeSpec },
        }).catch(() => {});
        await loadMarketBars(false);
      }
      if (res.action === "run_backtest") {
        await runCustomBacktest(res.backtest_hint || null);
        return;
      }
      if (res.action === "start_live") {
        await startLiveRunFromActive(24);
        return;
      }
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy.chat = false;
      render();
      const box = document.getElementById("chat-scroll");
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  async function startLiveRunFromActive(durationHours = 72, customCapital = null, customRisk = null) {
    const strat = activeStrategy();
    if (!strat) { toast("ابتدا یک استراتژی انتخاب کنید.", true); return; }
    state.busy.live = true; render();
    try {
      const specCopy = JSON.parse(JSON.stringify(state.activeSpec || JSON.parse(strat.spec_json)));
      if (customCapital) specCopy.risk.initial_capital = Number(customCapital);
      if (customRisk) specCopy.risk.risk_per_trade_pct = Number(customRisk);
      const res = await api("/api/live", {
        method: "POST",
        body: {
          strategy_id: strat.id,
          name: `${strat.name} (${state.symbol})`,
          symbol: state.symbol,
          timeframe: state.timeframe,
          initial_capital: specCopy.risk.initial_capital,
          duration_hours: Number(durationHours) || 0,
          spec: specCopy,
        },
      });
      state.liveRuns.unshift(res.run);
      state.activeLiveId = res.run.id;
      state.tab = "live";
      toast("لایوتست زنده روی سرور کلودفلر با موفقیت استارت خورد.");
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.busy.live = false; render();
    }
  }

  // ------------------------------------------------------------------ Mini Equity SVG

  function buildEquitySvg(points) {
    if (!points || points.length < 2) return el("div", { class: "muted small", text: "منحنی سرمایه پس از حداقل ۲ نقطه رسم می‌شود." });
    const W = 520, H = 135, P = 14;
    const vals = points.map((p) => Number(p.equity ?? p.eq ?? 10000));
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const span = Math.max(1e-6, hi - lo);
    const coords = vals.map((v, i) => {
      const x = P + (i / (vals.length - 1)) * (W - 2 * P);
      const y = P + (1 - (v - lo) / span) * (H - 2 * P);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");

    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("class", "equity-mini");
    const poly = document.createElementNS(svgNs, "polyline");
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", vals[vals.length - 1] >= vals[0] ? "#10d68a" : "#ff5c6c");
    poly.setAttribute("stroke-width", "2.2");
    poly.setAttribute("points", coords);
    svg.appendChild(poly);
    return svg;
  }

  // ------------------------------------------------------------------ Views

  function renderAuthView() {
    let uVal = "admin", dVal = "مدیر سامانه", pVal = "";
    const submit = (e) => {
      e.preventDefault();
      if (state.needsSetup) handleSetupSubmit(uVal, dVal, pVal);
      else handleLoginSubmit(uVal, pVal);
    };

    const form = el("form", { class: "auth-card", onSubmit: submit },
      el("div", { class: "brand-mark" },
        el("div", { class: "brand-logo", text: "AI" }),
        el("div", null,
          el("h1", { class: "brand-title", text: "عماد · آزمایشگاه استراتژی معاملاتی" }),
          el("p", { class: "brand-sub", text: state.needsSetup ? "راه‌اندازی اولیه: ساخت حساب مدیر کل" : "ورود اختصاصی کاربران به محیط تحلیل و بک‌تست" })
        )
      ),
      el("div", { class: "field" },
        el("label", { text: "نام کاربری" }),
        el("input", { class: "inp ltr", required: true, value: state.needsSetup ? "admin" : "", placeholder: "username", onInput: (e) => { uVal = e.target.value; } })
      ),
      state.needsSetup ? el("div", { class: "field" },
        el("label", { text: "نام نمایشی" }),
        el("input", { class: "inp", required: true, value: dVal, onInput: (e) => { dVal = e.target.value; } })
      ) : null,
      el("div", { class: "field" },
        el("label", { text: "رمز عبور" }),
        el("input", { class: "inp ltr", type: "password", required: true, minlength: "6", placeholder: "••••••••", onInput: (e) => { pVal = e.target.value; } })
      ),
      el("button", { class: "btn btn-primary", type: "submit", disabled: state.busy.auth, text: state.busy.auth ? "در حال بررسی..." : (state.needsSetup ? "ایجاد مدیر کل و ورود" : "ورود به میز کار") }),
      el("p", { class: "muted xs", text: "تمامی نشست‌ها با کوکی امن HttpOnly و هش رمزگذاری‌شده در پایگاه‌داده کلودفلر محافظت می‌شوند." })
    );
    return el("div", { class: "auth-shell" }, form);
  }

  function renderStudioTab() {
    const strat = activeStrategy();
    const spec = state.activeSpec || (strat ? JSON.parse(strat.spec_json) : null);
    const bt = state.backtest;

    const accCard = (key, title, badgeNode, bodyNodes) => {
      const open = state.panels[key];
      return el("div", { class: "card" },
        el("button", {
          type: "button",
          class: "acc-head",
          onClick: () => { state.panels[key] = !open; render(); },
        },
          el("div", { class: "row" },
            el("h2", { class: "card-title", text: title }),
            badgeNode || null
          ),
          el("span", { class: "muted xs", text: open ? "▾" : "▸" })
        ),
        open ? el("div", { style: "display:flex;flex-direction:column;gap:8px" }, ...bodyNodes.filter(Boolean)) : null
      );
    };

    const cats = ["همه", "فارکس", "کالا", "کریپتو", "شاخص"];
    const catMatch = (c) => {
      if (state.symCat === "همه") return true;
      if (state.symCat === "کالا") return c === "فلزات" || c === "انرژی";
      return c === state.symCat;
    };

    // 1. Right Sidebar: Collapsible Accordions (Watchlist, Presets, Strategies)
    const sObj = state.market?.sessions;
    const isCrypto = state.market?.instrument?.category === "کریپتو";
    const sessNames = sObj ? [sObj.asia && "آسیا", sObj.london && "لندن", sObj.ny && "نیویورک"].filter(Boolean) : [];
    const sessPill = isCrypto
      ? el("span", { class: "pill buy xs", text: "۲۴/۷ باز" })
      : (sObj?.fx_open && sessNames.length
          ? el("span", { class: "pill buy xs", text: sessNames.join(" / ") })
          : el("span", { class: "pill xs", text: "بسته" }));

    const sidebar = state.showRightPanel ? el("aside", { style: "display:flex;flex-direction:column;gap:10px" },
      accCard("market", "نمادها", sessPill, [
        el("div", { class: "quick-chips" },
          ...cats.map((c) => el("button", {
            type: "button",
            class: `chip-btn${state.symCat === c ? " gold" : ""}`,
            style: state.symCat === c ? "border-color:var(--gold)" : "",
            text: c,
            onClick: () => { state.symCat = c; render(); },
          }))
        ),
        el("div", { class: "list-col", style: "max-height:240px" },
          ...state.instruments.filter((i) => catMatch(i.category)).map((inst) =>
            el("button", {
              type: "button",
              class: `item-btn${state.symbol === inst.symbol ? " active" : ""}`,
              onClick: async () => {
                state.symbol = inst.symbol;
                if (state.activeSpec) state.activeSpec.symbol = inst.symbol;
                await loadMarketBars(false);
                render();
              },
            },
              el("div", { class: "row between" },
                el("strong", { text: inst.name_fa }),
                el("span", { class: "xs muted num", text: inst.symbol })
              )
            )
          )
        ),
      ]),
      accCard("presets", "مدل‌های آماده", el("span", { class: "preset-badge", text: `${state.presets.length}` }), [
        el("div", { class: "list-col", style: "max-height:240px" },
          ...state.presets.map((p) =>
            el("div", { class: "item-btn", title: p.description },
              el("div", { class: "row between" },
                el("strong", { class: "xs", text: p.name }),
                el("button", { class: "btn btn-sm btn-primary", text: "انتخاب", onClick: () => clonePreset(p.id) })
              ),
              el("span", { class: "xs gold num", text: `${p.symbol} · ${p.timeframe}` })
            )
          )
        ),
      ]),
      accCard("myStrats", "استراتژی‌های من", state.user.role !== "viewer" ? el("span", { class: "pill xs", text: `${state.strategies.length}` }) : null, [
        state.user.role !== "viewer" ? el("button", { type: "button", class: "btn btn-sm", text: "+ ساخت استراتژی خام", onClick: createCustomStrategy }) : null,
        state.strategies.length
          ? el("div", { class: "list-col", style: "max-height:220px" },
              ...state.strategies.map((s) =>
                el("button", {
                  type: "button",
                  class: `item-btn${s.id === state.activeStrategyId ? " active" : ""}`,
                  onClick: () => selectStrategy(s.id, true),
                },
                  el("div", { class: "row between" },
                    el("strong", { class: "xs", text: s.name }),
                    el("span", { class: "xs num muted", text: `${s.symbol} · ${s.timeframe}` })
                  ),
                  s.last_bt_summary_json ? (() => {
                    try {
                      const sm = JSON.parse(s.last_bt_summary_json);
                      return el("span", { class: `xs num ${sm.total_return_pct >= 0 ? "good" : "bad"}`, text: `${sm.total_return_pct >= 0 ? "+" : ""}${sm.total_return_pct}% | PF ${sm.profit_factor} | ${sm.trades}` });
                    } catch { return null; }
                  })() : null
                )
              )
            )
          : el("span", { class: "xs muted", text: "از بخش «مدل‌های آماده» یکی را انتخاب کنید." }),
      ])
    ) : null;

    // 2. Center Stage: Live Chart + Custom Backtest Controls + Results + Trade X-Ray
    const tfs = ["15m", "1h", "4h", "1d"];
    const indMeta = [
      ["ema9", "EMA(9)"], ["ema20", "EMA(20)"], ["ema50", "EMA(50)"], ["ema200", "EMA(200)"],
      ["bb", "باند بولینگر (20,2)"], ["vwap", "VWAP روزانه"], ["don", "کانال دانچیان (20)"],
      ["vol", "حجم معاملات (Volume)"], ["rsi", "نوسان‌گر RSI(14)"], ["macd", "مکدی MACD(12,26,9)"],
    ];
    const tools = [
      ["cross", "╋", "نشانگر، جابجایی و ویرایش (Drag / Wheel Zoom)"],
      ["trend", "╱", "خط روند (Trendline — دو کلیک)"],
      ["ray", "↗", "نیم‌خط روند ممتد به آینده (Ray)"],
      ["hline", "─", "خط افقی حمایت / مقاومت (H-Line)"],
      ["fib", "≡", "فیبوناچی اصلاحی خودکار (Fibonacci)"],
      ["box", "▭", "محدوده عرضه و تقاضا / Order Block"],
      ["long_pos", "▲+", "محاسبه‌گر پوزیشن خرید (Long R:R Box)"],
      ["short_pos", "▼−", "محاسبه‌گر پوزیشن فروش (Short R:R Box)"],
      ["ruler", "📏", "خط‌کش اندازه‌گیری فاصله و درصد (یا Shift+کلیک)"],
      ["text", "T", "درج یادداشت متنی روی کندل"],
    ];

    let noteTxt = "";
    const chartCard = el("div", { class: `card chart-card${state.chartFullscreen ? " is-fullscreen" : ""}` },
      el("div", { class: "chart-toolbar" },
        el("div", { class: "row" },
          el("strong", { class: "num", text: state.symbol }),
          el("span", { id: "chart-live-px", class: "num", text: state.market ? `${fmtPx(state.market.last_price)} (${state.market.change_pct >= 0 ? "+" : ""}${state.market.change_pct}%)` : "..." }),
          el("span", { class: "pill cyan xs", text: state.market?.source === "binance" ? "بایننس زنده" : "یاهو زنده" }),
          el("div", { class: "tf-group" },
            ...tfs.map((tf) => el("button", {
              type: "button",
              class: `tf-btn${state.timeframe === tf ? " active" : ""}`,
              text: tf,
              onClick: async () => {
                state.timeframe = tf;
                if (state.activeSpec) state.activeSpec.timeframe = tf;
                await loadMarketBars(false);
                render();
              },
            }))
          ),
          el("select", {
            class: "btn btn-sm",
            title: "نوع نمایش چارت",
            onChange: (e) => {
              state.chartType = e.target.value;
              if (chartInst) chartInst.setChartType(state.chartType);
              render();
            },
          },
            ...[
              ["candles", "کندل کلاسیک"],
              ["hollow", "کندل توخالی"],
              ["heikin", "هیکن‌آشی (Heikin Ashi)"],
              ["line", "نمودار خطی"],
              ["area", "نمودار مساحت"],
            ].map(([val, lbl]) => el("option", { value: val, text: lbl, selected: state.chartType === val }))
          )
        ),
        el("div", { class: "row" },
          el("div", { class: "chart-popover" },
            el("button", {
              type: "button",
              class: `btn btn-sm${state.indMenuOpen ? " btn-buy" : ""}`,
              text: "اندیکاتورها (fx) ▾",
              onClick: () => { state.indMenuOpen = !state.indMenuOpen; render(); },
            }),
            state.indMenuOpen ? el("div", { class: "popover-panel" },
              el("div", { class: "row between xs muted", style: "margin-bottom:4px" },
                el("strong", { text: "شاخص‌ها و اسیلاتورها" }),
                el("button", { type: "button", class: "btn btn-sm", text: "✕", onClick: () => { state.indMenuOpen = false; render(); } })
              ),
              ...indMeta.map(([k, lbl]) => el("label", { class: "row xs", style: "cursor:pointer" },
                el("input", {
                  type: "checkbox",
                  checked: state.overlays[k],
                  onChange: (e) => {
                    state.overlays[k] = e.target.checked;
                    if (chartInst) chartInst.setOverlays(state.overlays);
                    render();
                  },
                }),
                el("span", { text: lbl })
              ))
            ) : null
          ),
          el("button", { type: "button", class: `btn btn-sm${state.showRightPanel ? " btn-buy" : ""}`, title: "باز/بستن پنل نمادها و مدل‌ها", text: "◨ بازار", onClick: () => { state.showRightPanel = !state.showRightPanel; render(); if (chartInst) chartInst.scheduleDraw(); } }),
          el("button", { type: "button", class: `btn btn-sm${state.showLeftPanel ? " btn-buy" : ""}`, title: "باز/بستن پنل دستیار هوش مصنوعی", text: "◧ AI", onClick: () => { state.showLeftPanel = !state.showLeftPanel; render(); if (chartInst) chartInst.scheduleDraw(); } }),
          el("button", { type: "button", class: "btn btn-sm", title: "دانلود تصویر چارت", text: "📷", onClick: () => chartInst && chartInst.exportPng() }),
          el("button", { type: "button", class: `btn btn-sm${state.chartFullscreen ? " btn-buy" : ""}`, title: "تمام‌صفحه (Esc برای خروج)", text: state.chartFullscreen ? "✕ تمام‌صفحه" : "⛶", onClick: () => { state.chartFullscreen = !state.chartFullscreen; render(); if (chartInst) chartInst.scheduleDraw(); } }),
          el("button", { type: "button", class: "btn btn-sm", title: "بروزرسانی چارت", text: "↻", onClick: () => loadMarketBars(true) })
        )
      ),
      el("div", { class: "chart-stage" },
        el("div", { class: "draw-rail" },
          ...tools.map(([id, icon, tip]) => el("button", {
            type: "button",
            class: `tool-btn${state.activeTool === id ? " active" : ""}`,
            title: tip,
            text: icon,
            onClick: () => {
              state.activeTool = id;
              if (chartInst) chartInst.setTool(id);
              render();
            },
          })),
          el("div", { class: "tool-sep" }),
          el("button", {
            type: "button",
            class: `tool-btn${state.magnet ? " active" : ""}`,
            title: "مگنت OHLC (چسبیدن خودکار به سقف/کف کندل)",
            text: "🧲",
            onClick: () => {
              state.magnet = !state.magnet;
              if (chartInst) chartInst.setMagnet(state.magnet);
              render();
            },
          }),
          el("button", {
            type: "button",
            class: "tool-btn",
            title: "بازگشت آخرین ترسیم (Undo)",
            text: "↩",
            onClick: () => { if (chartInst) chartInst.undoDrawing(); },
          }),
          el("button", {
            type: "button",
            class: "tool-btn",
            title: "پاک کردن همه ترسیم‌های این نماد",
            text: "🗑",
            onClick: () => { if (chartInst) chartInst.clearDrawings(); },
          })
        ),
        el("div", { class: "chart-wrap" },
          el("canvas", { id: "main-chart-canvas", class: "chart-canvas" }),
          el("div", { id: "chart-hud", class: "chart-hud num", text: "در حال بارگذاری..." }),
          el("div", { class: "chart-floating-ctrls" },
            el("button", { type: "button", class: "btn btn-sm", title: "بزرگ‌نمایی (+)", text: "+", onClick: () => chartInst && chartInst.zoomBy(0.75) }),
            el("button", { type: "button", class: "btn btn-sm", title: "کوچک‌نمایی (−)", text: "−", onClick: () => chartInst && chartInst.zoomBy(1.33) }),
            el("button", { type: "button", class: "btn btn-sm", title: "پرش به آخرین کندل و بازنشانی مقیاس", text: "⏭ آخر", onClick: () => chartInst && chartInst.resetZoom(true) }),
            el("button", { type: "button", class: `btn btn-sm${state.autoScale ? " btn-buy" : ""}`, title: "مقیاس عمودی خودکار (Auto-Scale) — برای تغییر مقیاس عمودی، محور قیمت سمت راست را بکشید", text: "Auto", onClick: () => chartInst && chartInst.resetYScale() })
          ),
          state.notePrompt ? el("form", {
            class: "note-modal",
            onSubmit: (e) => {
              e.preventDefault();
              if (chartInst && noteTxt.trim()) chartInst.addNoteAt(state.notePrompt.t, state.notePrompt.p, noteTxt);
              state.notePrompt = null;
              state.activeTool = "cross";
              if (chartInst) chartInst.setTool("cross");
              render();
            },
          },
            el("input", { class: "inp", style: "width:185px;padding:4px 8px", placeholder: "متن یادداشت روی چارت...", autofocus: true, onInput: (e) => { noteTxt = e.target.value; } }),
            el("button", { type: "submit", class: "btn btn-sm btn-primary", text: "ثبت" }),
            el("button", { type: "button", class: "btn btn-sm", text: "لغو", onClick: () => { state.notePrompt = null; render(); } })
          ) : null
        )
      )
    );

    // Compact Action Strip + Collapsible Custom Backtest Parameters
    const r = spec?.risk || { initial_capital: 10000, risk_per_trade_pct: 0.5, stop_mult: 1.8, take_profit_rr: 2.5, spread_bps: 0.9, trailing_atr: 0 };
    const btControlsCard = spec ? el("div", { class: "card" },
      el("div", { class: "row between" },
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn btn-primary", disabled: state.busy.backtest, text: state.busy.backtest ? "در حال تست..." : "اجرای بک‌تست سفارشی", onClick: () => runCustomBacktest() }),
          state.user.role !== "viewer" ? el("button", { type: "button", class: "btn btn-buy", disabled: state.busy.live, text: state.busy.live ? "در حال ثبت..." : "شروع لایو تست (۷۲س)", onClick: () => startLiveRunFromActive(72) }) : null,
          state.user.role !== "viewer" ? el("button", { type: "button", class: "btn btn-sm", text: "ذخیره مدل", onClick: saveActiveSpec }) : null
        ),
        el("div", { class: "row" },
          ...[30, 90, 180, 365].map((d) => el("button", {
            type: "button", class: "btn btn-sm", text: `${d} روز`,
            onClick: () => { setDatePreset(d); render(); },
          })),
          el("button", {
            type: "button",
            class: `btn btn-sm${state.panels.btConfig ? " btn-buy" : ""}`,
            text: state.panels.btConfig ? "بستن تنظیمات ▴" : "تنظیمات زمان و ریسک ▾",
            onClick: () => { state.panels.btConfig = !state.panels.btConfig; render(); },
          })
        )
      ),
      state.panels.btConfig ? el("div", { style: "display:flex;flex-direction:column;gap:8px;padding-top:6px;border-top:1px solid var(--line)" },
        el("div", { class: "grid-4" },
          el("div", { class: "field" },
            el("label", { text: "شروع (UTC)" }),
            el("input", { type: "datetime-local", class: "inp ltr", value: dateStartVal, onChange: (e) => { dateStartVal = e.target.value; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "پایان (UTC)" }),
            el("input", { type: "datetime-local", class: "inp ltr", value: dateEndVal, onChange: (e) => { dateEndVal = e.target.value; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "سرمایه ($)" }),
            el("input", { type: "number", class: "inp ltr", value: r.initial_capital, min: 100, step: 100, onInput: (e) => { spec.risk.initial_capital = Number(e.target.value) || 10000; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "ریسک (%)" }),
            el("input", { type: "number", class: "inp ltr", value: r.risk_per_trade_pct, min: 0.1, max: 5, step: 0.1, onInput: (e) => { spec.risk.risk_per_trade_pct = Number(e.target.value) || 0.5; } })
          )
        ),
        el("div", { class: "grid-4" },
          el("div", { class: "field" },
            el("label", { text: "حد ضرر (ATR)" }),
            el("input", { type: "number", class: "inp ltr", value: r.stop_mult, min: 0.4, max: 8, step: 0.1, onInput: (e) => { spec.risk.stop_mult = Number(e.target.value) || 1.8; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "تارگت (R:R)" }),
            el("input", { type: "number", class: "inp ltr", value: r.take_profit_rr, min: 0.8, max: 12, step: 0.1, onInput: (e) => { spec.risk.take_profit_rr = Number(e.target.value) || 2.5; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "اسپرد (bps)" }),
            el("input", { type: "number", class: "inp ltr", value: r.spread_bps, min: 0, max: 50, step: 0.1, onInput: (e) => { spec.risk.spread_bps = Number(e.target.value) || 0.9; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "تریلینگ (ATR)" }),
            el("input", { type: "number", class: "inp ltr", value: r.trailing_atr || 0, min: 0, max: 6, step: 0.2, onInput: (e) => { spec.risk.trailing_atr = Number(e.target.value) || 0; } })
          )
        )
      ) : null
    ) : null;

    // Collapsible Tabbed Backtest Results Card
    let btReportCard = null;
    if (bt && bt.stats) {
      const s = bt.stats;
      const mc = bt.monte_carlo;
      const trades = bt.trades || [];
      const sel = state.selectedTrade || trades[trades.length - 1] || null;

      const exportCsv = () => {
        const hdr = ["id", "side", "entry_time", "entry", "exit_time", "exit", "stop0", "tp1", "tp2", "r_multiple", "pnl_usd", "reason_exit", "entry_reasons_fa", "exit_reason_fa"];
        const escCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const rows = [hdr.join(","), ...trades.map((tr) => [
          tr.id, tr.side, tr.entry_time, tr.entry, tr.exit_time, tr.exit, tr.stop0, tr.tp1, tr.tp2,
          tr.r_multiple, tr.pnl_usd, tr.reason_exit, (tr.entry_reasons_fa || []).join(" | "), tr.exit_reason_fa,
        ].map(escCsv).join(","))];
        const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `backtest_${state.symbol}_${state.timeframe}.csv`;
        a.click();
      };

      btReportCard = accCard("btReport", `نتایج بک‌تست (${s.trades} معامله)`, el("span", { class: `pill ${s.total_return_pct >= 0 ? "buy" : "sell"} num`, text: `${s.total_return_pct >= 0 ? "+" : ""}${s.total_return_pct}% | PF ${s.profit_factor}` }), [
        el("div", { class: "row between" },
          el("div", { class: "subtabs", style: "max-width:340px" },
            ...[
              ["summary", "خلاصه و نمودار"],
              ["trades", `معاملات (${trades.length})`],
              ["xray", "دلایل معامله"],
            ].map(([tid, tlbl]) => el("button", {
              type: "button",
              class: `subtab${state.btTab === tid ? " active" : ""}`,
              text: tlbl,
              onClick: () => { state.btTab = tid; render(); },
            }))
          ),
          el("div", { class: "row" },
            el("span", { class: "xs num muted", text: `${fmtDateFa(bt.start_ts)} → ${fmtDateFa(bt.end_ts)}` }),
            trades.length ? el("button", { type: "button", class: "btn btn-sm", text: "📥 خروجی CSV", onClick: exportCsv }) : null
          )
        ),
        state.btTab === "summary" ? el("div", { style: "display:flex;flex-direction:column;gap:8px" },
          el("div", { class: "kpi-strip" },
            el("div", { class: "kpi-box" }, el("span", { text: "بازده کل" }), el("b", { class: `num ${s.total_return_pct >= 0 ? "good" : "bad"}`, text: `${s.total_return_pct >= 0 ? "+" : ""}${s.total_return_pct}%` })),
            el("div", { class: "kpi-box" }, el("span", { text: "نرخ برد" }), el("b", { class: "num", text: `${s.win_rate}%` })),
            el("div", { class: "kpi-box" }, el("span", { text: "فاکتور سود" }), el("b", { class: `num ${s.profit_factor >= 1.2 ? "good" : ""}`, text: s.profit_factor })),
            el("div", { class: "kpi-box" }, el("span", { text: "بیشینه افت" }), el("b", { class: "num bad", text: `${s.max_dd_pct}%` })),
            el("div", { class: "kpi-box" }, el("span", { text: "میانگین R" }), el("b", { class: `num ${s.avg_r >= 0 ? "good" : "bad"}`, text: `${s.avg_r >= 0 ? "+" : ""}${s.avg_r}R` })),
            el("div", { class: "kpi-box" }, el("span", { text: "شارپ" }), el("b", { class: "num", text: s.sharpe })),
            mc ? el("div", { class: "kpi-box" }, el("span", { text: "ریسک مونت‌کارلو" }), el("b", { class: `num ${mc.p_loss_pct < 25 ? "good" : "warn"}`, text: `${mc.p_loss_pct}%` })) : null
          ),
          buildEquitySvg(bt.equity || [])
        ) : null,
        state.btTab === "trades" && trades.length ? el("div", { class: "scroll-x", style: "max-height:280px" },
          el("table", { class: "tbl" },
            el("thead", null, el("tr", null,
              el("th", { text: "جهت" }), el("th", { text: "ورود" }), el("th", { text: "قیمت" }),
              el("th", { text: "خروج" }), el("th", { text: "قیمت" }), el("th", { text: "نتیجه" }),
              el("th", { text: "سود/زیان" }), el("th", { text: "دلیل" })
            )),
            el("tbody", null,
              ...trades.slice().reverse().slice(0, 80).map((tr) =>
                el("tr", {
                  class: `clickable${state.selectedTrade?.id === tr.id ? " selected" : ""}`,
                  onClick: () => {
                    state.selectedTrade = tr;
                    state.btTab = "xray";
                    render();
                    if (chartInst) chartInst.focusTrade(tr);
                  },
                },
                  el("td", null, el("span", { class: `pill ${tr.side === "LONG" ? "buy" : "sell"}`, text: tr.side === "LONG" ? "خرید" : "فروش" })),
                  el("td", { class: "num xs", text: fmtDateFa(tr.entry_time) }),
                  el("td", { class: "num", text: fmtPx(tr.entry) }),
                  el("td", { class: "num xs", text: fmtDateFa(tr.exit_time) }),
                  el("td", { class: "num", text: fmtPx(tr.exit) }),
                  el("td", { class: `num ${tr.r_multiple >= 0 ? "good" : "bad"}`, text: `${tr.r_multiple >= 0 ? "+" : ""}${tr.r_multiple}R` }),
                  el("td", { class: `num ${tr.pnl_usd >= 0 ? "good" : "bad"}`, text: fmtMoney(tr.pnl_usd) }),
                  el("td", { class: "xs muted", text: String(tr.exit_reason_fa || tr.reason_exit).slice(0, 34) })
                )
              )
            )
          )
        ) : null,
        state.btTab === "xray" && sel ? el("div", { class: "xray-box" },
          el("div", { class: "row between" },
            el("strong", { text: `معامله ${sel.id}` }),
            el("span", { class: `pill ${sel.pnl_usd >= 0 ? "buy" : "sell"} num`, text: `${sel.side} | ${sel.pnl_usd >= 0 ? "+" : ""}${fmtMoney(sel.pnl_usd)} (${sel.r_multiple >= 0 ? "+" : ""}${sel.r_multiple}R)` })
          ),
          el("div", { class: "grid-4 xs" },
            el("div", null, el("span", { class: "muted", text: "ورود: " }), el("b", { class: "num", text: `${fmtPx(sel.entry)} (${fmtDateFa(sel.entry_time)})` })),
            el("div", null, el("span", { class: "muted", text: "خروج: " }), el("b", { class: "num", text: `${fmtPx(sel.exit)} (${fmtDateFa(sel.exit_time)})` })),
            el("div", null, el("span", { class: "muted", text: "SL / TP: " }), el("b", { class: "num", text: `${fmtPx(sel.stop0)} / ${fmtPx(sel.tp2)}` })),
            el("div", null, el("span", { class: "muted", text: "MFE / MAE: " }), el("b", { class: "num", text: `+${sel.mfe_r}R / ${sel.mae_r}R` }))
          ),
          el("div", { class: "row" },
            ...(sel.entry_reasons_fa || []).map((rs) => el("span", { class: "reason-tag", text: rs }))
          ),
          el("div", { class: "reason-tag", text: sel.exit_reason_fa || sel.reason_exit })
        ) : null,
      ]);
    }

    const rulesCard = spec ? accCard("rules", "قوانین مدل فعلی", el("span", { class: "pill xs", text: `${spec.direction === "long" ? "فقط خرید" : spec.direction === "short" ? "فقط فروش" : "دوطرفه"} · ${spec.entry?.logic || "AND"}` }), [
      el("div", { class: "grid-2 xs" },
        el("div", null,
          el("strong", { class: "good", text: "خرید (Long)" }),
          el("ul", { style: "margin:4px 0;padding-inline-start:16px" }, ...(spec.entry?.long || []).map((rl) => el("li", { class: "num", text: `${rl.left} ${rl.op} ${rl.right}` })))
        ),
        el("div", null,
          el("strong", { class: "bad", text: "فروش (Short)" }),
          el("ul", { style: "margin:4px 0;padding-inline-start:16px" }, ...(spec.entry?.short || []).map((rl) => el("li", { class: "num", text: `${rl.left} ${rl.op} ${rl.right}` })))
        )
      ),
    ]) : null;

    const centerCol = el("div", { style: "display:flex;flex-direction:column;gap:10px" },
      chartCard, btControlsCard, btReportCard, rulesCard
    );

    // 3. Left Column: AI Strategy Co-Builder + Command Recipes + Saved Prompts
    let chatInputVal = "";
    let newPrmTitle = "";
    let newPrmText = "";
    const commandCatalog = [
      ["ساخت مدل", "پولبک EMA200 و RSI", "استراتژی پولبک EMA200 و RSI بساز و /backtest 90d بگیر"],
      ["ساخت مدل", "شکست دانچیان طلا", "مدل شکست دانچیان روی طلا ۱ ساعته بساز و /backtest 90d بگیر"],
      ["ساخت مدل", "تقاطع مکدی + EMA", "استراتژی تقاطع مکدی و EMA9/20 روی بیتکوین بساز"],
      ["اسکالپ / نوسان", "/scalp", "/scalp"],
      ["اسکالپ / نوسان", "/swing", "/swing"],
      ["آزمون و بهینه‌سازی", "/backtest 90d", "/backtest 90d"],
      ["آزمون و بهینه‌سازی", "/optimize", "/optimize"],
      ["آزمون و بهینه‌سازی", "/explain", "/explain"],
      ["آزمون و بهینه‌سازی", "/live (شروع لایو)", "/live"],
    ];

    const aiCol = state.showLeftPanel ? el("aside", { class: "ws-ai-col", style: "display:flex;flex-direction:column;gap:10px" },
      el("div", { class: "card" },
        el("div", { class: "card-h" },
          el("h2", { class: "card-title", text: "دستیار هوشمند AI" }),
          el("div", { class: "row" },
            el("span", { class: `pill xs ${state.sysStatus?.ai_mode === "external_llm" ? "buy" : "gold"}`, text: state.sysStatus?.ai_mode === "external_llm" ? state.sysStatus.ai_provider : "موتور داخلی" }),
            state.chatMessages.length ? el("button", { type: "button", class: "btn btn-sm", title: "پاک کردن تاریخچه چت", text: "🗑", onClick: clearChatHistory }) : null
          )
        ),
        el("div", { class: "subtabs" },
          ...[
            ["chat", "گفتگو"],
            ["commands", "دستورات /"],
            ["saved", `ذخیره‌شده (${state.savedPrompts.length})`],
          ].map(([tid, tlbl]) => el("button", {
            type: "button",
            class: `subtab${state.aiSubTab === tid ? " active" : ""}`,
            text: tlbl,
            onClick: () => { state.aiSubTab = tid; render(); },
          }))
        ),
        state.aiSubTab === "chat" ? el("div", { style: "display:flex;flex-direction:column;gap:8px" },
          el("div", { id: "chat-scroll", class: "chat-box" },
            ...(state.chatMessages.length
              ? state.chatMessages.map((m) =>
                  el("div", { class: `msg ${m.role === "user" ? "user" : "assistant"}` },
                    el("div", { text: m.content }),
                    m.proposed_spec_json ? el("div", { class: "row", style: "margin-top:6px" },
                      el("span", { class: "pill gold xs", text: "مدل بروزرسانی شد" })
                    ) : null
                  )
                )
              : [el("div", { class: "muted xs", text: "درخواست خود را بنویسید یا از تب «دستورات /» یکی را انتخاب کنید." })])
          ),
          el("form", {
            class: "row",
            onSubmit: (e) => {
              e.preventDefault();
              const txt = chatInputVal;
              chatInputVal = "";
              sendChat(txt);
            },
          },
            el("input", {
              id: "ai-chat-input",
              class: "inp",
              style: "flex:1",
              placeholder: "دستور یا /backtest ، /optimize ، /live ...",
              disabled: state.busy.chat || !state.activeStrategyId || state.user.role === "viewer",
              onInput: (e) => { chatInputVal = e.target.value; },
            }),
            el("button", {
              type: "button",
              class: "btn btn-sm",
              title: "ذخیره این دستور در لیست محبوب‌ها",
              disabled: !state.activeStrategyId || state.user.role === "viewer",
              text: "★",
              onClick: () => {
                const inp = document.getElementById("ai-chat-input");
                const txt = (inp?.value || chatInputVal || "").trim();
                if (!txt) { toast("ابتدا متنی در کادر بنویسید", true); return; }
                savePromptItem(txt.slice(0, 32), txt, "custom");
              },
            }),
            el("button", {
              type: "submit",
              class: "btn btn-primary btn-sm",
              disabled: state.busy.chat || !state.activeStrategyId || state.user.role === "viewer",
              text: state.busy.chat ? "..." : "ارسال",
            })
          )
        ) : null,
        state.aiSubTab === "commands" ? el("div", { class: "list-col", style: "max-height:420px" },
          ...commandCatalog.map(([cat, title, cmdText]) => el("div", { class: "cmd-item" },
            el("div", { style: "min-width:0" },
              el("div", { class: "xs gold", text: cat }),
              el("strong", { class: "xs", text: title })
            ),
            el("div", { class: "row" },
              el("button", {
                type: "button", class: "btn btn-sm", title: "ذخیره", text: "★",
                onClick: () => savePromptItem(title, cmdText, "strategy"),
              }),
              el("button", {
                type: "button", class: "btn btn-sm btn-primary", text: "▶ اجرا",
                onClick: () => { state.aiSubTab = "chat"; sendChat(cmdText); },
              })
            )
          ))
        ) : null,
        state.aiSubTab === "saved" ? el("div", { style: "display:flex;flex-direction:column;gap:8px" },
          el("form", {
            class: "field",
            onSubmit: (e) => {
              e.preventDefault();
              savePromptItem(newPrmTitle, newPrmText, "custom");
              newPrmTitle = ""; newPrmText = "";
            },
          },
            el("input", { class: "inp", placeholder: "عنوان کوتاه دستور...", onInput: (e) => { newPrmTitle = e.target.value; } }),
            el("div", { class: "row" },
              el("input", { class: "inp", style: "flex:1", placeholder: "متن کامل دستور برای AI...", required: true, onInput: (e) => { newPrmText = e.target.value; } }),
              el("button", { type: "submit", class: "btn btn-sm btn-primary", text: "+ ذخیره" })
            )
          ),
          state.savedPrompts.length
            ? el("div", { class: "list-col", style: "max-height:310px" },
                ...state.savedPrompts.map((sp) => el("div", { class: "cmd-item" },
                  el("div", { style: "min-width:0;overflow:hidden" },
                    el("strong", { class: "xs", text: sp.title }),
                    el("div", { class: "xs muted", style: "text-overflow:ellipsis;overflow:hidden;white-space:nowrap", text: sp.prompt })
                  ),
                  el("div", { class: "row" },
                    el("button", { type: "button", class: "btn btn-sm btn-buy", text: "▶", onClick: () => { state.aiSubTab = "chat"; sendChat(sp.prompt); } }),
                    el("button", { type: "button", class: "btn btn-sm btn-sell", text: "✕", onClick: () => deletePromptItem(sp.id) })
                  )
                ))
              )
            : el("span", { class: "xs muted", text: "هنوز دستوری ذخیره نکرده‌اید." })
        ) : null
      )
    ) : null;

    const wsCls = [
      "ws-grid",
      !state.showRightPanel && !state.showLeftPanel ? "ws-wide"
        : !state.showRightPanel ? "ws-no-right"
        : !state.showLeftPanel ? "ws-no-left"
        : "",
    ].filter(Boolean).join(" ");

    return el("div", { class: wsCls }, sidebar, centerCol, aiCol);
  }

  function renderLiveTab() {
    let runStratId = state.activeStrategyId || (state.strategies[0]?.id || "");
    let runName = "آزمایش لایو اختصاصی";
    let runSym = state.symbol;
    let runTf = state.timeframe;
    let runCap = 10000;
    let runRisk = 0.5;
    let runDur = 168;

    const selRun = state.liveRuns.find((x) => x.id === state.activeLiveId) || state.liveRuns[0] || null;

    const launcher = state.user.role !== "viewer" ? el("div", { class: "card" },
      el("h2", { class: "card-title", text: "راه‌اندازی لایو تست جدید (Live Paper Execution)" }),
      el("div", { class: "grid-4" },
        el("div", { class: "field" },
          el("label", { text: "استراتژی مبنا" }),
          el("select", { class: "inp", onChange: (e) => { runStratId = e.target.value; } },
            ...state.strategies.map((s) => el("option", { value: s.id, text: `${s.name} (${s.symbol})`, selected: s.id === runStratId }))
          )
        ),
        el("div", { class: "field" },
          el("label", { text: "عنوان آزمایش" }),
          el("input", { class: "inp", value: runName, onInput: (e) => { runName = e.target.value; } })
        ),
        el("div", { class: "field" },
          el("label", { text: "نماد" }),
          el("select", { class: "inp ltr", onChange: (e) => { runSym = e.target.value; } },
            ...state.instruments.map((i) => el("option", { value: i.symbol, text: `${i.symbol} - ${i.name_fa}`, selected: i.symbol === runSym }))
          )
        ),
        el("div", { class: "field" },
          el("label", { text: "تایم‌فریم" }),
          el("select", { class: "inp ltr", onChange: (e) => { runTf = e.target.value; } },
            ...["15m", "1h", "4h", "1d"].map((tf) => el("option", { value: tf, text: tf, selected: tf === runTf }))
          )
        ),
        el("div", { class: "field" },
          el("label", { text: "سرمایه ($)" }),
          el("input", { type: "number", class: "inp ltr", value: runCap, onInput: (e) => { runCap = Number(e.target.value) || 10000; } })
        ),
        el("div", { class: "field" },
          el("label", { text: "ریسک (%)" }),
          el("input", { type: "number", class: "inp ltr", value: runRisk, step: 0.1, onInput: (e) => { runRisk = Number(e.target.value) || 0.5; } })
        ),
        el("div", { class: "field" },
          el("label", { text: "مدت زمان لایو تست" }),
          el("select", { class: "inp", onChange: (e) => { runDur = Number(e.target.value); } },
            el("option", { value: 24, text: "۲۴ ساعت (۱ روز)" }),
            el("option", { value: 72, text: "۷۲ ساعت (۳ روز)" }),
            el("option", { value: 168, text: "۷ روز (۱ هفته)", selected: true }),
            el("option", { value: 720, text: "۳۰ روز (۱ ماه)" }),
            el("option", { value: 0, text: "نامحدود تا توقف دستی" })
          )
        ),
        el("div", { class: "field", style: "justify-content:flex-end" },
          el("button", {
            type: "button",
            class: "btn btn-buy",
            disabled: !runStratId || state.busy.live,
            text: "شروع لایو تست روی کلودفلر",
            onClick: async () => {
              state.activeStrategyId = runStratId;
              state.symbol = runSym;
              state.timeframe = runTf;
              await startLiveRunFromActive(runDur, runCap, runRisk);
            },
          })
        )
      )
    ) : null;

    const runsTable = el("div", { class: "card" },
      el("div", { class: "card-h" },
        el("h2", { class: "card-title", text: `آزمایش‌های لایو من (${state.liveRuns.length})` }),
        el("button", { class: "btn btn-sm", text: "بروزرسانی لیست", onClick: async () => { const r = await api("/api/live"); state.liveRuns = r.runs || []; render(); } })
      ),
      state.liveRuns.length ? el("div", { class: "scroll-x" },
        el("table", { class: "tbl" },
          el("thead", null, el("tr", null,
            el("th", { text: "نام" }), el("th", { text: "نماد" }), el("th", { text: "وضعیت" }),
            el("th", { text: "سرمایه فعلی" }), el("th", { text: "بازده" }), el("th", { text: "عملیات" })
          )),
          el("tbody", null,
            ...state.liveRuns.map((lr) => {
              const ret = ((lr.equity / lr.initial_capital) - 1) * 100;
              return el("tr", { class: `clickable${selRun?.id === lr.id ? " selected" : ""}`, onClick: () => { state.activeLiveId = lr.id; render(); } },
                el("td", { text: lr.name }),
                el("td", { class: "num", text: `${lr.symbol} · ${lr.timeframe}` }),
                el("td", null, el("span", { class: `pill ${lr.status === "running" ? "buy" : lr.status === "paused" ? "warn" : "sell"}`, text: lr.status === "running" ? "در حال اجرا" : lr.status === "paused" ? "مکث" : "متوقف" })),
                el("td", { class: "num", text: fmtMoney(lr.equity) }),
                el("td", { class: `num ${ret >= 0 ? "good" : "bad"}`, text: `${ret >= 0 ? "+" : ""}${ret.toFixed(2)}%` }),
                el("td", null, el("div", { class: "row" },
                  el("button", { class: "btn btn-sm", text: "گام زنده", onClick: async (e) => { e.stopPropagation(); try { await api(`/api/live/${lr.id}/step`, { method: "POST" }); const r = await api("/api/live"); state.liveRuns = r.runs || []; toast("کندل‌های جدید بررسی شد."); render(); } catch (err) { toast(err.message, true); } } }),
                  lr.status === "running"
                    ? el("button", { class: "btn btn-sm", text: "توقف", onClick: async (e) => { e.stopPropagation(); await api(`/api/live/${lr.id}`, { method: "PATCH", body: { status: "stopped" } }); const r = await api("/api/live"); state.liveRuns = r.runs || []; render(); } })
                    : el("button", { class: "btn btn-sm btn-buy", text: "ادامه", onClick: async (e) => { e.stopPropagation(); await api(`/api/live/${lr.id}`, { method: "PATCH", body: { status: "running" } }); const r = await api("/api/live"); state.liveRuns = r.runs || []; render(); } }),
                  lr.status !== "running"
                    ? el("button", { class: "btn btn-sm btn-sell", text: "✕", title: "حذف", onClick: async (e) => { e.stopPropagation(); await api(`/api/live/${lr.id}`, { method: "DELETE" }); const r = await api("/api/live"); state.liveRuns = r.runs || []; render(); } })
                    : null
                ))
              );
            })
          )
        )
      ) : el("p", { class: "muted small", text: "هیچ لایو تستی در جریان نیست." })
    );

    let detailCard = null;
    if (selRun) {
      const pos = selRun.position_json ? JSON.parse(selRun.position_json) : null;
      const trades = JSON.parse(selRun.trades_json || "[]");
      const alerts = JSON.parse(selRun.alerts_json || "[]");
      const eqHist = JSON.parse(selRun.equity_history_json || "[]");
      detailCard = el("div", { class: "card" },
        el("div", { class: "card-h" },
          el("h2", { class: "card-title", text: `جزئیات و دلایل زنده — ${selRun.name}` }),
          el("span", { class: "xs num muted", text: `آخرین بررسی: ${fmtDateFa(selRun.last_checked_at)}` })
        ),
        pos ? el("div", { class: "xray-box" },
          el("div", { class: "row between" },
            el("strong", { class: pos.side === "LONG" ? "good" : "bad", text: `پوزیشن باز فعلی: ${pos.side === "LONG" ? "خرید" : "فروش"} @ ${fmtPx(pos.entry)}` }),
            el("span", { class: "num xs", text: `SL: ${fmtPx(pos.stop)} | TP1: ${fmtPx(pos.tp1)} | TP2: ${fmtPx(pos.tp2)}` })
          ),
          el("div", { class: "row" }, ...(pos.entry_reasons_fa || []).map((rs) => el("span", { class: "reason-tag", text: rs })))
        ) : el("div", { class: "muted small", text: "در حال حاضر پوزیشن بازی وجود ندارد؛ ربات هر ۵ دقیقه با بسته شدن کندل جدید بازار را رصد می‌کند." }),
        buildEquitySvg(eqHist),
        alerts.length ? el("div", null,
          el("h3", { class: "small gold", text: "رخدادها و هشدارهای زنده" }),
          el("div", { class: "list-col", style: "max-height:170px" },
            ...alerts.slice(0, 20).map((al) => el("div", { class: "reason-tag row between" },
              el("span", { text: al.text }),
              el("span", { class: "num xs muted", text: fmtDateFa(al.ts) })
            ))
          )
        ) : null,
        trades.length ? el("div", { class: "scroll-x" },
          el("table", { class: "tbl" },
            el("thead", null, el("tr", null, el("th", { text: "جهت" }), el("th", { text: "ورود" }), el("th", { text: "خروج" }), el("th", { text: "نتیجه" }), el("th", { text: "دلیل بسته‌شدن" }))),
            el("tbody", null, ...trades.slice().reverse().map((t) => el("tr", null,
              el("td", { text: t.side === "LONG" ? "خرید" : "فروش" }),
              el("td", { class: "num", text: fmtPx(t.entry) }),
              el("td", { class: "num", text: fmtPx(t.exit) }),
              el("td", { class: `num ${t.pnl_usd >= 0 ? "good" : "bad"}`, text: `${fmtMoney(t.pnl_usd)} (${t.r_multiple}R)` }),
              el("td", { class: "xs", text: t.exit_reason_fa || t.reason_exit })
            )))
          )
        ) : null
      );
    }

    return el("div", { style: "display:flex;flex-direction:column;gap:14px" }, launcher, runsTable, detailCard);
  }

  function renderCompareTab() {
    let stratA = state.strategies[0]?.id || "";
    let stratB = state.strategies[1]?.id || state.strategies[0]?.id || "";
    let sym = state.symbol;
    let tf = state.timeframe;

    const runCompare = async () => {
      if (!stratA || !stratB) { toast("حداقل دو استراتژی انتخاب کنید.", true); return; }
      state.busy.cmp = true; render();
      try {
        const res = await api("/api/compare", {
          method: "POST",
          body: {
            strategy_ids: [stratA, stratB],
            symbol: sym,
            timeframe: tf,
            start_ts: dateStartVal ? new Date(dateStartVal + ":00Z").toISOString() : undefined,
            end_ts: dateEndVal ? new Date(dateEndVal + ":00Z").toISOString() : undefined,
          },
        });
        state.compareResult = res.results || [];
        toast("مقایسه هم‌زمان روی بازه یکسان کامل شد.");
      } catch (e) { toast(e.message, true); }
      finally { state.busy.cmp = false; render(); }
    };

    return el("div", { style: "display:flex;flex-direction:column;gap:14px" },
      el("div", { class: "card" },
        el("h2", { class: "card-title", text: "مقایسه‌گر علمی دو استراتژی روی داده‌های یکسان" }),
        el("div", { class: "grid-4" },
          el("div", { class: "field" },
            el("label", { text: "استراتژی اول" }),
            el("select", { class: "inp", onChange: (e) => { stratA = e.target.value; } },
              ...state.strategies.map((s) => el("option", { value: s.id, text: s.name, selected: s.id === stratA }))
            )
          ),
          el("div", { class: "field" },
            el("label", { text: "استراتژی دوم" }),
            el("select", { class: "inp", onChange: (e) => { stratB = e.target.value; } },
              ...state.strategies.map((s) => el("option", { value: s.id, text: s.name, selected: s.id === stratB }))
            )
          ),
          el("div", { class: "field" },
            el("label", { text: "نماد مشترک" }),
            el("select", { class: "inp ltr", onChange: (e) => { sym = e.target.value; } },
              ...state.instruments.map((i) => el("option", { value: i.symbol, text: i.symbol, selected: i.symbol === sym }))
            )
          ),
          el("div", { class: "field" },
            el("label", { text: "تایم‌فریم" }),
            el("select", { class: "inp ltr", onChange: (e) => { tf = e.target.value; } },
              ...["15m", "1h", "4h", "1d"].map((t) => el("option", { value: t, text: t, selected: t === tf }))
            )
          )
        ),
        el("div", { class: "row" },
          el("button", { class: "btn btn-primary", disabled: state.busy.cmp, text: state.busy.cmp ? "در حال محاسبه..." : "اجرای مقایسه", onClick: runCompare })
        )
      ),
      state.compareResult ? el("div", { class: "card" },
        el("h2", { class: "card-title", text: "نتایج مقایسه" }),
        el("div", { class: "scroll-x" },
          el("table", { class: "tbl" },
            el("thead", null, el("tr", null, el("th", { text: "مدل" }), el("th", { text: "تعداد معامله" }), el("th", { text: "نرخ برد" }), el("th", { text: "فاکتور سود" }), el("th", { text: "بازده کل" }), el("th", { text: "بیشینه افت" }), el("th", { text: "شارپ" }))),
            el("tbody", null,
              ...state.compareResult.map((res) => el("tr", null,
                el("td", { text: res.name }),
                el("td", { class: "num", text: res.stats.trades }),
                el("td", { class: "num", text: `${res.stats.win_rate}%` }),
                el("td", { class: "num", text: res.stats.profit_factor }),
                el("td", { class: `num ${res.stats.total_return_pct >= 0 ? "good" : "bad"}`, text: `${res.stats.total_return_pct}%` }),
                el("td", { class: "num bad", text: `${res.stats.max_dd_pct}%` }),
                el("td", { class: "num", text: res.stats.sharpe })
              ))
            )
          )
        )
      ) : null
    );
  }

  function renderAdminTab() {
    const aiCfg = state.aiSettings || { provider: "groq", base_url: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", api_key_mask: "", has_key: false, temperature: 0.25, max_tokens: 2200, enabled: true };
    let aiProv = aiCfg.provider === "offline_rule" && !aiCfg.has_key ? "groq" : aiCfg.provider;
    let aiBase = aiCfg.base_url || (aiProv === "groq" ? "https://api.groq.com/openai/v1" : "");
    let aiModel = aiCfg.model || (aiProv === "groq" ? "openai/gpt-oss-120b" : "");
    let aiKey = "", aiTemp = aiCfg.temperature, aiEnabled = aiCfg.enabled;

    const groqModels = [
      ["openai/gpt-oss-120b", "GPT-OSS 120B (پیشنهادی تحلیل عمیق)"],
      ["qwen/qwen3.8-27b", "Qwen 3.8 27B (دقیق و روان)"],
      ["openai/gpt-oss-20b", "GPT-OSS 20B (سریع)"],
    ];

    let nuUser = "", nuDisp = "", nuPass = "", nuRole = "trader", nuQuota = 80;

    return el("div", { style: "display:flex;flex-direction:column;gap:14px" },
      // 1. AI API Vault
      el("div", { class: "card" },
        el("div", { class: "card-h" },
          el("h2", { class: "card-title", text: "تنظیمات API هوش مصنوعی (AES-GCM)" }),
          el("span", { class: `pill ${aiCfg.has_key ? "buy" : "gold"}`, text: aiCfg.has_key ? `کلید ثبت‌شده: ${aiCfg.api_key_mask}` : "منتظر کلید Groq" })
        ),
        el("div", { class: "quick-chips" },
          ...groqModels.map(([mId, mLbl]) => el("button", {
            type: "button",
            class: `chip-btn${aiModel === mId ? " gold" : ""}`,
            style: aiModel === mId ? "border-color:var(--gold)" : "",
            text: `⚡ Groq: ${mLbl}`,
            onClick: () => {
              state.aiSettings = { ...aiCfg, provider: "groq", base_url: "https://api.groq.com/openai/v1", model: mId, enabled: true };
              render();
            },
          }))
        ),
        el("div", { class: "grid-3" },
          el("div", { class: "field" },
            el("label", { text: "ارائه‌دهنده (Provider)" }),
            el("select", { class: "inp ltr", onChange: (e) => { aiProv = e.target.value; } },
              el("option", { value: "groq", text: "Groq Cloud (پیشنهادی — سریع و رایگان)", selected: aiProv === "groq" }),
              el("option", { value: "openai_compat", text: "OpenAI / OpenRouter / DeepSeek / Custom", selected: aiProv === "openai_compat" }),
              el("option", { value: "gemini", text: "Google Gemini API", selected: aiProv === "gemini" }),
              el("option", { value: "anthropic", text: "Anthropic Claude API", selected: aiProv === "anthropic" }),
              el("option", { value: "offline_rule", text: "موتور کوانت داخلی (بدون کلید)", selected: aiProv === "offline_rule" })
            )
          ),
          el("div", { class: "field" },
            el("label", { text: "Base URL" }),
            el("input", { class: "inp ltr", value: aiBase, placeholder: "https://api.groq.com/openai/v1", onInput: (e) => { aiBase = e.target.value; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "Model ID" }),
            el("input", { class: "inp ltr", value: aiModel, placeholder: "llama-3.3-70b-versatile", onInput: (e) => { aiModel = e.target.value; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "کلید API (gsk_... برای Groq)" }),
            el("input", { id: "ai-api-key-inp", type: "password", class: "inp ltr", placeholder: aiCfg.has_key ? "•••••••• (کلید قبلی حفظ می‌شود)" : "gsk_...", onInput: (e) => { aiKey = e.target.value; } })
          ),
          el("div", { class: "field" },
            el("label", { text: "دما (Temperature)" }),
            el("input", { type: "number", class: "inp ltr", value: aiTemp, min: 0, max: 1.5, step: 0.05, onInput: (e) => { aiTemp = Number(e.target.value); } })
          ),
          el("div", { class: "field", style: "justify-content:flex-end" },
            el("label", { class: "row" },
              el("input", { type: "checkbox", checked: aiEnabled, onChange: (e) => { aiEnabled = e.target.checked; } }),
              el("span", { text: "فعال‌سازی مدل خارجی" })
            )
          )
        ),
        el("div", { class: "row" },
          el("button", {
            class: "btn btn-primary",
            text: "ذخیره تنظیمات AI",
            onClick: async () => {
              try {
                const payload = { provider: aiProv, base_url: aiBase, model: aiModel, temperature: aiTemp, enabled: aiEnabled };
                if (aiKey.trim()) payload.api_key = aiKey.trim();
                const res = await api("/api/admin/ai-settings", { method: "PUT", body: payload });
                state.aiSettings = res.settings;
                state.sysStatus = await api("/api/system/status").catch(() => state.sysStatus);
                toast("تنظیمات و کلید AI با موفقیت رمزگذاری و ذخیره شد.");
                render();
              } catch (e) { toast(e.message, true); }
            },
          }),
          el("button", {
            class: "btn",
            text: "تست اتصال AI",
            onClick: async () => {
              try {
                const res = await api("/api/admin/ai-settings/test", { method: "POST" });
                if (res.ok) toast(`اتصال موفق (${res.mode === "external" ? `${res.provider} / ${res.model} · ${res.latency_ms}ms` : res.message})`);
                else toast(`خطای اتصال: ${res.error}`, true);
              } catch (e) { toast(e.message, true); }
            },
          }),
          aiCfg.has_key ? el("button", {
            class: "btn btn-sell",
            text: "حذف کلید ذخیره‌شده",
            onClick: async () => {
              const res = await api("/api/admin/ai-settings", { method: "PUT", body: { clear_key: true, provider: "offline_rule" } });
              state.aiSettings = res.settings;
              state.sysStatus = await api("/api/system/status").catch(() => state.sysStatus);
              toast("کلید API پاک شد.");
              render();
            },
          }) : null
        )
      ),

      // 2. Users Management
      el("div", { class: "card" },
        el("h2", { class: "card-title", text: "مدیریت کاربران، سطوح دسترسی و رمز عبور" }),
        el("form", {
          class: "grid-4",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              await api("/api/admin/users", {
                method: "POST",
                body: { username: nuUser, display_name: nuDisp, password: nuPass, role: nuRole, ai_quota_day: Number(nuQuota) || 80 },
              });
              await loadAdminData();
              toast(`کاربر «${nuUser}» با موفقیت ساخته شد.`);
              render();
            } catch (err) { toast(err.message, true); }
          },
        },
          el("div", { class: "field" }, el("label", { text: "نام کاربری (انگلیسی)" }), el("input", { class: "inp ltr", required: true, placeholder: "trader1", onInput: (e) => { nuUser = e.target.value; } })),
          el("div", { class: "field" }, el("label", { text: "نام و نام خانوادگی" }), el("input", { class: "inp", required: true, placeholder: "مثلا: سارا کریمی", onInput: (e) => { nuDisp = e.target.value; } })),
          el("div", { class: "field" }, el("label", { text: "رمز عبور (حداقل ۶ کاراکتر)" }), el("input", { type: "password", class: "inp ltr", required: true, minlength: "6", onInput: (e) => { nuPass = e.target.value; } })),
          el("div", { class: "field" },
            el("label", { text: "نقش و سهمیه روزانه AI" }),
            el("div", { class: "row" },
              el("select", { class: "inp", style: "flex:1", onChange: (e) => { nuRole = e.target.value; } },
                el("option", { value: "trader", text: "معامله‌گر (Trader)" }),
                el("option", { value: "viewer", text: "بیننده (Viewer)" }),
                el("option", { value: "admin", text: "مدیر (Admin)" })
              ),
              el("input", { type: "number", class: "inp ltr", style: "width:74px", value: 80, onInput: (e) => { nuQuota = e.target.value; } })
            )
          ),
          el("div", { style: "grid-column:1/-1" }, el("button", { type: "submit", class: "btn btn-primary", text: "+ ایجاد کاربر و اعطای دسترسی" }))
        ),
        el("div", { class: "scroll-x" },
          el("table", { class: "tbl" },
            el("thead", null, el("tr", null, el("th", { text: "کاربر" }), el("th", { text: "نام" }), el("th", { text: "نقش" }), el("th", { text: "مصرف AI امروز" }), el("th", { text: "وضعیت" }), el("th", { text: "تغییر رمز / فعال‌سازی" }))),
            el("tbody", null,
              ...state.adminUsers.map((u) => {
                let npVal = "";
                return el("tr", null,
                  el("td", { class: "num", text: u.username }),
                  el("td", { text: u.display_name }),
                  el("td", null, el("span", { class: "pill gold xs", text: roleLabel(u.role) })),
                  el("td", { class: "num", text: `${u.ai_used_today} / ${u.ai_quota_day}` }),
                  el("td", null, el("span", { class: `pill ${u.active ? "buy" : "sell"}`, text: u.active ? "فعال" : "مسدود" })),
                  el("td", null, el("div", { class: "row" },
                    el("input", { type: "password", class: "inp ltr", style: "width:120px;padding:4px 7px", placeholder: "رمز جدید...", onInput: (e) => { npVal = e.target.value; } }),
                    el("button", { class: "btn btn-sm", text: "ثبت رمز", onClick: async () => {
                      if (npVal.length < 6) { toast("رمز حداقل ۶ کاراکتر باشد", true); return; }
                      await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { password: npVal } });
                      toast(`رمز عبور ${u.username} تغییر یافت.`);
                    } }),
                    u.id !== state.user.id ? el("button", {
                      class: `btn btn-sm ${u.active ? "btn-sell" : "btn-buy"}`,
                      text: u.active ? "غیرفعال" : "فعال‌سازی",
                      onClick: async () => {
                        await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { active: !u.active } });
                        await loadAdminData(); render();
                      },
                    }) : null
                  ))
                );
              })
            )
          )
        )
      ),

      // 3. Audit Log
      el("div", { class: "card" },
        el("h2", { class: "card-title", text: "گزارش ممیزی امنیت و فعالیت‌ها" }),
        el("div", { class: "scroll-x", style: "max-height:220px" },
          el("table", { class: "tbl" },
            el("thead", null, el("tr", null, el("th", { text: "زمان" }), el("th", { text: "رویداد" }), el("th", { text: "کاربر" }), el("th", { text: "جزئیات" }))),
            el("tbody", null,
              ...state.auditLogs.map((l) => el("tr", null,
                el("td", { class: "num xs", text: fmtDateFa(l.created_at) }),
                el("td", { class: "num", text: l.action }),
                el("td", { class: "num xs", text: l.user_id || "-" }),
                el("td", { class: "num xs muted", text: String(l.detail_json || "").slice(0, 90) })
              ))
            )
          )
        )
      )
    );
  }

  // ------------------------------------------------------------------ Main Render

  function render() {
    root.textContent = "";
    if (!state.user) {
      root.appendChild(renderAuthView());
      chartInst = null;
      return;
    }

    const tabs = [
      ["studio", "چارت زنده و آزمایشگاه AI"],
      ["live", `لایو تست (${state.liveRuns.filter((x) => x.status === "running").length})`],
      ["compare", "مقایسه‌گر علمی"],
    ];
    if (state.user.role === "admin") tabs.push(["admin", "مدیریت و تنظیمات API"]);

    const navbar = el("header", { class: "topbar" },
      el("div", { class: "topbar-right" },
        el("div", { class: "brand-mark" },
          el("div", { class: "brand-logo", style: "width:34px;height:34px;font-size:.95rem", text: "AI" }),
          el("div", null,
            el("strong", { style: "font-size:.96rem", text: "پلتفرم معاملاتی عماد" })
          )
        ),
        el("nav", { class: "nav-tabs" },
          ...tabs.map(([id, label]) => el("button", {
            type: "button",
            class: `nav-tab${state.tab === id ? " active" : ""}`,
            text: label,
            onClick: () => {
              state.tab = id;
              if (id === "admin" && state.user.role === "admin") loadAdminData().then(render);
              else render();
            },
          }))
        )
      ),
      el("div", { class: "topbar-left" },
        el("a", { class: "btn btn-sm", href: "/desk", text: "میز رصد جهانی" }),
        el("span", { class: "pill gold", text: `${state.user.display_name} (${roleLabel(state.user.role)})` }),
        el("button", {
          type: "button",
          class: `btn btn-sm${state.showPasswordBox ? " btn-buy" : ""}`,
          text: "تغییر رمز",
          onClick: () => { state.showPasswordBox = !state.showPasswordBox; render(); },
        }),
        el("button", {
          type: "button", class: "btn btn-sm", text: "تم روشن/تیره",
          onClick: () => {
            const nxt = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
            document.documentElement.setAttribute("data-theme", nxt);
            try { localStorage.setItem("aitrader_theme", nxt); } catch {}
            if (chartInst) chartInst.draw();
          },
        }),
        el("button", {
          type: "button", class: "btn btn-sm btn-sell", text: "خروج",
          onClick: async () => {
            await api("/api/auth/logout", { method: "POST" }).catch(() => {});
            state.user = null;
            render();
          },
        })
      )
    );

    const body = el("main", { class: "app-body" });

    if (state.showPasswordBox) {
      let curPw = "", nxtPw = "";
      body.appendChild(el("form", {
        class: "card",
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            await api("/api/auth/password", { method: "POST", body: { current_password: curPw, new_password: nxtPw } });
            state.showPasswordBox = false;
            toast("رمز عبور شما با موفقیت تغییر یافت.");
            render();
          } catch (err) { toast(err.message, true); }
        },
      },
        el("div", { class: "card-h" },
          el("strong", { text: `تغییر رمز عبور حساب (${state.user.username})` }),
          el("button", { type: "button", class: "btn btn-sm", text: "بستن", onClick: () => { state.showPasswordBox = false; render(); } })
        ),
        el("div", { class: "grid-3" },
          el("input", { type: "password", class: "inp ltr", required: true, placeholder: "رمز فعلی", onInput: (e) => { curPw = e.target.value; } }),
          el("input", { type: "password", class: "inp ltr", required: true, minlength: "6", placeholder: "رمز جدید (حداقل ۶ کاراکتر)", onInput: (e) => { nxtPw = e.target.value; } }),
          el("button", { type: "submit", class: "btn btn-primary", text: "ثبت رمز جدید" })
        )
      ));
    }

    // System Mode & Automation Status Strip + Expandable Drawer
    const sys = state.sysStatus;
    const isExtAi = sys?.ai_mode === "external_llm";
    const runningLiveCnt = state.liveRuns.filter((x) => x.status === "running").length;
    body.appendChild(el("div", { class: "sys-bar" },
      el("div", { class: "row" },
        el("span", { class: "pill buy xs" }, el("span", { class: "sys-dot" }), el("span", { text: "اجرا: حساب دمو (Paper)" })),
        el("span", { class: `pill ${isExtAi ? "buy" : "gold"} xs` }, el("span", { class: `sys-dot ${isExtAi ? "" : "gold"}` }), el("span", { text: isExtAi ? `AI: ${sys.ai_provider}` : "AI: موتور داخلی" })),
        el("span", { class: `pill ${runningLiveCnt ? "buy" : "cyan"} xs` }, el("span", { class: `sys-dot ${runningLiveCnt ? "" : "muted"}` }), el("span", { text: `اتوماسیون ۵دقیقه‌ای: ${runningLiveCnt} لایو فعال` }))
      ),
      el("div", { class: "row" },
        el("button", {
          type: "button",
          class: `btn btn-sm${state.autoRefresh ? " btn-buy" : ""}`,
          text: state.autoRefresh ? "چارت زنده: ۲۰ثانیه" : "چارت: مکث",
          onClick: () => { state.autoRefresh = !state.autoRefresh; render(); },
        }),
        el("button", {
          type: "button",
          class: `btn btn-sm${state.showSysDrawer ? " btn-buy" : ""}`,
          text: state.showSysDrawer ? "بستن اتوماسیون ▴" : "وضعیت و اتوماسیون ▾",
          onClick: async () => {
            state.showSysDrawer = !state.showSysDrawer;
            if (state.showSysDrawer) state.sysStatus = await api("/api/system/status").catch(() => state.sysStatus);
            render();
          },
        })
      )
    ));

    if (state.showSysDrawer) {
      body.appendChild(el("div", { class: "sys-drawer" },
        el("div", { class: "sys-tile" },
          el("span", { class: "xs muted", text: "حالت هوش مصنوعی" }),
          el("strong", { class: "small", text: isExtAi ? `${sys.ai_provider} (${sys.ai_model})` : "موتور کوانت فارسی داخلی" }),
          state.user.role === "admin" ? el("button", { type: "button", class: "btn btn-sm", text: "تنظیم کلید API", onClick: () => { state.tab = "admin"; state.showSysDrawer = false; render(); } }) : null
        ),
        el("div", { class: "sys-tile" },
          el("span", { class: "xs muted", text: "چرخه کرون کلودفلر" }),
          el("strong", { class: "small num", text: sys?.cron_schedule || "*/5 * * * *" }),
          el("span", { class: "xs muted", text: `آخرین پایش لایو: ${sys?.last_live_check_at ? fmtDateFa(sys.last_live_check_at) : "هنوز اجرا نشده"}` })
        ),
        el("div", { class: "sys-tile" },
          el("span", { class: "xs muted", text: "پایش ربات جهانی (/desk)" }),
          el("strong", { class: "small", text: sys?.watchdog ? `تأخیر ${sys.watchdog.stale_min ?? "-"} دقیقه` : "آماده (هر ساعت :۳۵)" }),
          el("a", { class: "xs", href: "/desk", text: "بازکردن میز رصد ←" })
        ),
        el("div", { class: "sys-tile" },
          el("span", { class: "xs muted", text: "حالت معاملات" }),
          el("strong", { class: "small good", text: "شبیه‌ساز دمو (بدون ریسک واقعی)" }),
          el("button", { type: "button", class: "btn btn-sm", text: "مدیریت لایوتست‌ها", onClick: () => { state.tab = "live"; state.showSysDrawer = false; render(); } })
        )
      ));
    }

    if (state.tab === "studio") body.appendChild(renderStudioTab());
    else if (state.tab === "live") body.appendChild(renderLiveTab());
    else if (state.tab === "compare") body.appendChild(renderCompareTab());
    else if (state.tab === "admin" && state.user.role === "admin") body.appendChild(renderAdminTab());

    root.appendChild(navbar);
    root.appendChild(body);

    // Bind or reuse Canvas Chart cleanly whenever Studio tab is rendered
    if (state.tab === "studio") {
      const canvas = document.getElementById("main-chart-canvas");
      const hud = document.getElementById("chart-hud");
      if (canvas && window.AiTraderChart) {
        const liveRun = state.liveRuns.find((r) => r.id === state.activeLiveId && r.symbol === state.symbol);
        let openPos = null;
        try { openPos = liveRun?.position_json ? JSON.parse(liveRun.position_json) : null; } catch {}
        if (!chartInst) {
          chartInst = new window.AiTraderChart(canvas, hud, {
            onTradeSelect: (trade) => {
              state.selectedTrade = trade;
              render();
              if (chartInst) chartInst.focusTrade(trade);
            },
            onDrawingsChange: (list) => saveDrawings(state.symbol, list),
            onRequestNote: (t, p) => { state.notePrompt = { t, p }; render(); },
            onScaleChange: (isAuto) => { state.autoScale = isAuto; },
          });
        } else {
          chartInst.attachDom(canvas, hud);
        }
        chartInst.setSymbolMeta(state.symbol, state.timeframe);
        chartInst.overlays = { ...state.overlays };
        chartInst.chartType = state.chartType;
        chartInst.magnet = state.magnet;
        chartInst.setTool(state.activeTool);
        chartInst.setData({
          bars: state.market?.bars || [],
          trades: state.backtest?.trades || [],
          openPosition: openPos,
          selectedTradeId: state.selectedTrade?.id || null,
          keepViewport: true,
          drawings: loadDrawings(state.symbol),
        });
      }
    } else if (chartInst) {
      chartInst.destroy();
      chartInst = null;
    }
  }

  bootstrap();
})();
