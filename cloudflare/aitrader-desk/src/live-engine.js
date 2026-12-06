// Live Paper Execution Engine for user-created strategies (runs on Cron or manual Step).
// Plus preserves the legacy global Watchdog for sobhansbp/Trade-.

import { fetchMarketBars, TF_SECONDS } from "./market.js";
import { computeIndicators, computeStopDist, evaluateSignalAt } from "./strategy-engine.js";

function stepOpenPosition(run, b, ind, j, risk) {
  const pos = run.position;
  if (!pos) return null;
  const spreadFrac = (Number(risk.spread_bps) || 0.9) / 10000;
  const slipFrac = (Number(risk.slippage_bps) || 0.25) / 10000;
  const partAtR = Number(risk.partial_at_r) || 1.0;
  const partFrac = Math.max(0, Math.min(0.9, (Number(risk.partial_pct) ?? 50) / 100));
  const moveBe = risk.move_sl_be !== false;
  const trailAtr = Math.max(0, Number(risk.trailing_atr) || 0);
  const timeStop = Math.max(2, Math.min(500, Number(risk.time_stop_bars) || 72));

  pos.bars_held = (pos.bars_held || 0) + 1;
  const side = pos.side === "LONG" ? 1 : -1;
  const costUnit = pos.entry * (spreadFrac / 2 + slipFrac);

  let exitPx = null, reason = null, noteFa = "";
  if ((side > 0 && b.l <= pos.stop) || (side < 0 && b.h >= pos.stop)) {
    exitPx = pos.stop - side * (pos.entry * slipFrac);
    reason = pos.partial && moveBe ? "breakeven" : "stop";
    noteFa = reason === "breakeven"
      ? "بخش اول با سود بسته شده بود و استاپ روی سر‌به‌سر فعال شد."
      : `برخورد قیمت زنده با حد ضرر (${pos.stop}).`;
  } else if ((side > 0 && b.h >= pos.tp2) || (side < 0 && b.l <= pos.tp2)) {
    exitPx = pos.tp2;
    reason = "target";
    noteFa = `قیمت به تارگت نهایی (${pos.tp2}) رسید.`;
  } else {
    if (!pos.partial && partFrac > 0 && ((side > 0 && b.h >= pos.tp1) || (side < 0 && b.l <= pos.tp1))) {
      pos.realized_r = (pos.realized_r || 0) + partFrac * partAtR;
      pos.rem_frac = (pos.rem_frac ?? 1) - partFrac;
      pos.partial = true;
      if (moveBe) pos.stop = pos.entry + side * costUnit;
      run.alerts.unshift({ ts: new Date(b.t * 1000).toISOString(), text: `${run.symbol} TP1 تاچ شد (۵۰٪ ذخیره + استاپ سر‌به‌سر)` });
    }
    if (trailAtr > 0 && ind.atr14[j]) {
      const cand = b.c - side * trailAtr * ind.atr14[j];
      if (side > 0 && cand > pos.stop && b.c > pos.entry) pos.stop = cand;
      if (side < 0 && cand < pos.stop && b.c < pos.entry) pos.stop = cand;
    }
    if (pos.bars_held >= timeStop) {
      exitPx = b.c - side * (pos.entry * spreadFrac / 2);
      reason = "time";
      noteFa = `توقف زمانی پس از ${timeStop} کندل.`;
    }
  }

  if (exitPx !== null) {
    const rMult = (pos.realized_r || 0) + (pos.rem_frac ?? 1) * side * (exitPx - pos.entry) / pos.stop_dist;
    const pnlUsd = pos.risk_usd * rMult;
    run.equity = Number((run.equity + pnlUsd).toFixed(2));
    run.peak = Math.max(run.peak, run.equity);
    const closed = {
      ...pos,
      exit_time: new Date(b.t * 1000).toISOString(),
      exit: exitPx,
      pnl_usd: Number(pnlUsd.toFixed(2)),
      r_multiple: Number(rMult.toFixed(2)),
      reason_exit: reason,
      exit_reason_fa: noteFa,
      equity_after: run.equity,
    };
    run.trades.push(closed);
    run.alerts.unshift({
      ts: closed.exit_time,
      text: `بسته‌شدن ${pos.side} ${run.symbol} (${reason}): ${pnlUsd >= 0 ? "+" : ""}$${pnlUsd.toFixed(2)} (${rMult >= 0 ? "+" : ""}${rMult.toFixed(2)}R)`,
    });
    run.position = null;
    return closed;
  }
  return null;
}

