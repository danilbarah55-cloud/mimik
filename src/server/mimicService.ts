import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

export const SESSION_COOKIE = 'mimic_sid';
export const OAUTH_COOKIE = 'mimic_oauth';
export const MAX_COOKIE_AGE_SEC = 30 * 24 * 3600;
export const TRIAL_DAYS = 3;
export const SUB_DAYS = 30;
export const SUB_PRICE_RUB = '799.00';
const DAY_MS = 24 * 3600 * 1000;

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32 || sessionSecret === 'dev-secret-change-me') {
  sessionSecret = crypto.randomBytes(32).toString('hex');
}

export interface MimicPlan {
  active: boolean;
  isTrial: boolean;
  until: number | null;
}

export interface StoredUser {
  id: string;
  login: string;
  loginLower: string;
  name: string;
  email: string | null;
  avatar: string | null;
  googleId: string | null;
  via: 'password' | 'google';
  passHash: string | null;
  passSalt: string | null;
  key: string;
  createdAt: number;
  trialUsed: boolean;
  boundHwid: string | null;
  boundHostname: string | null;
  boundAt: number | null;
  lastSeenAt: number | null;
  plan: MimicPlan;
}

export interface StoredPayment {
  id: string;
  provider: 'yookassa';
  userId: string;
  method: 'sbp' | 'card';
  status: string;
  amount: number;
  createdAt: number;
  paidAt?: number;
  canceledAt?: number;
  confirmation: {
    type: string;
    data: string | null;
    url: string | null;
  };
  activated: boolean;
}

interface DbSchema {
  users: StoredUser[];
  payments: Record<string, StoredPayment>;
}

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let db: DbSchema = { users: [], payments: {} };

function loadDb(): void {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DbSchema>;
    db = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      payments: parsed.payments && typeof parsed.payments === 'object' ? parsed.payments : {},
    };
  } catch {
    db = { users: [], payments: {} };
  }
}

function saveDb(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
}

loadDb();

export function hasActiveAccess(user: StoredUser | null): boolean {
  if (!user || !user.plan) return false;
  return Boolean(user.plan.active && user.plan.until && user.plan.until > Date.now());
}

export function findUser(fn: (u: StoredUser) => boolean): StoredUser | null {
  return db.users.find(fn) || null;
}

export function addUser(user: StoredUser): StoredUser {
  db.users.push(user);
  saveDb();
  return user;
}

export function updateUser(id: string, patch: Partial<StoredUser>): StoredUser | null {
  const user = db.users.find((u) => u.id === id);
  if (!user) return null;
  Object.assign(user, patch);
  saveDb();
  return user;
}

export function addPayment(payment: StoredPayment): StoredPayment {
  db.payments[payment.id] = payment;
  saveDb();
  return payment;
}

export function getPayment(id: string): StoredPayment | null {
  return db.payments[id] || null;
}

export function updatePayment(id: string, patch: Partial<StoredPayment>): StoredPayment | null {
  const payment = db.payments[id];
  if (!payment) return null;
  Object.assign(payment, patch);
  saveDb();
  return payment;
}

export function lastPayment(userId: string): StoredPayment | null {
  return (
    Object.values(db.payments)
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)[0] || null
  );
}

export function makeSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function checkPassword(password: string, user: StoredUser | null): boolean {
  if (!user || !user.passHash || !user.passSalt) return false;
  const hash = hashPassword(password, user.passSalt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.passHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', sessionSecret!).update(payload).digest('base64url');
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + MAX_COOKIE_AGE_SEC * 1000 })
  ).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signPayload(payload);
  if (expected.length !== sig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!data.uid || !data.exp || data.exp < Date.now()) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function serializeCookie(
  name: string,
  value: string,
  opts: { maxAge?: number; secure?: boolean } = {}
): string {
  let str = `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax; HttpOnly`;
  if (opts.maxAge != null) str += `; Max-Age=${opts.maxAge}`;
  if (opts.secure) str += '; Secure';
  return str;
}

export function sessionCookie(token: string, baseUrl: string): string {
  return serializeCookie(SESSION_COOKIE, token, {
    maxAge: MAX_COOKIE_AGE_SEC,
    secure: /^https:/i.test(baseUrl),
  });
}

export function clearCookie(name: string): string {
  return `${name}=; Path=/; SameSite=Lax; HttpOnly; Max-Age=0`;
}

export function userFromRequest(req: Request): StoredUser | null {
  const cookies = parseCookies(req.headers.cookie);
  const uid = verifySessionToken(cookies[SESSION_COOKIE]);
  if (!uid) return null;
  return findUser((u) => u.id === uid);
}

export function generateLicenseKey(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () => Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join('');
  return `MIMIC-${block()}-${block()}-${block()}`;
}

