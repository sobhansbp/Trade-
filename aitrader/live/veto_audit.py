"""Empirical accountability for AI Desk vetoes (`decision != ai_decision`).

Evaluates past signals where the quant engine proposed LONG or SHORT and the LLM
desk vetoed to WAIT, replaying subsequent completed H1 bars through the exact
``simulate_trade`` risk engine to measure whether vetoes actually saved R or missed
profitable trades.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from ..config import DEFAULT_CONFIG, INSTRUMENTS, JOURNAL_DIR, StrategyConfig
from ..risk.manager import simulate_trade

SIGNALS_PATH = JOURNAL_DIR / "signals.csv"
VETO_PATH = JOURNAL_DIR / "veto_audit.json"


def evaluate_vetoes(
    bars_by_symbol: dict[str, pd.DataFrame],
    signals_path: Path = SIGNALS_PATH,
    cfg: StrategyConfig = DEFAULT_CONFIG,
) -> dict:
    """Replay settled AI vetoes against realized H1 bars."""
    empty = {
        "total_vetoes": 0, "settled": 0, "saved_losses": 0,
        "missed_wins": 0, "net_r_saved": 0.0, "accuracy": None, "items": [],
    }
    if not signals_path.exists():
        return empty
    try:
        df = pd.read_csv(signals_path)
    except Exception:
        return empty
    if df.empty or "ai_decision" not in df.columns:
        return empty

    vetoes = df[df["decision"].isin(["LONG", "SHORT"]) & (df["ai_decision"] == "WAIT")].copy()
    if vetoes.empty:
        return empty

    items = []
    last_exit_by_sym: dict[str, pd.Timestamp] = {}
    for _, row in vetoes.iterrows():
        sym = str(row["symbol"])
        if sym not in bars_by_symbol or sym not in INSTRUMENTS:
            continue
        bars = bars_by_symbol[sym]
        if bars is None or bars.empty:
            continue
        t_sig = pd.Timestamp(row["time_utc"])
        if t_sig.tz is None:
            t_sig = t_sig.tz_localize("UTC")
        if sym in last_exit_by_sym and t_sig <= last_exit_by_sym[sym]:
            continue
        pos = int(bars.index.searchsorted(t_sig))
        if pos >= len(bars) - 1:
            items.append({
                "time_utc": str(t_sig), "symbol": sym, "side": str(row["decision"]),
                "settled": False, "would_r": None, "reason": "pending",
            })
            continue
        entry = float(row.get("entry") or bars["close"].iloc[pos])
        stop = float(row.get("stop") or 0.0)
        stop_d = abs(entry - stop)
        if not np.isfinite(stop_d) or stop_d <= 0:
            continue
        side = 1 if row["decision"] == "LONG" else -1
        tr = simulate_trade(
            bars["open"].values, bars["high"].values, bars["low"].values, bars["close"].values,
            pos, side, stop_d, INSTRUMENTS[sym], cfg,
        )
        if tr is None:
            items.append({
                "time_utc": str(t_sig), "symbol": sym, "side": str(row["decision"]),
                "settled": False, "would_r": None, "reason": "insufficient_bars",
            })
            continue
        settled = (tr.reason in ("stop", "breakeven", "target")) or (tr.exit_i - pos >= cfg.time_stop_bars)
        exit_t = bars.index[tr.exit_i]
        last_exit_by_sym[sym] = exit_t
        items.append({
            "time_utc": str(t_sig), "symbol": sym, "side": str(row["decision"]),
            "entry_ref": round(entry, INSTRUMENTS[sym].digits),
            "settled": bool(settled),
            "would_r": round(float(tr.r_multiple), 2) if settled else None,
            "saved_loss": bool(settled and tr.r_multiple <= 0),
            "reason": tr.reason if settled else "open",
            "exit_time": str(exit_t) if settled else None,
        })

    settled_items = [x for x in items if x["settled"] and x["would_r"] is not None]
    saved = sum(1 for x in settled_items if x["would_r"] <= 0)
    missed = len(settled_items) - saved
    # Net R saved by vetoing = -sum(would_r)
    net_saved = round(float(-sum(x["would_r"] for x in settled_items)), 2) if settled_items else 0.0
    acc = round(saved / len(settled_items), 3) if settled_items else None
    return {
        "total_vetoes": len(items),
        "settled": len(settled_items),
        "saved_losses": saved,
        "missed_wins": missed,
        "net_r_saved": net_saved,
        "accuracy": acc,
        "items": items[-20:],
    }


def save_veto_audit(audit: dict, path: Path = VETO_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(audit, indent=1, ensure_ascii=False), encoding="utf-8")
