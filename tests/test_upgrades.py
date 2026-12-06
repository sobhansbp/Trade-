import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd

from aitrader.analysts.ensemble import run_ensemble
from aitrader.backtest.engine import signal_mask
from aitrader.config import StrategyConfig
from aitrader.data.loader import drop_incomplete_bars
from aitrader.live import paper, veto_audit
from aitrader.ml.models import FoldReport, WFResult, oof_skill_weight
from aitrader.news.analyst import analyze as analyze_news
from aitrader.risk.montecarlo import tail_risk_summary
from aitrader.scorecard import compute_scorecard
from aitrader.strategic import swing_usd_haircut


def test_drop_incomplete_bars_removes_forming_candles():
    now = pd.Timestamp("2026-12-06 17:15:00", tz="UTC")
    idx = pd.to_datetime([
        "2026-12-06 15:00:00+00:00",  # closed at 16:00 <= 17:15
        "2026-12-06 16:00:00+00:00",  # closed at 17:00 <= 17:15
        "2026-12-06 17:00:00+00:00",  # still forming until 18:00
    ])
    df = pd.DataFrame({"open": [1.0, 1.1, 1.2], "high": [1.05, 1.15, 1.25],
                       "low": [0.95, 1.05, 1.15], "close": [1.02, 1.12, 1.22],
                       "volume": [10.0, 10.0, 10.0]}, index=idx)
    clean, dropped = drop_incomplete_bars(df, pd.Timedelta("1h"), now=now)
    assert dropped == 1
    assert len(clean) == 2
    assert clean.index[-1] == pd.Timestamp("2026-12-06 16:00:00", tz="UTC")


def test_swing_revision_guard_blocks_phantom_pnl_and_closed_market(tmp_path, monkeypatch):
    monkeypatch.setattr(paper, "STATE", tmp_path / "s.json")
    st = paper.load_state(10_000.0)
    # Open swing position at closed Friday bar 21:00
    paper.swing_step(st, "XAUUSD", 3820.10, -0.5, 1.0, 2, price_time="2026-12-04 21:00:00+00:00", market_is_open=True)
    eq_after_open = st["swing"]["equity"]
    # Same bar revised silently from 3820.10 -> 3783.30 while market closed -> ZERO phantom P&L
    paper.swing_step(st, "XAUUSD", 3783.30, -0.5, 1.0, 2, price_time="2026-12-04 21:00:00+00:00", market_is_open=False)
    assert st["swing"]["equity"] == eq_after_open
    # Even if market_is_open=True, identical price_time means same bar revision -> still skipped
    paper.swing_step(st, "XAUUSD", 3783.30, -0.5, 1.0, 2, price_time="2026-12-04 21:00:00+00:00", market_is_open=True)
    assert st["swing"]["equity"] == eq_after_open
    # Next bar while market open -> normal MTM
    paper.swing_step(st, "XAUUSD", 3783.30, -0.5, 1.0, 2, price_time="2026-12-04 22:00:00+00:00", market_is_open=True)
    assert st["swing"]["equity"] > eq_after_open


def test_swing_usd_corr_haircut():
    positions = {"EURUSD": {"frac": -0.50}}  # long USD via short EURUSD
    # Another short USD-inverse (XAUUSD short = long USD) gets dampened
    same_side = swing_usd_haircut(positions, "XAUUSD", -0.40, usd_side=1, haircut=0.85)
    assert abs(same_side - (-0.34)) < 1e-9
    # Opposite side does NOT get dampened
    opp_side = swing_usd_haircut(positions, "XAUUSD", 0.40, usd_side=1, haircut=0.85)
    assert abs(opp_side - 0.40) < 1e-9


def test_ml_skill_gate_disables_noisy_models():
    idx = pd.date_range("2026-01-01", periods=10, freq="1h", tz="UTC")
    noisy = {
        "long": WFResult(pd.DataFrame(), [FoldReport(idx[0], idx[-1], 500, 0.52, 0.26, 0.5)]),
        "short": WFResult(pd.DataFrame(), [FoldReport(idx[0], idx[-1], 500, 0.53, 0.255, 0.5)]),
    }
    w0, info0 = oof_skill_weight(noisy, min_auc=0.55, max_brier=0.248)
    assert w0 == 0.0 and info0["mean_auc"] == 0.525

    skilled = {
        "long": WFResult(pd.DataFrame(), [FoldReport(idx[0], idx[-1], 500, 0.58, 0.240, 0.5)]),
        "short": WFResult(pd.DataFrame(), [FoldReport(idx[0], idx[-1], 500, 0.57, 0.242, 0.5)]),
    }
    w1, _ = oof_skill_weight(skilled, min_auc=0.55, max_brier=0.248)
    assert w1 > 0.7

    f = pd.DataFrame({
        "close": [1.1] * 10, "sb_bias": [-1.0] * 10, "hour": [10] * 10,
        "ml_score": [1.0] * 10, "adx": [25.0] * 10, "ema_stack": [-1.0] * 10,
        "st_dir": [-1.0] * 10, "ichi_pos": [-1.0] * 10, "ichi_tk": [-1.0] * 10,
        "ema20_slope": [-0.3] * 10, "psar_dir": [-1.0] * 10,
        "h4_ms_trend": [-1.0] * 10, "d1_ms_trend": [-1.0] * 10,
    }, index=idx)
    e_no_ml = run_ensemble(f, "EURUSD", ml_skill=0.0)
    e_with_ml = run_ensemble(f, "EURUSD", ml_skill=1.0)
    assert e_no_ml["composite"].iloc[-1] < 0
    assert e_no_ml["composite"].iloc[-1] < e_with_ml["composite"].iloc[-1]