export function publicUser(user: StoredUser | null) {
  if (!user) return null;
  const active = hasActiveAccess(user);
  return {
    id: user.id,
    login: user.login,
    name: user.name || user.login,
    email: user.email || null,
    avatar: user.avatar || null,
    via: user.via || 'password',
    key: active ? user.key : null,
    createdAt: user.createdAt,
    trialUsed: Boolean(user.trialUsed),
    boundDevice: user.boundHwid
      ? {
          hwid: user.boundHwid,
          hostname: user.boundHostname || 'Windows PC',
          boundAt: user.boundAt,
          lastSeenAt: user.lastSeenAt,
        }
      : null,
    plan: {
      active,
      isTrial: Boolean(active && user.plan?.isTrial),
      until: user.plan?.until || null,
    },
  };
}

export function slugLogin(base: string): string {
  let login = String(base || 'player')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 20);
  if (login.length < 3) login = `player${login}`;
  let candidate = login;
  let n = 1;
  while (findUser((u) => u.loginLower === candidate)) {
    n += 1;
    candidate = `${login.slice(0, 18)}${n}`;
  }
  return candidate;
}

export function createAccount(fields: {
  login: string;
  name?: string;
  email?: string | null;
  avatar?: string | null;
  googleId?: string | null;
  via?: 'password' | 'google';
  passHash?: string | null;
  passSalt?: string | null;
}): StoredUser {
  return addUser({
    id: `u_${crypto.randomBytes(9).toString('hex')}`,
    login: fields.login,
    loginLower: fields.login.toLowerCase(),
    name: fields.name || fields.login,
    email: fields.email || null,
    avatar: fields.avatar || null,
    googleId: fields.googleId || null,
    via: fields.via || 'password',
    passHash: fields.passHash || null,
    passSalt: fields.passSalt || null,
    key: generateLicenseKey(),
    createdAt: Date.now(),
    trialUsed: false,
    boundHwid: null,
    boundHostname: null,
    boundAt: null,
    lastSeenAt: null,
    plan: { active: false, isTrial: false, until: null },
  });
}

export function activateTrialForUser(userId: string): { ok: true; user: StoredUser } | { ok: false; code: number; error: string; message: string } {
  const user = findUser((u) => u.id === userId);
  if (!user) {
    return { ok: false, code: 404, error: 'not_found', message: 'Пользователь не найден' };
  }
  if (hasActiveAccess(user)) {
    return { ok: false, code: 409, error: 'already_active', message: 'На аккаунте уже активен доступ' };
  }
  if (user.trialUsed) {
    return {
      ok: false,
      code: 409,
      error: 'trial_used',
      message: 'Пробный период уже использован на этом аккаунте',
    };
  }
  const until = Date.now() + TRIAL_DAYS * DAY_MS;
  const updated = updateUser(user.id, {
    trialUsed: true,
    plan: { active: true, isTrial: true, until },
  });
  return { ok: true, user: updated! };
}

export function activatePaidPlan(userId: string, days = SUB_DAYS): StoredUser | null {
  const user = findUser((u) => u.id === userId);
  if (!user) return null;
  const base = hasActiveAccess(user) && user.plan.until ? user.plan.until : Date.now();
  const until = base + days * DAY_MS;
  return updateUser(user.id, {
    plan: { active: true, isTrial: false, until },
  });
}

export function verifyLicenseAndHwid(params: {
  licenseKey: string;
  hwid: string;
  hostname: string;
}):
  | { ok: true; user: StoredUser }
  | { ok: false; code: number; error: string } {
  const keyClean = params.licenseKey.trim().toUpperCase();
  const hwidClean = params.hwid.trim().toUpperCase();
  const hostClean = params.hostname.trim().slice(0, 64) || 'Windows-PC';

  const user = findUser((u) => {
    const k = u.key.toUpperCase();
    return k.length === keyClean.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(keyClean));
  });

  if (!user) {
    return { ok: false, code: 403, error: 'Ключ лицензии не найден. Скачайте актуальный файл из кабинета.' };
  }
  if (!hasActiveAccess(user)) {
    return {
      ok: false,
      code: 403,
      error: 'Срок подписки или пробного периода истёк. Продлите доступ в личном кабинете.',
    };
  }
  if (user.boundHwid) {
    const same =
      user.boundHwid.length === hwidClean.length &&
      crypto.timingSafeEqual(Buffer.from(user.boundHwid), Buffer.from(hwidClean));
    if (!same) {
      return {
        ok: false,
        code: 403,
        error: `Ключ ${user.key} уже привязан к другому ПК (${user.boundHostname || 'ПК'}, ${user.boundHwid}).`,
      };
    }
    updateUser(user.id, { lastSeenAt: Date.now() });
    return { ok: true, user };
  }

  const now = Date.now();
  const updated = updateUser(user.id, {
    boundHwid: hwidClean,
    boundHostname: hostClean,
    boundAt: now,
    lastSeenAt: now,
  });
  return { ok: true, user: updated || user };
}

