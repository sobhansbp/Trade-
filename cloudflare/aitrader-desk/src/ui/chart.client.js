// TradingView / Exchange-Grade High-DPI Canvas Financial Chart Engine (Zero External CDN).
// Features: Fractional Smooth Pan & Cursor-Anchored Zoom, Y-Axis & Time-Axis Drag Scaling,
// Touch Drag & Pinch Zoom, 5 Chart Styles (Candles, Hollow, Heikin Ashi, Line, Area),
// EMA9/20/50/200, Bollinger, VWAP, Donchian, Volume, RSI(14), MACD(12,26,9),
// Full Drawing Toolkit (Trendline, Ray, H-Line, Fibonacci, Box, Long/Short R:R Tool, Ruler, Text Notes),
// OHLC Magnet Snap, Draggable Drawing Handles, Trade Markers & SL/TP1/TP2 Boxes, PNG Export.

(function () {
  function calcEma(arr, p) {
    const out = new Array(arr.length).fill(NaN);
    const k = 2 / (p + 1);
    let sum = 0, prev = NaN;
    for (let i = 0; i < arr.length; i++) {
      if (i < p) {
        sum += arr[i];
        if (i === p - 1) { prev = sum / p; out[i] = prev; }
      } else {
        prev = arr[i] * k + prev * (1 - k);
        out[i] = prev;
      }
    }
    return out;
  }

  function calcBB(close, p = 20, mult = 2) {
    const up = new Array(close.length).fill(NaN);
    const mid = new Array(close.length).fill(NaN);
    const lo = new Array(close.length).fill(NaN);
    for (let i = p - 1; i < close.length; i++) {
      let s = 0;
      for (let j = i - p + 1; j <= i; j++) s += close[j];
      const m = s / p;
      let v = 0;
      for (let j = i - p + 1; j <= i; j++) v += (close[j] - m) ** 2;
      const sd = Math.sqrt(v / p);
      mid[i] = m;
      up[i] = m + mult * sd;
      lo[i] = m - mult * sd;
    }
    return { up, mid, lo };
  }

  function calcRsi(close, p = 14) {
    const out = new Array(close.length).fill(NaN);
    if (close.length <= p) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= p; i++) {
      const d = close[i] - close[i - 1];
      if (d >= 0) g += d; else l -= d;
    }
    let ag = g / p, al = l / p;
    out[p] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    for (let i = p + 1; i < close.length; i++) {
      const d = close[i] - close[i - 1];
      ag = (ag * (p - 1) + (d > 0 ? d : 0)) / p;
      al = (al * (p - 1) + (d < 0 ? -d : 0)) / p;
      out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    return out;
  }

  function calcMacd(close) {
    const e12 = calcEma(close, 12);
    const e26 = calcEma(close, 26);
    const line = close.map((_, i) => (Number.isFinite(e12[i]) && Number.isFinite(e26[i]) ? e12[i] - e26[i] : NaN));
    const validIdx = line.findIndex((x) => Number.isFinite(x));
    const sig = new Array(close.length).fill(NaN);
    if (validIdx >= 0) {
      const sub = calcEma(line.slice(validIdx), 9);
      for (let i = 0; i < sub.length; i++) sig[validIdx + i] = sub[i];
    }
    const hist = close.map((_, i) => (Number.isFinite(line[i]) && Number.isFinite(sig[i]) ? line[i] - sig[i] : NaN));
    return { line, sig, hist };
  }

  function calcDonchian(bars, p = 20) {
    const hi = new Array(bars.length).fill(NaN);
    const lo = new Array(bars.length).fill(NaN);
    for (let i = p - 1; i < bars.length; i++) {
      let mx = -Infinity, mn = Infinity;
      for (let j = i - p + 1; j <= i; j++) {
        if (bars[j].h > mx) mx = bars[j].h;
        if (bars[j].l < mn) mn = bars[j].l;
      }
      hi[i] = mx; lo[i] = mn;
    }
    return { hi, lo };
  }

  function calcVwap(bars) {
    const out = new Array(bars.length).fill(NaN);
    let pv = 0, vv = 0, curDay = -1;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const day = Math.floor(b.t / 86400);
      if (day !== curDay) { pv = 0; vv = 0; curDay = day; }
      const vol = b.v > 0 ? b.v : 1;
      pv += ((b.h + b.l + b.c) / 3) * vol;
      vv += vol;
      out[i] = pv / Math.max(1e-9, vv);
    }
    return out;
  }

  function calcHeikinAshi(bars) {
    const ha = [];
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const c = (b.o + b.h + b.l + b.c) / 4;
      const o = i === 0 ? (b.o + b.c) / 2 : (ha[i - 1].o + ha[i - 1].c) / 2;
      ha.push({ t: b.t, o, h: Math.max(b.h, o, c), l: Math.min(b.l, o, c), c, v: b.v });
    }
    return ha;
  }

  function fmtPx(v) {
    if (!Number.isFinite(v)) return "-";
    const a = Math.abs(v);
    if (a >= 1000) return v.toFixed(1);
    if (a >= 10) return v.toFixed(2);
    if (a >= 1) return v.toFixed(4);
    return v.toFixed(5);
  }

  function fmtDateShort(tSec) {
    const d = new Date(tSec * 1000);
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    const h = String(d.getUTCHours()).padStart(2, "0");
    const min = String(d.getUTCMinutes()).padStart(2, "0");
    return `${m}-${day} ${h}:${min}`;
  }

  class FinancialChart {
    constructor(canvas, hudEl, opts = {}) {
      this.canvas = canvas;
      this.hudEl = hudEl;
      this.onTradeSelect = opts.onTradeSelect || null;
      this.onDrawingsChange = opts.onDrawingsChange || null;
      this.onRequestNote = opts.onRequestNote || null;
      this.onScaleChange = opts.onScaleChange || null;

      this.symbol = "";
      this.timeframe = "1h";
      this.bars = [];
      this.ind = {};
      this.trades = [];
      this.openPosition = null;
      this.selectedTradeId = null;

      this.chartType = "candles"; // candles | hollow | heikin | line | area
      this.overlays = {
        ema9: false, ema20: true, ema50: true, ema200: true,
        bb: false, vwap: false, don: false, vol: true,
        rsi: true, macd: false,
      };

      // Smooth Fractional Viewport
      this.viewStart = 0;   // float bar index at left edge
      this.viewCount = 110; // float visible bar span (includes right whitespace)
      this.autoScale = true;
      this.yZoom = 1.0;
      this.yPanFrac = 0.0;

      // Drawing State
      this.activeTool = "cross";
      this.magnet = true;
      this.drawings = [];
      this.selectedDrawingId = null;
      this.pendingDrawing = null; // in-progress 2-click drawing
      this.rulerPreview = null;

      // Interaction State
      this.hoverX = -1;
      this.hoverY = -1;
      this.hoverIdx = -1;
      this.snapPoint = null;
      this.dragMode = null; // null | "pan" | "yscale" | "xscale" | "handle" | "ruler"
      this.dragStart = {};
      this.touches = new Map();
      this.pinchDist = 0;
      this._rafId = 0;

      this._bindEvents();
    }

    attachDom(canvas, hudEl) {
      if (this.canvas === canvas && this.hudEl === hudEl) return;
      this._unbindEvents();
      this.canvas = canvas;
      this.hudEl = hudEl;
      this._bindEvents();
      this.scheduleDraw();
    }

    destroy() {
      this._unbindEvents();
      if (this._rafId) cancelAnimationFrame(this._rafId);
    }

    setSymbolMeta(symbol, timeframe) {
      this.symbol = symbol || "";
      this.timeframe = timeframe || "1h";
    }

    setData({ bars, trades, openPosition, selectedTradeId, keepViewport, drawings }) {
      const prevLen = this.bars.length;
      this.bars = Array.isArray(bars) ? bars : [];
      this.trades = Array.isArray(trades) ? trades : [];
      this.openPosition = openPosition || null;
      if (selectedTradeId !== undefined) this.selectedTradeId = selectedTradeId;
      if (Array.isArray(drawings)) this.drawings = drawings;

      const close = this.bars.map((b) => b.c);
      this.ind = {
        ema9: calcEma(close, 9),
        ema20: calcEma(close, 20),
        ema50: calcEma(close, 50),
        ema200: calcEma(close, 200),
        bb: calcBB(close, 20, 2),
        vwap: calcVwap(this.bars),
        don: calcDonchian(this.bars, 20),
        rsi: calcRsi(close, 14),
        macd: calcMacd(close),
        ha: calcHeikinAshi(this.bars),
      };

      this.mappedTrades = this.trades.map((tr) => ({
        ...tr,
        _ei: this._findBarIdx(tr.entry_time, tr.entry_idx),
        _xi: this._findBarIdx(tr.exit_time, tr.exit_idx),
      }));

      if (!keepViewport || prevLen === 0) {
        this.resetZoom(false);
      } else {
        this._clampViewport();
      }
      this.scheduleDraw();
    }

    setChartType(t) {
      this.chartType = t || "candles";
      this.scheduleDraw();
    }

    setOverlays(ov) {
      this.overlays = { ...this.overlays, ...ov };
      this.scheduleDraw();
    }

    setTool(tool) {
      this.activeTool = tool || "cross";
      this.pendingDrawing = null;
      this.rulerPreview = null;
      if (this.canvas) {
        this.canvas.style.cursor = this.activeTool === "cross" ? "grab" : "crosshair";
      }
      this.scheduleDraw();
    }

    setMagnet(on) {
      this.magnet = Boolean(on);
      this.scheduleDraw();
    }

    addNoteAt(barTime, price, text) {
      if (!text || !String(text).trim()) return;
      this.drawings.push({
        id: `dr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: "text",
        p1: { t: barTime, p: price },
        text: String(text).trim().slice(0, 64),
      });
      this._emitDrawings();
      this.scheduleDraw();
    }

    undoDrawing() {
      if (this.pendingDrawing) {
        this.pendingDrawing = null;
        this.scheduleDraw();
        return;
      }
      if (!this.drawings.length) return;
      this.drawings.pop();
      this.selectedDrawingId = null;
      this._emitDrawings();
      this.scheduleDraw();
    }

    clearDrawings() {
      this.drawings = [];
      this.pendingDrawing = null;
      this.selectedDrawingId = null;
      this.rulerPreview = null;
      this._emitDrawings();
      this.scheduleDraw();
    }

    _emitDrawings() {
      if (this.onDrawingsChange) this.onDrawingsChange(this.drawings);
    }

    focusTrade(trade) {
      if (!trade || !this.bars.length) return;
      this.selectedTradeId = trade.id || null;
      const ei = this._findBarIdx(trade.entry_time, trade.entry_idx);
      const xi = this._findBarIdx(trade.exit_time, trade.exit_idx);
      const span = Math.max(12, xi - ei);
      const pad = Math.max(14, Math.round(span * 0.55));
      this.viewCount = Math.min(this.bars.length + 12, Math.max(36, span + pad * 2));
      this.viewStart = ei - pad;
      this.autoScale = true;
      this.yZoom = 1;
      this.yPanFrac = 0;
      this._clampViewport();
      this.scheduleDraw();
    }

    resetZoom(redraw = true) {
      if (!this.bars.length) return;
      const vis = Math.min(this.bars.length, 105);
      const rightSpace = Math.max(6, Math.round(vis * 0.1));
      this.viewCount = vis + rightSpace;
      this.viewStart = this.bars.length - vis;
      this.autoScale = true;
      this.yZoom = 1.0;
      this.yPanFrac = 0.0;
      this._clampViewport();
      if (this.onScaleChange) this.onScaleChange(true);
      if (redraw) this.scheduleDraw();
    }

    zoomBy(factor, anchorRel = 0.72) {
      if (!this.bars.length) return;
      const oldCount = this.viewCount;
      const newCount = Math.max(8, Math.min(Math.max(this.bars.length + 45, 220), oldCount * factor));
      const anchor = this.viewStart + oldCount * anchorRel;
      this.viewCount = newCount;
      this.viewStart = anchor - newCount * anchorRel;
      this._clampViewport();
      this.scheduleDraw();
    }

    resetYScale() {
      this.autoScale = true;
      this.yZoom = 1.0;
      this.yPanFrac = 0.0;
      if (this.onScaleChange) this.onScaleChange(true);
      this.scheduleDraw();
    }

    exportPng(filename) {
      if (!this.canvas) return;
      const link = document.createElement("a");
      link.download = filename || `${this.symbol || "chart"}_${this.timeframe}.png`;
      link.href = this.canvas.toDataURL("image/png");
      link.click();
    }

    _clampViewport() {
      if (!this.bars.length) return;
      const minStart = -Math.max(5, this.viewCount * 0.35);
      const maxStart = Math.max(0, this.bars.length - Math.max(6, this.viewCount * 0.25));
      this.viewStart = Math.max(minStart, Math.min(maxStart, this.viewStart));
    }

    _barStepSec() {
      if (this.bars.length >= 2) return Math.max(60, this.bars[this.bars.length - 1].t - this.bars[this.bars.length - 2].t);
      return ({ "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 })[this.timeframe] || 3600;
    }

    _timeToFloatIdx(tSec) {
      if (!this.bars.length) return 0;
      if (tSec <= this.bars[0].t) return (tSec - this.bars[0].t) / this._barStepSec();
      const last = this.bars.length - 1;
      if (tSec >= this.bars[last].t) return last + (tSec - this.bars[last].t) / this._barStepSec();
      let lo = 0, hi = last;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.bars[mid].t < tSec) lo = mid + 1; else hi = mid;
      }
      if (lo > 0) {
        const t0 = this.bars[lo - 1].t, t1 = this.bars[lo].t;
        if (t1 > t0) return (lo - 1) + (tSec - t0) / (t1 - t0);
      }
      return lo;
    }

    _floatIdxToTime(fIdx) {
      if (!this.bars.length) return Math.floor(Date.now() / 1000);
      const step = this._barStepSec();
      if (fIdx <= 0) return this.bars[0].t + fIdx * step;
      const last = this.bars.length - 1;
      if (fIdx >= last) return this.bars[last].t + (fIdx - last) * step;
      const i = Math.floor(fIdx);
      const frac = fIdx - i;
      return this.bars[i].t + frac * (this.bars[i + 1].t - this.bars[i].t);
    }

    _findBarIdx(isoTime, fallbackIdx) {
      if (!this.bars.length) return -1;
      const tSec = isoTime ? Math.floor(Date.parse(isoTime) / 1000) : NaN;
      if (!Number.isFinite(tSec)) {
        return Number.isFinite(fallbackIdx) ? Math.max(0, Math.min(this.bars.length - 1, fallbackIdx)) : 0;
      }
      let lo = 0, hi = this.bars.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.bars[mid].t < tSec) lo = mid + 1; else hi = mid;
      }
      if (lo > 0 && Math.abs(this.bars[lo - 1].t - tSec) < Math.abs(this.bars[lo].t - tSec)) return lo - 1;
      return lo;
    }

    _layoutMetrics() {
      const parent = this.canvas?.parentElement;
      const W = Math.max(320, parent ? parent.clientWidth : 700);
      const H = Math.max(260, parent ? parent.clientHeight : 480);
      const padL = 8, padR = 72, padT = 38, padB = 26;
      const plotW = Math.max(120, W - padL - padR);
      const totalH = Math.max(140, H - padT - padB);
      const showRsi = Boolean(this.overlays.rsi);
      const showMacd = Boolean(this.overlays.macd);
      const panes = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
      const subH = panes === 0 ? 0 : panes === 1 ? Math.round(totalH * 0.21) : Math.round(totalH * 0.16);
      const gap = 8;
      const subsTotal = panes * (subH + gap);
      const mainH = Math.max(100, totalH - subsTotal);
      const mainTop = padT;
      const mainBot = mainTop + mainH;
      return { W, H, padL, padR, padT, padB, plotW, mainTop, mainBot, mainH, subH, gap, showRsi, showMacd };
    }

    _pixelToData(mx, my) {
      const L = this._layoutMetrics();
      const relX = (mx - L.padL) / L.plotW;
      const fIdx = this.viewStart + relX * this.viewCount;
      let t = this._floatIdxToTime(fIdx);
      let p = this._lastLo !== undefined
        ? this._lastHi - ((my - L.mainTop) / L.mainH) * (this._lastHi - this._lastLo)
        : 0;
      let snapped = false;

      if (this.magnet && this.bars.length && my >= L.mainTop && my <= L.mainBot) {
        const bi = Math.max(0, Math.min(this.bars.length - 1, Math.round(fIdx)));
        const bx = L.padL + ((bi + 0.5 - this.viewStart) / this.viewCount) * L.plotW;
        if (Math.abs(bx - mx) <= 26) {
          const b = this.bars[bi];
          const cands = [b.h, b.l, b.o, b.c];
          let bestP = p, bestD = 26;
          for (const cv of cands) {
            const cy = this._yOf(cv, L);
            const dist = Math.abs(cy - my);
            if (dist < bestD) { bestD = dist; bestP = cv; snapped = true; }
          }
          if (snapped) { p = bestP; t = b.t; }
        }
      }
      return { t, p, fIdx, snapped };
    }

    _yOf(px, L) {
      return L.mainTop + (1 - (px - this._lastLo) / Math.max(1e-9, this._lastHi - this._lastLo)) * L.mainH;
    }

    _xOfFloat(fIdx, L) {
      return L.padL + ((fIdx - this.viewStart) / this.viewCount) * L.plotW;
    }

    _hitTestDrawing(mx, my, L) {
      for (let i = this.drawings.length - 1; i >= 0; i--) {
        const d = this.drawings[i];
        if (d.type === "hline") {
          const y = this._yOf(d.p, L);
          if (Math.abs(my - y) <= 7) return { drawing: d, handle: "p" };
        } else if (d.p1) {
          const x1 = this._xOfFloat(this._timeToFloatIdx(d.p1.t), L);
          const y1 = this._yOf(d.p1.p, L);
          if (Math.hypot(mx - x1, my - y1) <= 9) return { drawing: d, handle: "p1" };
          if (d.p2) {
            const x2 = this._xOfFloat(this._timeToFloatIdx(d.p2.t), L);
            const y2 = this._yOf(d.p2.p, L);
            if (Math.hypot(mx - x2, my - y2) <= 9) return { drawing: d, handle: "p2" };
          }
          if ((d.type === "long_pos" || d.type === "short_pos") && Number.isFinite(d.tp)) {
            const boxX1 = x1;
            const boxX2 = this._xOfFloat(this._timeToFloatIdx(d.endT || (d.p1.t + this._barStepSec() * 14)), L);
            if (mx >= Math.min(boxX1, boxX2) - 6 && mx <= Math.max(boxX1, boxX2) + 6) {
              if (Math.abs(my - this._yOf(d.tp, L)) <= 7) return { drawing: d, handle: "tp" };
              if (Math.abs(my - this._yOf(d.sl, L)) <= 7) return { drawing: d, handle: "sl" };
              if (Math.abs(my - this._yOf(d.p1.p, L)) <= 7) return { drawing: d, handle: "entry" };
            }
          }
        }
      }
      return null;
    }

    _bindEvents() {
      const c = this.canvas;
      if (!c) return;

      this._onWheel = (e) => {
        if (!this.bars.length) return;
        e.preventDefault();
        const L = this._layoutMetrics();
        const rect = c.getBoundingClientRect();
        const mx = e.clientX - rect.left;

        // Horizontal scroll (trackpad or Shift+Wheel)
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
          const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          this.viewStart += (delta / L.plotW) * this.viewCount * 0.9;
          this._clampViewport();
          this.scheduleDraw();
          return;
        }

        const rel = Math.max(0.05, Math.min(0.98, (mx - L.padL) / L.plotW));
        const factor = Math.max(0.68, Math.min(1.45, Math.exp(e.deltaY * 0.0016)));
        this.zoomBy(factor, rel);
      };

      this._onMouseDown = (e) => {
        if (e.button !== 0) return;
        const L = this._layoutMetrics();
        const rect = c.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        // 1) Axis Dragging
        if (mx > L.padL + L.plotW) {
          this.dragMode = "yscale";
          this.autoScale = false;
          if (this.onScaleChange) this.onScaleChange(false);
          this.dragStart = { y: my, yZoom: this.yZoom };
          return;
        }
        if (my > L.H - L.padB) {
          this.dragMode = "xscale";
          this.dragStart = { x: mx, viewCount: this.viewCount, viewStart: this.viewStart };
          return;
        }

        // 2) Active Drawing Tools
        const pt = this._pixelToData(mx, my);
        if (e.shiftKey || this.activeTool === "ruler") {
          if (!this.pendingDrawing) {
            this.pendingDrawing = { type: "ruler", p1: { t: pt.t, p: pt.p } };
          } else {
            this.rulerPreview = { p1: this.pendingDrawing.p1, p2: { t: pt.t, p: pt.p } };
            this.pendingDrawing = null;
          }
          this.scheduleDraw();
          return;
        }

        if (this.activeTool === "hline") {
          this.drawings.push({ id: `dr_${Date.now()}`, type: "hline", p: pt.p });
          this._emitDrawings();
          this.setTool("cross");
          return;
        }
        if (this.activeTool === "text") {
          if (this.onRequestNote) this.onRequestNote(pt.t, pt.p);
          return;
        }
        if (this.activeTool === "long_pos" || this.activeTool === "short_pos") {
          const isLong = this.activeTool === "long_pos";
          const spanPx = Math.max(1e-5, (this._lastHi - this._lastLo) * 0.12);
          this.drawings.push({
            id: `dr_${Date.now()}`,
            type: this.activeTool,
            p1: { t: pt.t, p: pt.p },
            endT: pt.t + this._barStepSec() * 14,
            sl: isLong ? pt.p - spanPx * 0.55 : pt.p + spanPx * 0.55,
            tp: isLong ? pt.p + spanPx * 1.15 : pt.p - spanPx * 1.15,
          });
          this._emitDrawings();
          this.setTool("cross");
          return;
        }
        if (["trend", "ray", "fib", "box"].includes(this.activeTool)) {
          if (!this.pendingDrawing) {
            this.pendingDrawing = { type: this.activeTool, p1: { t: pt.t, p: pt.p } };
          } else {
            this.drawings.push({
              id: `dr_${Date.now()}`,
              type: this.activeTool,
              p1: this.pendingDrawing.p1,
              p2: { t: pt.t, p: pt.p },
            });
            this.pendingDrawing = null;
            this._emitDrawings();
            this.setTool("cross");
          }
          this.scheduleDraw();
          return;
        }

        // 3) Cross mode: hit-test existing drawing handle first, else smooth pan
        const hit = this._hitTestDrawing(mx, my, L);
        if (hit) {
          this.selectedDrawingId = hit.drawing.id;
          this.dragMode = "handle";
          this.dragStart = { hit, x: mx, y: my };
          this.scheduleDraw();
          return;
        }

        this.selectedDrawingId = null;
        this.dragMode = "pan";
        this.dragStart = {
          x: e.clientX,
          y: e.clientY,
          viewStart: this.viewStart,
          yPanFrac: this.yPanFrac,
          moved: false,
        };
        c.style.cursor = "grabbing";
      };

      this._onWinMouseMove = (e) => {
        const L = this._layoutMetrics();
        const rect = c.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (this.dragMode === "pan" && this.bars.length) {
          const dx = e.clientX - this.dragStart.x;
          const dy = e.clientY - this.dragStart.y;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.dragStart.moved = true;
          this.viewStart = this.dragStart.viewStart - (dx / L.plotW) * this.viewCount;
          if (!this.autoScale) {
            this.yPanFrac = this.dragStart.yPanFrac + dy / Math.max(40, L.mainH);
          }
          this._clampViewport();
          this.scheduleDraw();
          return;
        }
        if (this.dragMode === "yscale") {
          const dy = my - this.dragStart.y;
          this.yZoom = Math.max(0.2, Math.min(6, this.dragStart.yZoom * Math.exp(-dy * 0.006)));
          this.scheduleDraw();
          return;
        }
        if (this.dragMode === "xscale") {
          const dx = mx - this.dragStart.x;
          const factor = Math.exp(-dx * 0.005);
          this.viewCount = Math.max(8, Math.min(Math.max(this.bars.length + 45, 220), this.dragStart.viewCount * factor));
          this._clampViewport();
          this.scheduleDraw();
          return;
        }
        if (this.dragMode === "handle" && this.dragStart.hit) {
          const { drawing, handle } = this.dragStart.hit;
          const pt = this._pixelToData(mx, my);
          if (handle === "p") drawing.p = pt.p;
          else if (handle === "p1") drawing.p1 = { t: pt.t, p: pt.p };
          else if (handle === "p2") drawing.p2 = { t: pt.t, p: pt.p };
          else if (handle === "tp") drawing.tp = pt.p;
          else if (handle === "sl") drawing.sl = pt.p;
          else if (handle === "entry") {
            const diff = pt.p - drawing.p1.p;
            drawing.p1 = { t: pt.t, p: pt.p };
            drawing.sl += diff;
            drawing.tp += diff;
            drawing.endT = pt.t + this._barStepSec() * 14;
          }
          this.scheduleDraw();
          return;
        }

        // Hover tracking inside canvas
        if (mx >= 0 && mx <= rect.width && my >= 0 && my <= rect.height) {
          this.hoverX = mx;
          this.hoverY = my;
          const pt = this._pixelToData(mx, my);
          this.hoverIdx = this.bars.length ? Math.max(0, Math.min(this.bars.length - 1, Math.round(pt.fIdx))) : -1;
          this.snapPoint = pt.snapped ? pt : null;
          this.scheduleDraw();
        }
      };

      this._onWinMouseUp = (e) => {
        const wasPanClick = this.dragMode === "pan" && !this.dragStart.moved;
        if (this.dragMode === "handle") this._emitDrawings();
        this.dragMode = null;
        if (this.canvas) {
          this.canvas.style.cursor = this.activeTool === "cross" ? "grab" : "crosshair";
        }
        if (wasPanClick && this.mappedTrades?.length && this.onTradeSelect) {
          const rect = c.getBoundingClientRect();
          const L = this._layoutMetrics();
          const mx = e.clientX - rect.left;
          if (mx >= L.padL && mx <= L.padL + L.plotW) {
            const idx = Math.round(this.viewStart + ((mx - L.padL) / L.plotW) * this.viewCount);
            const hit = this.mappedTrades.find((tr) => Math.abs(tr._ei - idx) <= 1 || Math.abs(tr._xi - idx) <= 1);
            if (hit) this.onTradeSelect(hit);
          }
        }
      };

      this._onDblClick = (e) => {
        const L = this._layoutMetrics();
        const rect = c.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        if (mx > L.padL + L.plotW) {
          this.resetYScale();
        } else {
          this.resetZoom(true);
        }
      };

      this._onMouseLeave = () => {
        if (!this.dragMode) {
          this.hoverX = -1;
          this.hoverY = -1;
          this.hoverIdx = -1;
          this.snapPoint = null;
          this.scheduleDraw();
        }
      };

      this._onTouchStart = (e) => {
        for (const t of e.changedTouches) this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
        if (this.touches.size === 1) {
          const t = e.touches[0];
          this.dragMode = "pan";
          this.dragStart = { x: t.clientX, y: t.clientY, viewStart: this.viewStart, yPanFrac: this.yPanFrac, moved: false };
        } else if (this.touches.size === 2) {
          this.dragMode = "pinch";
          const [a, b] = Array.from(this.touches.values());
          this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
          this.dragStart = { viewCount: this.viewCount, viewStart: this.viewStart };
        }
      };

      this._onTouchMove = (e) => {
        if (!this.bars.length) return;
        e.preventDefault();
        for (const t of e.changedTouches) this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
        const L = this._layoutMetrics();
        if (this.touches.size === 1 && this.dragMode === "pan") {
          const t = e.touches[0];
          const dx = t.clientX - this.dragStart.x;
          this.viewStart = this.dragStart.viewStart - (dx / L.plotW) * this.viewCount;
          this._clampViewport();
          this.scheduleDraw();
        } else if (this.touches.size === 2) {
          const [a, b] = Array.from(this.touches.values());
          const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
          const ratio = this.pinchDist / d;
          const oldC = this.dragStart.viewCount;
          const newC = Math.max(8, Math.min(this.bars.length + 45, oldC * ratio));
          const anchor = this.dragStart.viewStart + oldC * 0.5;
          this.viewCount = newC;
          this.viewStart = anchor - newC * 0.5;
          this._clampViewport();
          this.scheduleDraw();
        }
      };

      this._onTouchEnd = (e) => {
        for (const t of e.changedTouches) this.touches.delete(t.identifier);
        if (this.touches.size === 0) this.dragMode = null;
      };

      this._onKeyDown = (e) => {
        if ((e.key === "Delete" || e.key === "Backspace") && this.selectedDrawingId) {
          const tag = document.activeElement?.tagName;
          if (tag === "INPUT" || tag === "TEXTAREA") return;
          this.drawings = this.drawings.filter((d) => d.id !== this.selectedDrawingId);
          this.selectedDrawingId = null;
          this._emitDrawings();
          this.scheduleDraw();
        } else if (e.key === "Escape") {
          this.pendingDrawing = null;
          this.rulerPreview = null;
          this.setTool("cross");
        }
      };

      c.addEventListener("wheel", this._onWheel, { passive: false });
      c.addEventListener("mousedown", this._onMouseDown);
      c.addEventListener("dblclick", this._onDblClick);
      c.addEventListener("mouseleave", this._onMouseLeave);
      c.addEventListener("touchstart", this._onTouchStart, { passive: false });
      c.addEventListener("touchmove", this._onTouchMove, { passive: false });
      c.addEventListener("touchend", this._onTouchEnd);
      window.addEventListener("mousemove", this._onWinMouseMove);
      window.addEventListener("mouseup", this._onWinMouseUp);
      window.addEventListener("keydown", this._onKeyDown);

      if (typeof ResizeObserver !== "undefined") {
        this._ro = new ResizeObserver(() => this.scheduleDraw());
        this._ro.observe(c.parentElement || c);
      }
    }

    _unbindEvents() {
      const c = this.canvas;
      if (c) {
        c.removeEventListener("wheel", this._onWheel);
        c.removeEventListener("mousedown", this._onMouseDown);
        c.removeEventListener("dblclick", this._onDblClick);
        c.removeEventListener("mouseleave", this._onMouseLeave);
        c.removeEventListener("touchstart", this._onTouchStart);
        c.removeEventListener("touchmove", this._onTouchMove);
        c.removeEventListener("touchend", this._onTouchEnd);
      }
      window.removeEventListener("mousemove", this._onWinMouseMove);
      window.removeEventListener("mouseup", this._onWinMouseUp);
      window.removeEventListener("keydown", this._onKeyDown);
      if (this._ro) { this._ro.disconnect(); this._ro = null; }
    }

    scheduleDraw() {
      if (this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = 0;
        this.draw();
      });
    }

    draw() {
      const c = this.canvas;
      const parent = c?.parentElement;
      if (!c || !parent) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const L = this._layoutMetrics();
      const { W, H, padL, padR, padB, plotW, mainTop, mainBot, mainH, subH, gap, showRsi, showMacd } = L;

      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cs = getComputedStyle(document.documentElement);
      const colBg = cs.getPropertyValue("--bg").trim() || "#090d14";
      const colGrid = cs.getPropertyValue("--line").trim() || "#243145";
      const colMuted = cs.getPropertyValue("--muted").trim() || "#8f9db3";
      const colBuy = cs.getPropertyValue("--buy").trim() || "#10d68a";
      const colSell = cs.getPropertyValue("--sell").trim() || "#ff5c6c";
      const colGold = cs.getPropertyValue("--gold").trim() || "#f5b742";
      const colCyan = cs.getPropertyValue("--cyan").trim() || "#38bdf8";

      ctx.fillStyle = colBg;
      ctx.fillRect(0, 0, W, H);

      if (!this.bars.length) {
        ctx.fillStyle = colMuted;
        ctx.font = "13px Vazirmatn, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("در حال دریافت داده‌های زنده چارت...", W / 2, H / 2);
        return;
      }

      const srcBars = this.chartType === "heikin" && this.ind.ha?.length ? this.ind.ha : this.bars;
      const sIdx = Math.max(0, Math.floor(this.viewStart));
      const eIdx = Math.min(srcBars.length - 1, Math.ceil(this.viewStart + this.viewCount));
      const candleStep = plotW / Math.max(1, this.viewCount);
      const candleW = Math.max(1.2, Math.min(20, candleStep * 0.68));
      const xOf = (idx) => padL + ((idx + 0.5 - this.viewStart) / this.viewCount) * plotW;

      let lo = Infinity, hi = -Infinity, maxVol = 0;
      for (let i = sIdx; i <= eIdx; i++) {
        const b = srcBars[i];
        if (!b) continue;
        lo = Math.min(lo, b.l);
        hi = Math.max(hi, b.h);
        if (b.v > maxVol) maxVol = b.v;
        if (this.overlays.bb && Number.isFinite(this.ind.bb.up[i])) {
          hi = Math.max(hi, this.ind.bb.up[i]);
          lo = Math.min(lo, this.ind.bb.lo[i]);
        }
        if (this.overlays.don && Number.isFinite(this.ind.don.hi[i])) {
          hi = Math.max(hi, this.ind.don.hi[i]);
          lo = Math.min(lo, this.ind.don.lo[i]);
        }
      }
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        const last = srcBars[srcBars.length - 1];
        lo = last.l; hi = last.h;
      }

      const selTrade = this.mappedTrades?.find((t) => t.id === this.selectedTradeId) || null;
      if (this.autoScale && selTrade && selTrade._xi >= sIdx && selTrade._ei <= eIdx) {
        if (Number.isFinite(selTrade.stop0)) { lo = Math.min(lo, selTrade.stop0); hi = Math.max(hi, selTrade.stop0); }
        if (Number.isFinite(selTrade.tp2)) { lo = Math.min(lo, selTrade.tp2); hi = Math.max(hi, selTrade.tp2); }
      }

      const rawSpan = Math.max(1e-6, hi - lo);
      const midPx = (hi + lo) / 2;
      const effectiveSpan = (rawSpan * 1.16) / (this.autoScale ? 1 : this.yZoom);
      const panShift = this.autoScale ? 0 : this.yPanFrac * effectiveSpan;
      lo = midPx - effectiveSpan / 2 + panShift;
      hi = midPx + effectiveSpan / 2 + panShift;
      this._lastLo = lo;
      this._lastHi = hi;
      const yOf = (px) => mainTop + (1 - (px - lo) / Math.max(1e-9, hi - lo)) * mainH;

      // Subtle Watermark
      ctx.save();
      ctx.fillStyle = "rgba(143,157,179,.06)";
      ctx.font = "bold 28px ui-monospace, Consolas, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${this.symbol || ""} · ${this.timeframe}`, padL + plotW / 2, mainTop + mainH / 2 + 10);
      ctx.restore();

      // Clip Main Plot Area
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, mainTop, plotW, mainH);
      ctx.clip();

      // Grid Horizontal
      ctx.strokeStyle = colGrid;
      ctx.lineWidth = 1;
      for (let k = 0; k <= 5; k++) {
        const py = mainTop + (mainH * k) / 5;
        ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + plotW, py); ctx.stroke();
      }

      // Grid Vertical Time
      const visBars = Math.max(4, eIdx - sIdx + 1);
      const tickEvery = Math.max(3, Math.ceil(visBars / 7));
      const firstTick = Math.max(0, Math.floor(sIdx / tickEvery) * tickEvery);
      for (let i = firstTick; i <= eIdx; i += tickEvery) {
        const x = xOf(i);
        ctx.beginPath(); ctx.moveTo(x, mainTop); ctx.lineTo(x, mainBot); ctx.stroke();
      }

      // Volume Histogram
      if (this.overlays.vol && maxVol > 0) {
        for (let i = sIdx; i <= eIdx; i++) {
          const b = srcBars[i];
          if (!b || !b.v) continue;
          const vh = (b.v / maxVol) * (mainH * 0.16);
          const x = xOf(i);
          ctx.fillStyle = b.c >= b.o ? "rgba(16,214,138,.18)" : "rgba(255,92,108,.18)";
          ctx.fillRect(x - candleW / 2, mainBot - vh, candleW, vh);
        }
      }

      // Bollinger & Donchian Shading
      if (this.overlays.bb) {
        ctx.fillStyle = "rgba(56,189,248,.06)";
        ctx.beginPath();
        let started = false;
        for (let i = sIdx; i <= eIdx; i++) {
          const u = this.ind.bb.up[i];
          if (!Number.isFinite(u)) continue;
          const x = xOf(i), y = yOf(u);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        for (let i = eIdx; i >= sIdx; i--) {
          const dn = this.ind.bb.lo[i];
          if (!Number.isFinite(dn)) continue;
          ctx.lineTo(xOf(i), yOf(dn));
        }
        ctx.closePath();
        ctx.fill();
      }

      const drawSeries = (arr, color, width = 1.25, dash = null) => {
        ctx.save();
        if (dash) ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        for (let i = sIdx; i <= eIdx; i++) {
          const v = arr[i];
          if (!Number.isFinite(v)) { started = false; continue; }
          const x = xOf(i), y = yOf(v);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      if (this.overlays.bb) {
        drawSeries(this.ind.bb.up, "rgba(56,189,248,.55)", 1);
        drawSeries(this.ind.bb.mid, "rgba(143,157,179,.45)", 1, [3, 3]);
        drawSeries(this.ind.bb.lo, "rgba(56,189,248,.55)", 1);
      }
      if (this.overlays.don) {
        drawSeries(this.ind.don.hi, "rgba(245,183,66,.55)", 1, [4, 2]);
        drawSeries(this.ind.don.lo, "rgba(245,183,66,.55)", 1, [4, 2]);
      }
      if (this.overlays.vwap) drawSeries(this.ind.vwap, "#ec4899", 1.35);
      if (this.overlays.ema200) drawSeries(this.ind.ema200, "#a855f7", 1.55);
      if (this.overlays.ema50) drawSeries(this.ind.ema50, colGold, 1.35);
      if (this.overlays.ema20) drawSeries(this.ind.ema20, colCyan, 1.3);
      if (this.overlays.ema9) drawSeries(this.ind.ema9, "#fb7185", 1.15);

      // Highlight Box for Selected Trade / Open Position
      const activeBox = selTrade || (this.openPosition ? {
        ...this.openPosition,
        _ei: this._findBarIdx(this.openPosition.entry_time, eIdx - 10),
        _xi: Math.min(srcBars.length - 1, eIdx),
        stop0: this.openPosition.stop,
      } : null);

      if (activeBox && activeBox._xi >= sIdx && activeBox._ei <= eIdx) {
        const x1 = Math.max(padL, xOf(Math.max(sIdx, activeBox._ei)));
        const x2 = Math.min(padL + plotW, xOf(Math.min(eIdx, Math.max(activeBox._ei + 3, activeBox._xi))));
        const yEntry = yOf(activeBox.entry);
        const yStop = Number.isFinite(activeBox.stop0) ? yOf(activeBox.stop0) : yEntry;
        const yTp2 = Number.isFinite(activeBox.tp2) ? yOf(activeBox.tp2) : yEntry;
        ctx.fillStyle = "rgba(16,214,138,.09)";
        ctx.fillRect(x1, Math.min(yEntry, yTp2), Math.max(8, x2 - x1), Math.abs(yTp2 - yEntry));
        ctx.fillStyle = "rgba(255,92,108,.09)";
        ctx.fillRect(x1, Math.min(yEntry, yStop), Math.max(8, x2 - x1), Math.abs(yStop - yEntry));
        for (const [px, col] of [[activeBox.stop0, colSell], [activeBox.tp1, colGold], [activeBox.tp2, colBuy], [activeBox.entry, colCyan]]) {
          if (!Number.isFinite(px)) continue;
          const y = yOf(px);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.15;
          ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
          ctx.restore();
        }
      }

      // Render Price Series (Candles / Hollow / Heikin / Line / Area)
      if (this.chartType === "line" || this.chartType === "area") {
        ctx.save();
        ctx.strokeStyle = colCyan;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        let st = false;
        let firstX = padL, lastX = padL;
        for (let i = sIdx; i <= eIdx; i++) {
          const b = srcBars[i];
          if (!b) continue;
          const x = xOf(i), y = yOf(b.c);
          if (!st) { ctx.moveTo(x, y); firstX = x; st = true; } else ctx.lineTo(x, y);
          lastX = x;
        }
        ctx.stroke();
        if (this.chartType === "area" && st) {
          ctx.lineTo(lastX, mainBot);
          ctx.lineTo(firstX, mainBot);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, mainTop, 0, mainBot);
          grad.addColorStop(0, "rgba(56,189,248,.28)");
          grad.addColorStop(1, "rgba(56,189,248,.01)");
          ctx.fillStyle = grad;
          ctx.fill();
        }
        ctx.restore();
      } else {
        for (let i = sIdx; i <= eIdx; i++) {
          const b = srcBars[i];
          if (!b) continue;
          const x = xOf(i);
          const up = b.c >= b.o;
          const col = up ? colBuy : colSell;
          ctx.strokeStyle = col;
          ctx.fillStyle = col;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, yOf(b.h));
          ctx.lineTo(x, yOf(b.l));
          ctx.stroke();
          const yt = yOf(Math.max(b.o, b.c));
          const yb = yOf(Math.min(b.o, b.c));
          const bh = Math.max(1.5, yb - yt);
          if (this.chartType === "hollow" && up) {
            ctx.fillStyle = colBg;
            ctx.fillRect(x - candleW / 2, yt, candleW, bh);
            ctx.strokeRect(x - candleW / 2, yt, candleW, bh);
          } else {
            ctx.fillRect(x - candleW / 2, yt, candleW, bh);
          }
        }
      }

      // Trade Entry/Exit Markers
      if (this.mappedTrades?.length) {
        for (const tr of this.mappedTrades) {
          if (tr._xi < sIdx - 5 && tr._ei < sIdx - 5) continue;
          if (tr._ei > eIdx + 5 && tr._xi > eIdx + 5) continue;
          const isSel = tr.id === this.selectedTradeId;
          const isLong = tr.side === "LONG";
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = tr.pnl_usd >= 0 ? colBuy : colSell;
          ctx.lineWidth = isSel ? 2.2 : 1.1;
          ctx.beginPath();
          ctx.moveTo(xOf(tr._ei), yOf(tr.entry));
          ctx.lineTo(xOf(tr._xi), yOf(tr.exit));
          ctx.stroke();
          ctx.restore();

          if (tr._ei >= sIdx && tr._ei <= eIdx && srcBars[tr._ei]) {
            const x = xOf(tr._ei);
            const y = isLong ? yOf(srcBars[tr._ei].l) + 12 : yOf(srcBars[tr._ei].h) - 12;
            const sz = isSel ? 7 : 5.5;
            ctx.fillStyle = isLong ? colBuy : colSell;
            ctx.beginPath();
            if (isLong) { ctx.moveTo(x, y - sz); ctx.lineTo(x - sz, y + sz); ctx.lineTo(x + sz, y + sz); }
            else { ctx.moveTo(x, y + sz); ctx.lineTo(x - sz, y - sz); ctx.lineTo(x + sz, y - sz); }
            ctx.closePath(); ctx.fill();
            if (isSel) { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4; ctx.stroke(); }
          }
          if (tr._xi >= sIdx && tr._xi <= eIdx) {
            const x = xOf(tr._xi), y = yOf(tr.exit);
            ctx.fillStyle = tr.pnl_usd >= 0 ? colGold : colSell;
            ctx.beginPath(); ctx.arc(x, y, isSel ? 5 : 3.6, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = colBg; ctx.lineWidth = 1.2; ctx.stroke();
          }
        }
      }

      // Live Price Horizontal Dotted Line
      const lastBar = this.bars[this.bars.length - 1];
      if (lastBar) {
        const yLive = yOf(lastBar.c);
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = lastBar.c >= lastBar.o ? colBuy : colSell;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, yLive); ctx.lineTo(padL + plotW, yLive); ctx.stroke();
        ctx.restore();
      }

      // User Technical Drawings
      const allDrawings = [...this.drawings];
      if (this.pendingDrawing && this.hoverX >= 0) {
        const pt = this._pixelToData(this.hoverX, this.hoverY);
        allDrawings.push({ ...this.pendingDrawing, p2: { t: pt.t, p: pt.p }, _preview: true });
      }
      if (this.rulerPreview) allDrawings.push({ type: "ruler", ...this.rulerPreview, _preview: true });

      this._drawAnnotations(ctx, allDrawings, L, { colGold, colBuy, colSell, colCyan, colMuted });
      ctx.restore(); // unclip main plot

      // Right Price Axis Labels + Selected Trade Pills + Live Price Pill
      ctx.fillStyle = colMuted;
      ctx.font = "10.5px ui-monospace, Consolas, monospace";
      ctx.textAlign = "left";
      for (let k = 0; k <= 5; k++) {
        const py = mainTop + (mainH * k) / 5;
        const pVal = hi - ((hi - lo) * k) / 5;
        ctx.fillText(fmtPx(pVal), padL + plotW + 6, py + 3.5);
      }

      const drawAxisTag = (px, bgCol, txtCol = "#090d14") => {
        if (!Number.isFinite(px)) return;
        const y = yOf(px);
        if (y < mainTop || y > mainBot) return;
        ctx.fillStyle = bgCol;
        ctx.fillRect(padL + plotW + 2, y - 8.5, padR - 4, 17);
        ctx.fillStyle = txtCol;
        ctx.font = "bold 9.5px ui-monospace, Consolas, monospace";
        ctx.textAlign = "left";
        ctx.fillText(fmtPx(px), padL + plotW + 5, y + 3.5);
      };

      if (activeBox) {
        drawAxisTag(activeBox.stop0, colSell);
        drawAxisTag(activeBox.tp1, colGold);
        drawAxisTag(activeBox.tp2, colBuy);
        drawAxisTag(activeBox.entry, colCyan);
      }
      for (const d of this.drawings) {
        if (d.type === "hline") drawAxisTag(d.p, colGold);
      }
      if (lastBar) {
        drawAxisTag(lastBar.c, lastBar.c >= lastBar.o ? colBuy : colSell, "#ffffff");
      }

      // Bottom Time Axis Labels
      ctx.fillStyle = colMuted;
      ctx.font = "10.5px ui-monospace, Consolas, monospace";
      ctx.textAlign = "center";
      for (let i = firstTick; i <= eIdx; i += tickEvery) {
        if (this.bars[i]) ctx.fillText(fmtDateShort(this.bars[i].t), xOf(i), H - 7);
      }

      // Sub-panes (RSI & MACD)
      let nextTop = mainBot + gap;
      if (showRsi) {
        this._drawRsiPane(ctx, L, nextTop, subH, sIdx, eIdx, xOf, { colGrid, colMuted, colGold });
        nextTop += subH + gap;
      }
      if (showMacd) {
        this._drawMacdPane(ctx, L, nextTop, subH, sIdx, eIdx, xOf, candleW, { colGrid, colMuted, colBuy, colSell, colCyan, colGold });
      }

      // Crosshair & Snap Ring
      if (this.hoverX >= padL && this.hoverX <= padL + plotW && this.hoverY >= mainTop && this.hoverY <= H - padB) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = "rgba(245,183,66,.55)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(this.hoverX, mainTop); ctx.lineTo(this.hoverX, H - padB); ctx.stroke();
        if (this.hoverY <= mainBot) {
          ctx.beginPath(); ctx.moveTo(padL, this.hoverY); ctx.lineTo(padL + plotW, this.hoverY); ctx.stroke();
          const hPx = hi - ((this.hoverY - mainTop) / mainH) * (hi - lo);
          drawAxisTag(hPx, colGold);
        }
        ctx.restore();

        if (this.snapPoint) {
          const sx = xOf(this._timeToFloatIdx(this.snapPoint.t)) - (0.5 / this.viewCount) * plotW;
          const sy = yOf(this.snapPoint.p);
          ctx.strokeStyle = colGold;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.stroke();
        }
      }

      // Floating Legend / OHLCV HUD
      const bi = this.hoverIdx >= 0 ? this.hoverIdx : this.bars.length - 1;
      const hb = this.bars[bi];
      if (this.hudEl && hb) {
        const ch = hb.o ? (((hb.c - hb.o) / hb.o) * 100).toFixed(2) : "0.00";
        const rVal = this.ind.rsi[bi];
        const e20 = this.ind.ema20[bi];
        const e200 = this.ind.ema200[bi];
        this.hudEl.textContent =
          `O ${fmtPx(hb.o)}  H ${fmtPx(hb.h)}  L ${fmtPx(hb.l)}  C ${fmtPx(hb.c)} (${Number(ch) >= 0 ? "+" : ""}${ch}%)  |  ` +
          `EMA20 ${fmtPx(e20)}  EMA200 ${fmtPx(e200)}  RSI ${Number.isFinite(rVal) ? rVal.toFixed(1) : "-"}  |  ` +
          `${new Date(hb.t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` +
          (this.autoScale ? "" : "  [مقیاس دستی — دابل‌کلیک محور قیمت برای Auto]");
      }
    }

    _drawRsiPane(ctx, L, top, h, sIdx, eIdx, xOf, cols) {
      ctx.strokeStyle = cols.colGrid;
      ctx.strokeRect(L.padL, top, L.plotW, h);
      const yR = (v) => top + (1 - v / 100) * h;
      ctx.fillStyle = "rgba(245,183,66,.05)";
      ctx.fillRect(L.padL, yR(70), L.plotW, yR(30) - yR(70));
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = "rgba(143,157,179,.35)";
      for (const lvl of [30, 50, 70]) {
        ctx.beginPath(); ctx.moveTo(L.padL, yR(lvl)); ctx.lineTo(L.padL + L.plotW, yR(lvl)); ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = cols.colGold;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      let st = false, lastRsi = NaN;
      for (let i = sIdx; i <= eIdx; i++) {
        const r = this.ind.rsi[i];
        if (!Number.isFinite(r)) { st = false; continue; }
        lastRsi = r;
        const x = xOf(i), y = yR(r);
        if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = cols.colMuted;
      ctx.font = "10px ui-monospace, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.fillText(`RSI(14) ${Number.isFinite(lastRsi) ? lastRsi.toFixed(1) : ""}`, L.padL + 5, top + 12);
    }

    _drawMacdPane(ctx, L, top, h, sIdx, eIdx, xOf, candleW, cols) {
      ctx.strokeStyle = cols.colGrid;
      ctx.strokeRect(L.padL, top, L.plotW, h);
      let mx = 1e-6;
      for (let i = sIdx; i <= eIdx; i++) {
        const a = Math.abs(this.ind.macd.line[i] || 0);
        const b = Math.abs(this.ind.macd.sig[i] || 0);
        const c = Math.abs(this.ind.macd.hist[i] || 0);
        mx = Math.max(mx, a, b, c);
      }
      const yM = (v) => top + h / 2 - (v / (mx * 1.15)) * (h / 2);
      const yZero = yM(0);
      ctx.strokeStyle = "rgba(143,157,179,.28)";
      ctx.beginPath(); ctx.moveTo(L.padL, yZero); ctx.lineTo(L.padL + L.plotW, yZero); ctx.stroke();

      for (let i = sIdx; i <= eIdx; i++) {
        const hv = this.ind.macd.hist[i];
        if (!Number.isFinite(hv)) continue;
        const x = xOf(i), y = yM(hv);
        ctx.fillStyle = hv >= 0 ? "rgba(16,214,138,.55)" : "rgba(255,92,108,.55)";
        ctx.fillRect(x - candleW / 2, Math.min(y, yZero), candleW, Math.max(1, Math.abs(y - yZero)));
      }
      for (const [arr, col] of [[this.ind.macd.line, cols.colCyan], [this.ind.macd.sig, cols.colGold]]) {
        ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath();
        let st = false;
        for (let i = sIdx; i <= eIdx; i++) {
          const v = arr[i];
          if (!Number.isFinite(v)) { st = false; continue; }
          if (!st) { ctx.moveTo(xOf(i), yM(v)); st = true; } else ctx.lineTo(xOf(i), yM(v));
        }
        ctx.stroke();
      }
      ctx.fillStyle = cols.colMuted;
      ctx.font = "10px ui-monospace, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.fillText("MACD(12,26,9)", L.padL + 5, top + 12);
    }

    _drawAnnotations(ctx, list, L, cols) {
      const handle = (x, y, sel) => {
        ctx.fillStyle = sel ? "#ffffff" : cols.colGold;
        ctx.strokeStyle = "#090d14";
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(x, y, sel ? 4.8 : 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      };

      for (const d of list) {
        const isSel = d.id && d.id === this.selectedDrawingId;
        if (d.type === "hline") {
          const y = this._yOf(d.p, L);
          ctx.save();
          ctx.strokeStyle = isSel ? "#ffffff" : cols.colGold;
          ctx.lineWidth = isSel ? 2 : 1.4;
          ctx.setLineDash([6, 4]);
          ctx.beginPath(); ctx.moveTo(L.padL, y); ctx.lineTo(L.padL + L.plotW, y); ctx.stroke();
          ctx.restore();
          continue;
        }
        if (!d.p1) continue;
        const x1 = this._xOfFloat(this._timeToFloatIdx(d.p1.t), L);
        const y1 = this._yOf(d.p1.p, L);

        if (d.type === "text") {
          ctx.save();
          ctx.font = "bold 12px Vazirmatn, sans-serif";
          const tw = Math.max(40, ctx.measureText(d.text || "").width + 16);
          ctx.fillStyle = "rgba(245,183,66,.92)";
          ctx.fillRect(x1 - 4, y1 - 22, tw, 22);
          ctx.fillStyle = "#090d14";
          ctx.textAlign = "left";
          ctx.fillText(d.text || "", x1 + 4, y1 - 7);
          ctx.restore();
          handle(x1, y1, isSel);
          continue;
        }

        if (d.type === "long_pos" || d.type === "short_pos") {
          const x2 = this._xOfFloat(this._timeToFloatIdx(d.endT || (d.p1.t + this._barStepSec() * 14)), L);
          const ySl = this._yOf(d.sl, L), yTp = this._yOf(d.tp, L);
          const bw = Math.max(40, Math.abs(x2 - x1)), bx = Math.min(x1, x2);
          ctx.fillStyle = "rgba(16,214,138,.18)";
          ctx.fillRect(bx, Math.min(y1, yTp), bw, Math.abs(yTp - y1));
          ctx.fillStyle = "rgba(255,92,108,.18)";
          ctx.fillRect(bx, Math.min(y1, ySl), bw, Math.abs(ySl - y1));
          ctx.strokeStyle = cols.colCyan;
          ctx.beginPath(); ctx.moveTo(bx, y1); ctx.lineTo(bx + bw, y1); ctx.stroke();
          const risk = Math.abs(d.p1.p - d.sl);
          const rew = Math.abs(d.tp - d.p1.p);
          const rr = risk > 0 ? (rew / risk).toFixed(2) : "-";
          const tpPct = d.p1.p ? ((rew / d.p1.p) * 100).toFixed(2) : "0";
          const slPct = d.p1.p ? ((risk / d.p1.p) * 100).toFixed(2) : "0";
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 10.5px ui-monospace, Consolas, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`R:R ${rr} | TP +${tpPct}% | SL -${slPct}%`, bx + 5, y1 - 4);
          handle(x1, y1, isSel); handle(bx + bw / 2, yTp, isSel); handle(bx + bw / 2, ySl, isSel);
          continue;
        }

        if (!d.p2) continue;
        const x2 = this._xOfFloat(this._timeToFloatIdx(d.p2.t), L);
        const y2 = this._yOf(d.p2.p, L);

        if (d.type === "trend" || d.type === "ray") {
          ctx.strokeStyle = isSel ? "#ffffff" : cols.colGold;
          ctx.lineWidth = isSel ? 2.2 : 1.7;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          if (d.type === "ray" && Math.abs(x2 - x1) > 1) {
            const slope = (y2 - y1) / (x2 - x1);
            const ex = x2 > x1 ? L.padL + L.plotW : L.padL;
            ctx.lineTo(ex, y1 + slope * (ex - x1));
          } else {
            ctx.lineTo(x2, y2);
          }
          ctx.stroke();
          if (!d._preview) { handle(x1, y1, isSel); handle(x2, y2, isSel); }
        } else if (d.type === "box") {
          ctx.fillStyle = "rgba(56,189,248,.14)";
          ctx.strokeStyle = isSel ? "#ffffff" : cols.colCyan;
          ctx.lineWidth = 1.3;
          ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          if (!d._preview) { handle(x1, y1, isSel); handle(x2, y2, isSel); }
        } else if (d.type === "fib") {
          const lvls = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
          const lx = Math.min(x1, x2), rx = Math.max(x1, x2, Math.min(L.padL + L.plotW, Math.max(x1, x2) + 80));
          for (let li = 0; li < lvls.length; li++) {
            const f = lvls[li];
            const px = d.p2.p + (d.p1.p - d.p2.p) * f;
            const y = this._yOf(px, L);
            ctx.strokeStyle = f === 0.5 || f === 0.618 ? cols.colGold : "rgba(143,157,179,.65)";
            ctx.lineWidth = f === 0.618 ? 1.5 : 1;
            ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(rx, y); ctx.stroke();
            ctx.fillStyle = cols.colGold;
            ctx.font = "10px ui-monospace, Consolas, monospace";
            ctx.textAlign = "left";
            ctx.fillText(`${(f * 100).toFixed(1)}% (${fmtPx(px)})`, lx + 4, y - 3);
          }
          if (!d._preview) { handle(x1, y1, isSel); handle(x2, y2, isSel); }
        } else if (d.type === "ruler") {
          const bx = Math.min(x1, x2), by = Math.min(y1, y2);
          const bw = Math.abs(x2 - x1), bh = Math.abs(y2 - y1);
          const dp = d.p2.p - d.p1.p;
          const pct = d.p1.p ? ((dp / d.p1.p) * 100).toFixed(2) : "0.00";
          const barsDiff = Math.round(Math.abs(this._timeToFloatIdx(d.p2.t) - this._timeToFloatIdx(d.p1.t)));
          ctx.fillStyle = dp >= 0 ? "rgba(16,214,138,.18)" : "rgba(255,92,108,.18)";
          ctx.strokeStyle = dp >= 0 ? cols.colBuy : cols.colSell;
          ctx.lineWidth = 1.3;
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeRect(bx, by, bw, bh);
          const label = `${dp >= 0 ? "+" : ""}${fmtPx(dp)} (${Number(pct) >= 0 ? "+" : ""}${pct}%) | ${barsDiff} bars`;
          ctx.font = "bold 11px ui-monospace, Consolas, monospace";
          const lw = ctx.measureText(label).width + 12;
          ctx.fillStyle = dp >= 0 ? cols.colBuy : cols.colSell;
          ctx.fillRect(bx, Math.max(L.mainTop, by - 22), lw, 19);
          ctx.fillStyle = "#090d14";
          ctx.textAlign = "left";
          ctx.fillText(label, bx + 6, Math.max(L.mainTop + 13, by - 9));
        }
      }
    }
  }

  window.AiTraderChart = FinancialChart;
})();
