'use strict';

const crypto = require('crypto');

const SESSION_COOKIE = 'mimic_sid';
const OAUTH_COOKIE = 'mimic_oauth';
const MAX_AGE = 30 * 24 * 3600;

/* Без своего секрета подпись сессий была бы предсказуемой, и любой мог бы
   подделать cookie чужого аккаунта. Поэтому при отсутствии переменной берём
   случайный секрет на время работы процесса. */
let SECRET = process.env.SESSION_SECRET;
if (!SECRET || SECRET.length < 32 || SECRET === 'dev-secret-change-me') {
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET не задан или слишком короткий — сессии сбросятся при перезапуске');
}

/* ---------- пароли ---------- */
function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPass(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function checkPass(password, user) {
  if (!user || !user.passHash || !user.passSalt) return false;
  const hash = hashPass(password, user.passSalt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.passHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- подписанные токены ---------- */
const sign = (payload) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

function createToken(userId) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + MAX_AGE * 1000 })).toString('base64url');
  return payload + '.' + sign(payload);
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = sign(payload);
  if (expected.length !== signature.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !data.exp || data.exp < Date.now()) return null;
    return data.uid;
  } catch (e) {
    return null;
  }
}

/* ---------- cookie ---------- */
function parseCookies(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function serializeCookie(name, value, opts) {
  const o = opts || {};
  let str = name + '=' + encodeURIComponent(value) + '; Path=/; SameSite=Lax; HttpOnly';
  if (o.maxAge != null) str += '; Max-Age=' + o.maxAge;
  if (o.secure) str += '; Secure';
  return str;
}

function sessionCookie(token, baseUrl) {
  return serializeCookie(SESSION_COOKIE, token, {
    maxAge: MAX_AGE,
    secure: /^https:/.test(baseUrl || '')
  });
}

function clearCookie(name) {
  return name + '=; Path=/; SameSite=Lax; HttpOnly; Max-Age=0';
}

function userFromRequest(req, store) {
  const cookies = parseCookies(req.headers.cookie);
  const uid = verifyToken(cookies[SESSION_COOKIE]);
  if (!uid) return null;
  return store.findUser((u) => u.id === uid);
}

/* ---------- профиль наружу ---------- */
function publicUser(user) {
  if (!user) return null;
  const plan = user.plan || { active: false, until: null };
  const active = !!(plan.active && plan.until && plan.until > Date.now());
  return {
    id: user.id,
    login: user.login,
    name: user.name || user.login,
    email: user.email || null,
    avatar: user.avatar || null,
    via: user.via || 'password',
    /* Ключ доступа отдаём только при оплаченной подписке. */
    key: active ? user.key : null,
    createdAt: user.createdAt,
    plan: {
      active: active,
      until: plan.until || null
    }
  };
}

function accessKey() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () =>
    Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join('');
  return 'MIMIC-' + block() + '-' + block() + '-' + block();
}

/* ---------- Google OAuth ---------- */
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_INFO = 'https://openidconnect.googleapis.com/v1/userinfo';

function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function googleRedirectUri(baseUrl) {
  return (process.env.GOOGLE_REDIRECT_URI || baseUrl + '/api/auth/google/callback');
}

function googleAuthUrl(baseUrl, state) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(baseUrl),
    response_type: 'code',
    scope: 'openid email profile',
    state: state,
    access_type: 'online',
    prompt: 'select_account'
  });
  return GOOGLE_AUTH + '?' + params.toString();
}

async function googleProfile(code, baseUrl) {
  const body = new URLSearchParams({
    code: code,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: googleRedirectUri(baseUrl),
    grant_type: 'authorization_code'
  });

  const tokenRes = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!tokenRes.ok) throw new Error('google_token_' + tokenRes.status);
  const tokens = await tokenRes.json();
  if (!tokens.access_token) throw new Error('google_no_token');

  const infoRes = await fetch(GOOGLE_INFO, {
    headers: { Authorization: 'Bearer ' + tokens.access_token }
  });
  if (!infoRes.ok) throw new Error('google_info_' + infoRes.status);
  const profile = await infoRes.json();
  if (!profile.sub) throw new Error('google_no_sub');
  return profile;
}

module.exports = {
  SESSION_COOKIE,
  OAUTH_COOKIE,
  makeSalt,
  hashPass,
  checkPass,
  createToken,
  sessionCookie,
  clearCookie,
  serializeCookie,
  parseCookies,
  userFromRequest,
  publicUser,
  accessKey,
  googleConfigured,
  googleAuthUrl,
  googleProfile
};