/* ---------- Google OAuth ---------- */
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_INFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function googleRedirectUri(baseUrl: string): string {
  return process.env.GOOGLE_REDIRECT_URI || `${baseUrl}/api/auth/google/callback`;
}

export function buildGoogleAuthUrl(baseUrl: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    redirect_uri: googleRedirectUri(baseUrl),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function fetchGoogleProfile(code: string, baseUrl: string) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirect_uri: googleRedirectUri(baseUrl),
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!tokenRes.ok) throw new Error(`google_token_${tokenRes.status}`);
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) throw new Error('google_no_token');

  const infoRes = await fetch(GOOGLE_INFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!infoRes.ok) throw new Error(`google_info_${infoRes.status}`);
  const profile = (await infoRes.json()) as {
    sub?: string;
    name?: string;
    email?: string;
    picture?: string;
  };
  if (!profile.sub) throw new Error('google_no_sub');
  return profile;
}

/* ---------- YooKassa ---------- */
const YOOKASSA_API = 'https://api.yookassa.ru/v3';

export function yookassaConfigured(): boolean {
  return Boolean(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY);
}

export function paymentsMode(): 'live' | 'off' {
  return yookassaConfigured() ? 'live' : 'off';
}

function yookassaAuthHeader(): string {
  const raw = `${process.env.YOOKASSA_SHOP_ID}:${process.env.YOOKASSA_SECRET_KEY}`;
  return `Basic ${Buffer.from(raw).toString('base64')}`;
}

export async function createYookassaPayment(
  user: StoredUser,
  method: 'sbp' | 'card',
  baseUrl: string
): Promise<StoredPayment> {
  if (!yookassaConfigured()) {
    const err = new Error('not_configured') as Error & { code?: string };
    err.code = 'not_configured';
    throw err;
  }

  const body = {
    amount: { value: SUB_PRICE_RUB, currency: 'RUB' },
    capture: true,
    description: 'MIMIC — подписка на 30 дней',
    metadata: { userId: user.id, method },
    confirmation:
      method === 'sbp'
        ? { type: 'qr', return_url: `${baseUrl}/?payment=return` }
        : { type: 'redirect', return_url: `${baseUrl}/?payment=return` },
  };

  const res = await fetch(`${YOOKASSA_API}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: yookassaAuthHeader(),
      'Idempotence-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    confirmation?: { type?: string; confirmation_data?: string; confirmation_url?: string };
  };

  if (!res.ok || !data.id) {
    const err = new Error(`yookassa_${res.status}`) as Error & { detail?: unknown };
    err.detail = data;
    throw err;
  }

  const conf = data.confirmation || {};
  const record: StoredPayment = {
    id: data.id,
    provider: 'yookassa',
    userId: user.id,
    method,
    status: data.status || 'pending',
    amount: 799,
    createdAt: Date.now(),
    confirmation: {
      type: conf.type || (method === 'sbp' ? 'qr' : 'redirect'),
      data: conf.confirmation_data || null,
      url: conf.confirmation_url || null,
    },
    activated: false,
  };
  return addPayment(record);
}

export async function refreshYookassaPayment(payment: StoredPayment): Promise<StoredPayment> {
  if (payment.activated && payment.status === 'succeeded') return payment;
  if (payment.status === 'canceled') return payment;
  if (!yookassaConfigured()) return payment;

  let data: {
    id?: string;
    status?: string;
    paid?: boolean;
    amount?: { value?: string; currency?: string };
    metadata?: { userId?: string };
  };

  try {
    const res = await fetch(`${YOOKASSA_API}/payments/${encodeURIComponent(payment.id)}`, {
      headers: { Authorization: yookassaAuthHeader() },
    });
    if (!res.ok) return payment;
    data = (await res.json()) as typeof data;
  } catch {
    return payment;
  }

  if (!data || data.id !== payment.id) return payment;
  const status = data.status || payment.status;
  const amountOk = data.amount?.value === SUB_PRICE_RUB && data.amount?.currency === 'RUB';
  const ownerOk = !data.metadata?.userId || data.metadata.userId === payment.userId;

  if (status === 'succeeded') {
    if (data.paid !== true || !amountOk || !ownerOk) return payment;
    const current = getPayment(payment.id);
    if (!current || current.activated) return current || payment;
    updatePayment(payment.id, { status: 'succeeded', activated: true, paidAt: Date.now() });
    activatePaidPlan(payment.userId, SUB_DAYS);
    return getPayment(payment.id) || payment;
  }

  const patch: Partial<StoredPayment> = { status };
  if (status === 'canceled') patch.canceledAt = Date.now();
  return updatePayment(payment.id, patch) || payment;
}