export async function processLiveRun(env, row) {
  const spec = JSON.parse(row.spec_json);
  const params = JSON.parse(row.params_json || "{}");
  const risk = { ...(spec.risk || {}), ...(params.risk || {}) };
  const tf = row.timeframe || spec.timeframe || "1h";
  const barSec = TF_SECONDS[tf] || 3600;

  if (row.ends_at && Date.now() >= Date.parse(row.ends_at)) {
    await env.DB.prepare("UPDATE live_runs SET status = 'stopped', last_checked_at = ?1 WHERE id = ?2")
      .bind(new Date().toISOString(), row.id).run();
    return { updated: true, status: "stopped" };
  }

  const mkt = await fetchMarketBars(row.symbol, tf, { closedOnly: true });
  const bars = mkt.bars;
  if (bars.length < 30) return { updated: false, reason: "کمبود داده" };

  const run = {
    id: row.id, symbol: row.symbol, equity: row.equity, peak: row.peak,
    position: row.position_json ? JSON.parse(row.position_json) : null,
    trades: JSON.parse(row.trades_json || "[]"),
    equity_history: JSON.parse(row.equity_history_json || "[]"),
    alerts: JSON.parse(row.alerts_json || "[]"),
    last_bar_ts: row.last_bar_ts || 0,
  };

  const ind = computeIndicators(bars);
  const startJ = run.last_bar_ts > 0
    ? Math.max(20, bars.findIndex((b) => b.t > run.last_bar_ts))
    : Math.max(20, bars.length - 1);

  if (startJ >= 20 && startJ < bars.length) {
    for (let j = startJ; j < bars.length; j++) {
      const b = bars[j];
      if (run.position) stepOpenPosition(run, b, ind, j, risk);
      if (!run.position && j === bars.length - 1) {
        // Only evaluate fresh signal on the latest completed candle
        const dd = 1 - run.equity / run.peak;
        const ddHa = (Number(risk.dd_halt_pct) || 12) / 100;
        const ddTh = (Number(risk.dd_throttle_pct) || 6) / 100;
        if (dd < ddHa) {
          const sig = evaluateSignalAt(ind, bars, spec, j);
          if (sig.side !== 0) {
            const rf = (Math.max(0.0005, (Number(risk.risk_per_trade_pct) || 0.5) / 100)) * (dd >= ddTh ? 0.5 : 1);
            const stopDist = computeStopDist(ind, j, sig.side, risk);
            const spreadFrac = (Number(risk.spread_bps) || 0.9) / 10000;
            const slipFrac = (Number(risk.slippage_bps) || 0.25) / 10000;
            const entry = b.c + sig.side * b.c * (spreadFrac / 2 + slipFrac);
            const rr = Number(risk.take_profit_rr) || 2.5;
            const partR = Number(risk.partial_at_r) || 1.0;
            run.position = {
              id: `lv_${Date.now()}`,
              side: sig.side > 0 ? "LONG" : "SHORT",
              entry_time: new Date(b.t * 1000).toISOString(),
              entry: Number(entry.toFixed(mkt.instrument.digits)),
              stop: Number((entry - sig.side * stopDist).toFixed(mkt.instrument.digits)),
              stop0: Number((entry - sig.side * stopDist).toFixed(mkt.instrument.digits)),
              stop_dist: stopDist,
              tp1: Number((entry + sig.side * partR * stopDist).toFixed(mkt.instrument.digits)),
              tp2: Number((entry + sig.side * rr * stopDist).toFixed(mkt.instrument.digits)),
              risk_usd: Number((run.equity * rf).toFixed(2)),
              realized_r: 0,
              rem_frac: 1.0,
              partial: false,
              bars_held: 0,
              entry_reasons_fa: sig.reasons,
            };
            run.alerts.unshift({
              ts: run.position.entry_time,
              text: `باز شدن ${run.position.side} ${run.symbol} @ ${run.position.entry} (ریسک $${run.position.risk_usd})`,
            });
          }
        }
      }
      run.last_bar_ts = Math.max(run.last_bar_ts, b.t);
    }
    const lastB = bars[bars.length - 1];
    const mtm = run.position
      ? ((run.position.side === "LONG" ? 1 : -1) * (lastB.c - run.position.entry) / run.position.stop_dist) * (run.position.rem_frac ?? 1) * run.position.risk_usd
      : 0;
    run.equity_history.push({ t: lastB.t, eq: Number((run.equity + mtm).toFixed(2)) });
    run.equity_history = run.equity_history.slice(-400);
    run.alerts = run.alerts.slice(0, 60);
    run.trades = run.trades.slice(-150);
  }

  await env.DB.prepare(
    `UPDATE live_runs SET equity=?1, peak=?2, position_json=?3, trades_json=?4, equity_history_json=?5,
     alerts_json=?6, last_bar_ts=?7, last_checked_at=?8 WHERE id=?9`
  ).bind(
    run.equity, run.peak, run.position ? JSON.stringify(run.position) : null,
    JSON.stringify(run.trades), JSON.stringify(run.equity_history), JSON.stringify(run.alerts),
    run.last_bar_ts, new Date().toISOString(), run.id
  ).run();

  return { updated: true, equity: run.equity, position: run.position, trades: run.trades.length };
}

export async function runAllActiveLiveRuns(env) {
  if (!env.DB) return;
  const rows = await env.DB.prepare("SELECT * FROM live_runs WHERE status = 'running' LIMIT 25").all();
  for (const r of rows.results || []) {
    try { await processLiveRun(env, r); } catch { /* isolate per-user error */ }
  }
}
