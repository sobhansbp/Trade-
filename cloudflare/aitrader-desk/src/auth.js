// Multi-user PBKDF2-SHA256 authentication, D1 sessions, RBAC, and AES-GCM secret encryption.

const ITERATIONS = 100_000;
const SESSION_DAYS = 14;

function toHex(u8) {
  return Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function b64u(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unB64u(str) {
  const pad = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function uid(prefix = "id") {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return `${prefix}_${toHex(b)}`;
}

export async function sha256Hex(text) {
  const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return toHex(new Uint8Array(dig));
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, key, 256);
  return `pbkdf2_sha256$${ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iters = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" }, key, 256);
  const got = new Uint8Array(bits);
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ expected[i];
  return diff === 0;
}

async function aesKey(env) {
  const raw = env.AUTH_SECRET || env.TG_WEBHOOK_SECRET || "aitrader-ephemeral-fallback";
  const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("vault:" + raw));
  return crypto.subtle.importKey("raw", dig, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(env, plaintext) {
  if (!plaintext) return "";
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const key = await aesKey(env);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return `${b64u(iv)}.${b64u(new Uint8Array(ct))}`;
}

export async function decryptSecret(env, encoded) {
  if (!encoded || !encoded.includes(".")) return "";
  try {
    const [ivS, ctS] = encoded.split(".");
    const key = await aesKey(env);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unB64u(ivS) }, key, unB64u(ctS));
    return new TextDecoder().decode(pt);
  } catch {
    return "";
  }
}

export function maskKey(k) {
  if (!k) return "";
  const parts = String(k).split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const first = parts[0];
    const m = first.length <= 8 ? "****" : `${first.slice(0, 4)}...${first.slice(-4)}`;
    return `${parts.length} کلید (${m})`;
  }
  if (k.length <= 8) return "****";
  return `${k.slice(0, 4)}...${k.slice(-4)}`;
}

export function parseCookies(req) {
  const hdr = req.headers.get("cookie") || "";
  const out = {};
  for (const part of hdr.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export async function countUsers(env) {
  if (!env.DB) return 0;
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  return Number(row?.n || 0);
}

export async function createSession(env, userId, req) {
  const raw = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(raw);
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000).toISOString();
  const ip = (req.headers.get("cf-connecting-ip") || "").slice(0, 32);
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at, ip_hint) VALUES (?1, ?2, ?3, ?4, ?5)"
  ).bind(tokenHash, userId, exp, now.toISOString(), ip).run();
  await env.DB.prepare("UPDATE users SET last_login_at = ?1 WHERE id = ?2").bind(now.toISOString(), userId).run();
  return { token: raw, expiresAt: exp };
}

export async function getSessionUser(env, req) {
  if (!env.DB) return null;
  const auth = req.headers.get("authorization") || "";
  let token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) token = parseCookies(req).aitrader_sess || "";
  if (!token) return null;
  const th = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.role, u.active, u.ai_quota_day, u.ai_used_today, u.ai_quota_date, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?1`
  ).bind(th).first();
  if (!row || !row.active) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(th).run();
    return null;
  }
  return row;
}

export async function deleteSession(env, req) {
  if (!env.DB) return;
  const token = parseCookies(req).aitrader_sess || "";
  if (!token) return;
  const th = await sha256Hex(token);
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(th).run();
}

export function sessionCookie(token, maxAgeSec = SESSION_DAYS * 86400) {
  return `aitrader_sess=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export async function auditLog(env, userId, action, detail = {}) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO audit_logs (id, user_id, action, detail_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5)"
    ).bind(uid("aud"), userId || null, action, JSON.stringify(detail).slice(0, 2000), new Date().toISOString()).run();
  } catch { /* non-fatal */ }
}
