-- Initial schema for multi-user AI Trading Strategy Lab & Live Desk on Cloudflare D1

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'trader', -- 'admin' | 'trader' | 'viewer'
  password_hash TEXT NOT NULL,         -- pbkdf2_sha256$100000$<salt_hex>$<hash_hex>
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  ai_quota_day INTEGER NOT NULL DEFAULT 80,
  ai_used_today INTEGER NOT NULL DEFAULT 0,
  ai_quota_date TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ip_hint TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS ai_settings (
  id TEXT PRIMARY KEY, -- 'default'
  provider TEXT NOT NULL DEFAULT 'offline_rule', -- 'openai_compat' | 'anthropic' | 'groq' | 'gemini' | 'offline_rule'
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  api_key_enc TEXT NOT NULL DEFAULT '',
  api_key_mask TEXT NOT NULL DEFAULT '',
  temperature REAL NOT NULL DEFAULT 0.25,
  max_tokens INTEGER NOT NULL DEFAULT 2200,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  symbol TEXT NOT NULL DEFAULT 'EURUSD=X',
  timeframe TEXT NOT NULL DEFAULT '1h',
  spec_json TEXT NOT NULL,
  is_preset INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  last_bt_summary_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_strategies_user ON strategies(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS strategy_chats (
  id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, -- 'user' | 'assistant'
  content TEXT NOT NULL,
  proposed_spec_json TEXT,
  action TEXT NOT NULL DEFAULT 'none',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats_strat ON strategy_chats(strategy_id, created_at ASC);

CREATE TABLE IF NOT EXISTS backtest_runs (
  id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  start_ts TEXT NOT NULL,
  end_ts TEXT NOT NULL,
  params_json TEXT NOT NULL,
  stats_json TEXT NOT NULL,
  trades_json TEXT NOT NULL,
  equity_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bt_user ON backtest_runs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_runs (
  id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'paused' | 'stopped'
  initial_capital REAL NOT NULL DEFAULT 10000,
  equity REAL NOT NULL DEFAULT 10000,
  peak REAL NOT NULL DEFAULT 10000,
  spec_json TEXT NOT NULL,
  params_json TEXT NOT NULL,
  position_json TEXT,
  trades_json TEXT NOT NULL DEFAULT '[]',
  equity_history_json TEXT NOT NULL DEFAULT '[]',
  alerts_json TEXT NOT NULL DEFAULT '[]',
  last_bar_ts INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  started_at TEXT NOT NULL,
  ends_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_live_status ON live_runs(status, user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);
