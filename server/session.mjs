/**
 * 会话令牌：应用级签名密钥 + 团队绑定
 *
 * 令牌里带 tid（团队 id）与 mid（成员 id）。密钥放在注册表目录，
 * 与各团队的数据目录解耦，这样切换团队时无需换密钥即可校验会话。
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { APP_SECRET_FILE, REGISTRY_DIR, SESSION_DAYS } from './config.mjs';
import { b64url } from './util.mjs';

let SECRET = '';

export function loadAppSecret() {
  fs.mkdirSync(REGISTRY_DIR, { recursive: true, mode: 0o700 });
  try {
    SECRET = fs.readFileSync(APP_SECRET_FILE, 'utf8').trim();
    if (SECRET) {
      try { fs.chmodSync(APP_SECRET_FILE, 0o600); } catch { /* 只读介质忽略 */ }
      return;
    }
  } catch { /* 首次运行 */ }
  SECRET = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(APP_SECRET_FILE, SECRET, { mode: 0o600 });
}

/** 签发团队会话：payload 里带 tid，读取时据此挂载对应团队 */
export function signSession({ tid, mid, cv }) {
  const payload = b64url(JSON.stringify({
    tid,
    mid,
    cv,
    exp: Date.now() + SESSION_DAYS * 86400_000
  }));
  const sig = b64url(crypto.createHmac('sha256', SECRET).update(payload).digest());
  return payload + '.' + sig;
}

/** 校验会话令牌，返回 { tid, mid, cv, exp } 或 null */
export function verifySession(token) {
  if (!token) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64url(crypto.createHmac('sha256', SECRET).update(payload).digest());
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
  if (!data || !data.exp || data.exp < Date.now()) return null;
  if (!data.tid || !data.mid) return null;
  return data;
}

export function sessionCookie(token) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export function clearCookie() {
  return 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}
