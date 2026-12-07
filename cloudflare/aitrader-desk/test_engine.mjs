// Unit tests for Auth crypto, Strategy DSL Backtest Engine, and AI Co-Builder (Node >= 20)
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, hashPassword, maskKey, verifyPassword } from "./src/auth.js";
import { PRESET_STRATEGIES, runBacktest } from "./src/strategy-engine.js";
import { sanitizeSpec } from "./src/ai-desk.js";

// 1. Auth crypto tests
const pwHash = await hashPassword("Sup3rS3cret!");
assert.ok(pwHash.startsWith("pbkdf2_sha256$100000$"));
assert.equal(await verifyPassword("Sup3rS3cret!", pwHash), true);
assert.equal(await verifyPassword("wrong-pass", pwHash), false);

const fakeEnv = { AUTH_SECRET: "unit-test-secret-material-32bytes-min" };
const enc = await encryptSecret(fakeEnv, "sk-test-1234567890abcdef");
assert.notEqual(enc, "sk-test-1234567890abcdef");
assert.equal(await decryptSecret(fakeEnv, enc), "sk-test-1234567890abcdef");
assert.equal(maskKey("sk-test-1234567890abcdef"), "sk-t...cdef");
assert.equal(maskKey("gsk_aaaa1111bbbb2222, gsk_cccc3333dddd4444"), "2 کلید (gsk_...2222)");

// 2. Synthetic OHLCV Trending + Pullback dataset (420 hourly bars)
const baseTs = Math.floor(Date.UTC(2026, 0, 1, 0, 0, 0) / 1000);
const bars = [];
let price = 1.1000;
for (let i = 0; i < 420; i++) {
  const wave = Math.sin(i / 14) * 0.0025 + Math.cos(i / 31) * 0.0018;
  const drift = i < 220 ? 0.00018 : -0.00015;
  const o = price;
  const c = Math.max(0.5, o + drift + wave * 0.35);
  const h = Math.max(o, c) + 0.0014;
  const l = Math.min(o, c) - 0.0014;
  bars.push({ t: baseTs + i * 3600, o, h, l, c, v: 1000 + (i % 50) * 20 });
  price = c;
}

// 3. Test every flagship preset executes cleanly with Trade X-Ray reasons
for (const preset of PRESET_STRATEGIES) {
  const bt = runBacktest(bars, preset.spec, {});
  assert.ok(bt.stats, `stats missing for ${preset.id}`);
  assert.ok(Array.isArray(bt.trades), `trades missing for ${preset.id}`);
  assert.ok(Array.isArray(bt.equity), `equity missing for ${preset.id}`);
  assert.ok(Number.isFinite(bt.stats.final_equity));
  for (const tr of bt.trades) {
    assert.ok(tr.entry_reasons_fa && tr.entry_reasons_fa.length >= 1, "entry reasons missing");
    assert.ok(typeof tr.exit_reason_fa === "string" && tr.exit_reason_fa.length > 0, "exit reason missing");
    assert.ok(Number.isFinite(tr.r_multiple) && Number.isFinite(tr.pnl_usd));
  }
}

// 4. Test custom date-window filtering inside Backtest
const midStart = new Date((baseTs + 240 * 3600) * 1000).toISOString();
const midEnd = new Date((baseTs + 410 * 3600) * 1000).toISOString();
const subBt = runBacktest(bars, PRESET_STRATEGIES[0].spec, { startTs: midStart, endTs: midEnd });
assert.ok(Date.parse(subBt.start_ts) >= Date.parse(midStart));

// 5. Test Spec sanitization drops unknown DSL fields & clamps unsafe risk values
const unsafe = sanitizeSpec({
  symbol: "BAD<SCRIPT>",
  timeframe: "99m",
  entry: {
    logic: "AND",
    long: [
      { left: "eval(alert(1))", op: "gt", right: 1 },
      { left: "rsi14", op: "lt", right: 35 },
    ],
    short: [],
  },
  risk: { initial_capital: 5, risk_per_trade_pct: 99, stop_mult: 0.001 },
});
assert.equal(unsafe.symbol, "EURUSD=X");
assert.equal(unsafe.timeframe, "1h");
assert.equal(unsafe.entry.long.length, 1);
assert.equal(unsafe.entry.long[0].left, "rsi14");
assert.equal(unsafe.risk.initial_capital, 100);
assert.equal(unsafe.risk.risk_per_trade_pct, 5);
assert.equal(unsafe.risk.stop_mult, 0.25);

console.log(`ALL_WORKER_UNIT_TESTS_OK presets=${PRESET_STRATEGIES.length}`);
