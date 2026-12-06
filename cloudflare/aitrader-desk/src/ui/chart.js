// Custom High-DPI Interactive Financial Chart Engine (Zero External CDN).
// Supports Candlesticks, EMA20/50/200, Bollinger Bands, Volume, RSI(14),
// Wheel Zoom, Drag Pan, Crosshair HUD, Trade Entry/Exit Markers, SL/TP1/TP2 Boxes & Focus-on-Trade.

function initAiTraderChart() {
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
    const lo = new Array(close.length).fill(NaN);
    for (let i = p - 1; i < close.length; i++) {
      let s = 0;
      for (let j = i - p + 1; j <= i; j++) s += close[j];
      const m = s / p;
      let v = 0;
      for (let j = i - p + 1; j <= i; j++) v += (close[j] - m) ** 2;
      const sd = Math.sqrt(v / p);
      up[i] = m + mult * sd;
      lo[i] = m - mult * sd;
    }
    return { up, lo };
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
    constructor(canvas, hudEl, onTradeSelect) {
      this.canvas = canvas;
      this.hudEl = hudEl;
      this.onTradeSelect = onTradeSelect;
      this.bars = [];
      this.ind = {};
      this.trades = [];
      this.openPosition = null;
      this.selectedTradeId = null;
      this.overlays = { ema20: true, ema50: true, ema200: true, bb: false, rsi: true };
      this.viewStart = 0;
      this.viewCount = 120;
      this.hoverIdx = -1;
      this.hoverY = -1;
      this.dragging = false;
      this.dragX = 0;
      this.dragStartIdx = 0;
      this._bindEvents();
    }

    setData({ bars, trades, openPosition, selectedTradeId, keepViewport }) {
      const prevLen = this.bars.length;
      this.bars = Array.isArray(bars) ? bars : [];
      this.trades = Array.isArray(trades) ? trades : [];
      this.openPosition = openPosition || null;
      if (selectedTradeId !== undefined) this.selectedTradeId = selectedTradeId;

      const close = this.bars.map((b) => b.c);
      this.ind = {
        ema20: calcEma(close, 20),
        ema50: calcEma(close, 50),
        ema200: calcEma(close, 200),
        bb: calcBB(close, 20, 2),
        rsi: calcRsi(close, 14),
      };

      // Map trade ISO times to nearest bar index
      this.mappedTrades = this.trades.map((tr) => {
        const ei = this._findBarIdx(tr.entry_time, tr.entry_idx);
        const xi = this._findBarIdx(tr.exit_time, tr.exit_idx);
        return { ...tr, _ei: ei, _xi: xi };
      });

      if (!keepViewport || prevLen === 0) {
        this.viewCount = Math.min(Math.max(40, Math.min(130, this.bars.length || 80)), this.bars.length || 80);
        this.viewStart = Math.max(0, this.bars.length - this.viewCount);
      } else {
        this.viewStart = Math.max(0, Math.min(this.viewStart, Math.max(0, this.bars.length - this.viewCount)));
      }
      this.draw();
    }

    setOverlays(ov) {
      this.overlays = { ...this.overlays, ...ov };
      this.draw();
    }

    focusTrade(trade) {
      if (!trade || !this.bars.length) return;
      this.selectedTradeId = trade.id || null;
      const ei = this._findBarIdx(trade.entry_time, trade.entry_idx);
      const xi = this._findBarIdx(trade.exit_time, trade.exit_idx);
      const span = Math.max(12, xi - ei);
      const pad = Math.max(16, Math.round(span * 0.6));
      this.viewCount = Math.min(this.bars.length, Math.max(42, span + pad * 2));
      this.viewStart = Math.max(0, Math.min(this.bars.length - this.viewCount, ei - pad));
      this.draw();
    }

    resetZoom() {
      if (!this.bars.length) return;
      this.viewCount = Math.min(this.bars.length, 130);
      this.viewStart = Math.max(0, this.bars.length - this.viewCount);
      this.draw();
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

    _bindEvents() {
      const c = this.canvas;
      c.addEventListener("wheel", (e) => {
        if (!this.bars.length) return;
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.15 : 0.87;
        const oldCount = this.viewCount;
        const newCount = Math.max(20, Math.min(this.bars.length, Math.round(oldCount * factor)));
        const rect = c.getBoundingClientRect();
        const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width - 66)));
        const anchor = this.viewStart + oldCount * rel;
        this.viewCount = newCount;
        this.viewStart = Math.max(0, Math.min(this.bars.length - newCount, Math.round(anchor - newCount * rel)));
        this.draw();
      }, { passive: false });

      c.addEventListener("mousedown", (e) => {
        this.dragging = true;
        this.dragX = e.clientX;
        this.dragStartIdx = this.viewStart;
      });
      window.addEventListener("mouseup", () => { this.dragging = false; });
      c.addEventListener("mousemove", (e) => {
        const rect = c.getBoundingClientRect();
        const plotW = Math.max(50, rect.width - 66);
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        if (this.dragging && this.bars.length) {
          const dx = e.clientX - this.dragX;
          const shiftBars = Math.round((dx / plotW) * this.viewCount);
          this.viewStart = Math.max(0, Math.min(this.bars.length - this.viewCount, this.dragStartIdx - shiftBars));
        }
        const rel = Math.max(0, Math.min(0.999, mx / plotW));
        this.hoverIdx = Math.min(this.bars.length - 1, Math.max(0, Math.floor(this.viewStart + rel * this.viewCount)));
        this.hoverY = my;
        this.draw();
      });
      c.addEventListener("mouseleave", () => {
        this.hoverIdx = -1;
        this.hoverY = -1;
        this.draw();
      });
      c.addEventListener("click", (e) => {
        if (!this.mappedTrades?.length || !this.onTradeSelect) return;
        const rect = c.getBoundingClientRect();
        const plotW = Math.max(50, rect.width - 66);
        const rel = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / plotW));
        const idx = Math.floor(this.viewStart + rel * this.viewCount);
        const hit = this.mappedTrades.find((tr) => Math.abs(tr._ei - idx) <= 2 || Math.abs(tr._xi - idx) <= 2);
        if (hit) this.onTradeSelect(hit);
      });
      if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(() => this.draw()).observe(c.parentElement || c);
      }
    }

    draw() {
      const c = this.canvas;
      const parent = c.parentElement;
      if (!parent) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(320, parent.clientWidth);
      const H = Math.max(240, parent.clientHeight);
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

      const showRsi = Boolean(this.overlays.rsi);
      const padL = 8, padR = 64, padT = 36, padB = 24;
      const plotW = W - padL - padR;
      const totalH = H - padT - padB;
      const rsiH = showRsi ? Math.round(totalH * 0.22) : 0;
      const gap = showRsi ? 10 : 0;
      const mainH = totalH - rsiH - gap;
      const mainTop = padT;
      const mainBot = mainTop + mainH;
      const rsiTop = mainBot + gap;

      const sIdx = Math.max(0, Math.min(this.viewStart, this.bars.length - 1));
      const eIdx = Math.min(this.bars.length - 1, sIdx + this.viewCount - 1);
      const visN = Math.max(1, eIdx - sIdx + 1);
      const stepX = plotW / visN;
      const candleW = Math.max(1.5, Math.min(14, stepX * 0.68));
      const xOf = (idx) => padL + (idx - sIdx + 0.5) * stepX;

      let lo = Infinity, hi = -Infinity, maxVol = 0;
      for (let i = sIdx; i <= eIdx; i++) {
        const b = this.bars[i];
        lo = Math.min(lo, b.l);
        hi = Math.max(hi, b.h);
        if (b.v > maxVol) maxVol = b.v;
        if (this.overlays.bb && Number.isFinite(this.ind.bb.up[i])) {
          hi = Math.max(hi, this.ind.bb.up[i]);
          lo = Math.min(lo, this.ind.bb.lo[i]);
        }
      }
      // Ensure selected trade / open position levels fit neatly if nearby
      const selTrade = this.mappedTrades?.find((t) => t.id === this.selectedTradeId) || null;
      if (selTrade && selTrade._xi >= sIdx && selTrade._ei <= eIdx) {
        if (Number.isFinite(selTrade.stop0)) { lo = Math.min(lo, selTrade.stop0); hi = Math.max(hi, selTrade.stop0); }
        if (Number.isFinite(selTrade.tp2)) { lo = Math.min(lo, selTrade.tp2); hi = Math.max(hi, selTrade.tp2); }
      }
      const span = Math.max(1e-6, hi - lo);
      lo -= span * 0.08;
      hi += span * 0.08;
      const yOf = (px) => mainTop + (1 - (px - lo) / (hi - lo)) * mainH;

      // Grid & Price Axis
      ctx.strokeStyle = colGrid;
      ctx.lineWidth = 1;
      ctx.font = "10.5px ui-monospace, Consolas, monospace";
      ctx.fillStyle = colMuted;
      ctx.textAlign = "left";
      for (let k = 0; k <= 4; k++) {
        const py = mainTop + (mainH * k) / 4;
        const pVal = hi - ((hi - lo) * k) / 4;
        ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + plotW, py); ctx.stroke();
        ctx.fillText(fmtPx(pVal), padL + plotW + 5, py + 3.5);
      }

      // Time ticks
      const tickEvery = Math.max(4, Math.floor(visN / 6));
      ctx.textAlign = "center";
      for (let i = sIdx; i <= eIdx; i += tickEvery) {
        const x = xOf(i);
        ctx.beginPath(); ctx.moveTo(x, mainTop); ctx.lineTo(x, H - padB); ctx.stroke();
        ctx.fillText(fmtDateShort(this.bars[i].t), x, H - 7);
      }

      // Volume bars inside bottom 16% of main panel
      if (maxVol > 0) {
        for (let i = sIdx; i <= eIdx; i++) {
          const b = this.bars[i];
          const vh = (b.v / maxVol) * (mainH * 0.16);
          const x = xOf(i);
          ctx.fillStyle = b.c >= b.o ? "rgba(16,214,138,.16)" : "rgba(255,92,108,.16)";
          ctx.fillRect(x - candleW / 2, mainBot - vh, candleW, vh);
        }
      }

      // Highlight box for Selected Trade SL/TP zones
      const activeBox = selTrade || (this.openPosition ? {
        ...this.openPosition,
        _ei: this._findBarIdx(this.openPosition.entry_time, eIdx - 12),
        _xi: eIdx,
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

        const drawLvl = (px, color, label) => {
          if (!Number.isFinite(px)) return;
          const y = yOf(px);
          if (y < mainTop || y > mainBot) return;
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
          ctx.restore();
          ctx.fillStyle = color;
          ctx.fillRect(padL + plotW + 2, y - 8, padR - 4, 16);
          ctx.fillStyle = "#090d14";
          ctx.font = "bold 9.5px ui-monospace, Consolas, monospace";
          ctx.textAlign = "left";
          ctx.fillText(fmtPx(px), padL + plotW + 5, y + 3);
        };
        drawLvl(activeBox.stop0, colSell, "SL");
        drawLvl(activeBox.tp1, colGold, "TP1");
        drawLvl(activeBox.tp2, colBuy, "TP2");
        drawLvl(activeBox.entry, colCyan, "ENTRY");
      }

      // Overlay Lines
      const drawSeries = (arr, color, width = 1.25) => {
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
      };
      if (this.overlays.bb) {
        drawSeries(this.ind.bb.up, "rgba(143,157,179,.45)", 1);
        drawSeries(this.ind.bb.lo, "rgba(143,157,179,.45)", 1);
      }
      if (this.overlays.ema200) drawSeries(this.ind.ema200, "#a855f7", 1.5);
      if (this.overlays.ema50) drawSeries(this.ind.ema50, colGold, 1.3);
      if (this.overlays.ema20) drawSeries(this.ind.ema20, colCyan, 1.25);

      // Candlesticks
      for (let i = sIdx; i <= eIdx; i++) {
        const b = this.bars[i];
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
        ctx.fillRect(x - candleW / 2, yt, candleW, Math.max(1.5, yb - yt));
      }

      // Trade Entry & Exit Markers + Dashed Connectors
      if (this.mappedTrades?.length) {
        for (const tr of this.mappedTrades) {
          if (tr._xi < sIdx && tr._ei < sIdx) continue;
          if (tr._ei > eIdx && tr._xi > eIdx) continue;
          const isSel = tr.id === this.selectedTradeId;
          const isLong = tr.side === "LONG";

          // Connector line
          if (tr._ei >= sIdx - 10 && tr._xi <= eIdx + 10) {
            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = tr.pnl_usd >= 0 ? colBuy : colSell;
            ctx.lineWidth = isSel ? 2.2 : 1.1;
            ctx.beginPath();
            ctx.moveTo(xOf(tr._ei), yOf(tr.entry));
            ctx.lineTo(xOf(tr._xi), yOf(tr.exit));
            ctx.stroke();
            ctx.restore();
          }

          // Entry triangle
          if (tr._ei >= sIdx && tr._ei <= eIdx) {
            const x = xOf(tr._ei);
            const y = isLong ? yOf(this.bars[tr._ei].l) + 12 : yOf(this.bars[tr._ei].h) - 12;
            const sz = isSel ? 7 : 5.5;
            ctx.fillStyle = isLong ? colBuy : colSell;
            ctx.beginPath();
            if (isLong) {
              ctx.moveTo(x, y - sz); ctx.lineTo(x - sz, y + sz); ctx.lineTo(x + sz, y + sz);
            } else {
              ctx.moveTo(x, y + sz); ctx.lineTo(x - sz, y - sz); ctx.lineTo(x + sz, y - sz);
            }
            ctx.closePath();
            ctx.fill();
            if (isSel) {
              ctx.strokeStyle = "#ffffff";
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
          }

          // Exit diamond/circle
          if (tr._xi >= sIdx && tr._xi <= eIdx) {
            const x = xOf(tr._xi);
            const y = yOf(tr.exit);
            ctx.fillStyle = tr.pnl_usd >= 0 ? colGold : colSell;
            ctx.beginPath();
            ctx.arc(x, y, isSel ? 5.2 : 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = colBg;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }
      }

      // RSI Sub-pane
      if (showRsi) {
        ctx.strokeStyle = colGrid;
        ctx.strokeRect(padL, rsiTop, plotW, rsiH);
        const yRsi = (v) => rsiTop + (1 - v / 100) * rsiH;
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = "rgba(143,157,179,.35)";
        for (const lvl of [30, 70]) {
          ctx.beginPath(); ctx.moveTo(padL, yRsi(lvl)); ctx.lineTo(padL + plotW, yRsi(lvl)); ctx.stroke();
        }
        ctx.restore();
        ctx.strokeStyle = colGold;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        let st = false;
        for (let i = sIdx; i <= eIdx; i++) {
          const r = this.ind.rsi[i];
          if (!Number.isFinite(r)) { st = false; continue; }
          const x = xOf(i), y = yRsi(r);
          if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = colMuted;
        ctx.font = "10px ui-monospace, Consolas, monospace";
        ctx.textAlign = "left";
        ctx.fillText("RSI(14)", padL + 4, rsiTop + 11);
      }

      // Crosshair & HUD
      const barIdx = this.hoverIdx >= 0 ? this.hoverIdx : this.bars.length - 1;
      const hb = this.bars[barIdx];
      if (this.hoverIdx >= sIdx && this.hoverIdx <= eIdx) {
        const cx = xOf(this.hoverIdx);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = "rgba(245,183,66,.5)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, mainTop); ctx.lineTo(cx, H - padB); ctx.stroke();
        if (this.hoverY >= mainTop && this.hoverY <= mainBot) {
          ctx.beginPath(); ctx.moveTo(padL, this.hoverY); ctx.lineTo(padL + plotW, this.hoverY); ctx.stroke();
          const hPx = hi - ((this.hoverY - mainTop) / mainH) * (hi - lo);
          ctx.fillStyle = colGold;
          ctx.fillRect(padL + plotW + 2, this.hoverY - 8, padR - 4, 16);
          ctx.fillStyle = "#090d14";
          ctx.font = "bold 10px ui-monospace, Consolas, monospace";
          ctx.fillText(fmtPx(hPx), padL + plotW + 5, this.hoverY + 3.5);
        }
        ctx.restore();
      }

      if (this.hudEl && hb) {
        const rsiVal = this.ind.rsi[barIdx];
        const e20 = this.ind.ema20[barIdx];
        const e200 = this.ind.ema200[barIdx];
        this.hudEl.textContent =
          `O ${fmtPx(hb.o)}  H ${fmtPx(hb.h)}  L ${fmtPx(hb.l)}  C ${fmtPx(hb.c)}  |  ` +
          `EMA20 ${fmtPx(e20)}  EMA200 ${fmtPx(e200)}  RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : "-"}  |  ` +
          `${new Date(hb.t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
      }
    }
  }

  window.AiTraderChart = FinancialChart;
}

export const CHART_JS = `(${initAiTraderChart.toString()})();`;