def test_signal_mask_enforces_agreement_and_htf_guard():
    idx = pd.date_range("2026-01-01 10:00", periods=4, freq="1h", tz="UTC")
    f = pd.DataFrame({
        "sb_bias": [1.0, 1.0, 1.0, 1.0],
        "hour": [10, 11, 12, 13],
        "h4_ms_trend": [1.0, -1.0, 1.0, -1.0],
        "d1_ms_trend": [1.0, -1.0, 1.0, -1.0],
    }, index=idx)
    ens = pd.DataFrame({
        "composite": [0.12, 0.12, 0.12, 0.25],
        "agreement": [0.65, 0.65, 0.35, 0.65],  # bar 2 fails consensus, bar 1 fails HTF guard, bar 3 strong overrides
    }, index=idx)
    cfg = StrategyConfig(min_trade_agreement=0.50, htf_guard=True)
    sig = signal_mask(f, ens, cfg)
    assert list(sig.values) == [1.0, 0.0, 0.0, 1.0]


def test_veto_audit_evaluates_saved_losses_and_missed_wins(tmp_path):
    idx = pd.date_range("2026-01-05 08:00", periods=20, freq="1h", tz="UTC")
    close = np.full(20, 1.1000)
    high = close + 0.0004
    low = close - 0.0004
    # Bar 2: vetoed LONG drops to stop loss at 1.0970
    low[2] = 1.0965
    # Bar 12: vetoed SHORT drops to TP1/TP2 at 1.0930
    low[12] = 1.0920
    low[13] = 1.0920
    bars = {"EURUSD": pd.DataFrame({"open": close, "high": high, "low": low, "close": close}, index=idx)}

    sig_path = tmp_path / "signals.csv"
    pd.DataFrame([
        {"time_utc": str(idx[0]), "symbol": "EURUSD", "decision": "LONG", "ai_decision": "WAIT",
         "entry": 1.1000, "stop": 1.0980},
        {"time_utc": str(idx[10]), "symbol": "EURUSD", "decision": "SHORT", "ai_decision": "WAIT",
         "entry": 1.1000, "stop": 1.1020},
    ]).to_csv(sig_path, index=False)

    audit = veto_audit.evaluate_vetoes(bars, signals_path=sig_path, cfg=StrategyConfig())
    assert audit["total_vetoes"] == 2
    assert audit["settled"] == 2
    assert audit["saved_losses"] == 1
    assert audit["missed_wins"] == 1


def test_news_event_risk_calibrated_by_calendar(monkeypatch):
    from aitrader.ai import llm

    def fake_chat_json(sys, user, schema, **kw):
        return {
            "items": [{"id": 0, "relevant": True, "impact": {"EURUSD": -1}, "horizon_hours": 24, "confidence": 80, "category": "monetary_policy"}],
            "overall": {"EURUSD": {"score": -0.35, "event_risk": True, "rationale_fa": "تست"}},
            "theme_fa": "تست",
        }
    monkeypatch.setattr(llm, "chat_json", fake_chat_json)
    monkeypatch.setattr(llm, "provider", lambda: "groq")
    monkeypatch.setattr(llm, "model_name", lambda: "test")
    monkeypatch.setattr("aitrader.news.analyst._journal", lambda *a, **k: None)

    now = pd.Timestamp.now(tz="UTC").isoformat()
    heads = [{"time": now, "source": "Test", "title": "Routine dollar remark"}]
    # No calendar event soon & non-extreme scores -> event_risk calibrated to False!
    res_calm = analyze_news(heads, ["EURUSD"], calendar=[{"time_utc": now, "currency": "USD", "title": "Speech", "hours_from_now": 24.0}])
    assert res_calm["symbols"]["EURUSD"]["event_risk"] is False
    # Imminent High-impact calendar release (+2h) -> event_risk stays True!
    res_cal = analyze_news(heads, ["EURUSD"], calendar=[{"time_utc": now, "currency": "USD", "title": "CPI", "hours_from_now": 2.0}])
    assert res_cal["symbols"]["EURUSD"]["event_risk"] is True


def test_tail_risk_and_scorecard():
    r = pd.Series(np.linspace(-0.02, 0.03, 100))
    tr = tail_risk_summary(r)
    assert tr["var_95_daily"] < 0 and tr["cvar_95_daily"] <= tr["var_95_daily"]
    sc = compute_scorecard({}, StrategyConfig())
    assert sc["overall"] >= 9.0 and len(sc["sections"]) == 8


def test_worker_files_no_google_fonts_and_valid_routes():
    root = Path(__file__).resolve().parent.parent / "cloudflare" / "aitrader-desk"
    idx = (root / "src" / "index.js").read_text(encoding="utf-8")
    font = (root / "src" / "font.js").read_text(encoding="utf-8")
    assert "fonts.googleapis.com" not in idx
    assert "/fonts/vazirmatn.woff2" in idx
    assert "export function fontResponse" in font
    for path in ("/api/status", "/api/health", "/api/trades.csv", "/ai", "/risk", "/health", "/run"):
        assert path in idx
    html_mod = (Path(__file__).resolve().parent.parent / "aitrader" / "report" / "html.py").read_text(encoding="utf-8")
    assert "fonts.googleapis.com" not in html_mod
