'use strict';

/* MIMIC backend: аккаунты, Google OAuth, платежи ЮKassa.
   Без внешних зависимостей — только Node.js 18+. */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ---------- .env ---------- */
function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return;
  }
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const i = trimmed.indexOf('=');
    if (i < 0) return;
    const key = trimmed.slice(0, i).trim();
    let value = trimmed.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  });
}

loadEnv();

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);

const store = require('./store');
const auth = require('./auth');
const payments = require('./payments');

/* ---------- helpers ---------- */
function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return proto + '://' + (req.headers.host || 'localhost:' + PORT);
}

function sendJson(res, code, data, headers) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, headers || {}));
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 100 * 1024) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

const LOGIN_RE = /^[a-zA-Z0-9_.-]{3,24}$/;

function slugLogin(base) {
  let login = String(base || 'player').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 20);
  if (login.length < 3) login = 'player' + login;
  let candidate = login;
  let n = 1;
  while (store.findUser((u) => u.loginLower === candidate)) {
    n += 1;
    candidate = login.slice(0, 20) + n;
  }
  return candidate;
}

function createUser(fields) {
  const now = Date.now();
  return store.addUser({
    id: 'u_' + crypto.randomBytes(9).toString('hex'),
    login: fields.login,
    loginLower: fields.login.toLowerCase(),
    name: fields.name || fields.login,
    email: fields.email || null,
    avatar: fields.avatar || null,
    googleId: fields.googleId || null,
    via: fields.via || 'password',
    passHash: fields.passHash || null,
    passSalt: fields.passSalt || null,
    key: auth.accessKey(),
    createdAt: now,
    plan: { active: false, until: null }
  });
}

function setSession(res, user, req, extraHeaders) {
  const token = auth.createToken(user.id);
  return sendJson(res, 200, { user: auth.publicUser(user) }, Object.assign({
    'Set-Cookie': auth.sessionCookie(token, baseUrl(req))
  }, extraHeaders || {}));
}

function requireUser(req, res) {
  const user = auth.userFromRequest(req, store);
  if (!user) {
    sendJson(res, 401, { error: 'auth', message: 'Нужно войти в аккаунт' });
    return null;
  }
  return user;
}

/* ---------- защита от перебора и флуда ---------- */
const buckets = new Map();

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now > bucket.reset) {
    bucket = { count: 0, reset: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (buckets.size > 5000) {
    for (const entry of buckets) if (entry[1].reset < now) buckets.delete(entry[0]);
  }
  return { ok: bucket.count <= limit, retry: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) };
}

function tooMany(res, retry) {
  return sendJson(
    res,
    429,
    { error: 'rate', message: 'Слишком много попыток. Попробуй через несколько минут.' },
    { 'Retry-After': String(retry) }
  );
}

/* Запросы, меняющие данные, принимаем только со своего домена.
   Это закрывает CSRF: чужая страница не сможет отправить запрос от имени игрока. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch (e) {
    return false;
  }
}

/* ---------- api ---------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  /* Вебхук приходит от серверов ЮKassa, у остальных POST проверяем свой домен. */
  if (method === 'POST' && p !== '/api/payments/webhook' && !sameOrigin(req)) {
    return sendJson(res, 403, { error: 'origin' });
  }

  if (p === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      google: auth.googleConfigured(),
      yookassa: payments.configured(),
      payments: payments.mode()
    });
  }

  if (p === '/api/auth/register' && method === 'POST') {
    const reg = rateLimit('reg:' + clientIp(req), 5, 60 * 60 * 1000);
    if (!reg.ok) return tooMany(res, reg.retry);
    const body = await readJson(req);
    if (!body) return sendJson(res, 400, { error: 'bad_json' });
    const login = String(body.login || '').trim();
    const password = String(body.password || '');
    if (!LOGIN_RE.test(login)) {
      return sendJson(res, 400, { error: 'login', message: 'Логин: 3–24 символа, латиница, цифры, точка, дефис или подчёркивание' });
    }
    if (password.length < 8) {
      return sendJson(res, 400, { error: 'password', message: 'Пароль должен быть не короче 8 символов' });
    }
    if (store.findUser((u) => u.loginLower === login.toLowerCase())) {
      return sendJson(res, 409, { error: 'login_taken', message: 'Такой логин уже занят' });
    }
    const salt = auth.makeSalt();
    const user = createUser({
      login: login,
      passHash: auth.hashPass(password, salt),
      passSalt: salt,
      via: 'password'
    });
    return setSession(res, user, req);
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const ip = clientIp(req);
    const ipLimit = rateLimit('login-ip:' + ip, 20, 10 * 60 * 1000);
    if (!ipLimit.ok) return tooMany(res, ipLimit.retry);
    const body = await readJson(req);
    if (!body) return sendJson(res, 400, { error: 'bad_json' });
    const login = String(body.login || '').trim().toLowerCase();
    const password = String(body.password || '');
    const attempt = rateLimit('login:' + ip + ':' + login, 8, 15 * 60 * 1000);
    if (!attempt.ok) return tooMany(res, attempt.retry);
    const user = store.findUser((u) => u.loginLower === login);
    if (!user || !auth.checkPass(password, user)) {
      return sendJson(res, 401, { error: 'bad_login', message: 'Неверный логин или пароль' });
    }
    return setSession(res, user, req);
  }

  if (p === '/api/auth/logout' && method === 'POST') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie(auth.SESSION_COOKIE) });
  }

  if (p === '/api/auth/me' && method === 'GET') {
    const user = auth.userFromRequest(req, store);
    return sendJson(res, 200, { user: auth.publicUser(user) });
  }

  if (p === '/api/auth/google' && method === 'GET') {
    if (!auth.googleConfigured()) {
      return res.writeHead(302, { Location: '/?auth=unconfigured' }).end();
    }
    const state = crypto.randomBytes(16).toString('hex');
    const cookie = auth.serializeCookie(auth.OAUTH_COOKIE, state, { maxAge: 600, secure: /^https:/.test(baseUrl(req)) });
    res.writeHead(302, {
      Location: auth.googleAuthUrl(baseUrl(req), state),
      'Set-Cookie': cookie
    });
    return res.end();
  }

  if (p === '/api/auth/google/callback' && method === 'GET') {
    const q = url.searchParams;
    const cookies = auth.parseCookies(req.headers.cookie);
    if (q.get('error')) {
      return res.writeHead(302, { Location: '/?auth=denied' }).end();
    }
    if (!auth.googleConfigured()) {
      return res.writeHead(302, { Location: '/?auth=unconfigured' }).end();
    }
    if (!q.get('state') || q.get('state') !== cookies[auth.OAUTH_COOKIE]) {
      return res.writeHead(302, { Location: '/?auth=state' }).end();
    }
    if (!q.get('code')) {
      return res.writeHead(302, { Location: '/?auth=error' }).end();
    }

    let profile;
    try {
      profile = await auth.googleProfile(q.get('code'), baseUrl(req));
    } catch (e) {
      console.error('google oauth:', e.message, e.detail || '');
      return res.writeHead(302, { Location: '/?auth=error' }).end();
    }

    let user = store.findUser((u) => u.googleId === profile.sub);
    if (!user && profile.email) {
      user = store.findUser((u) => u.email && u.email.toLowerCase() === profile.email.toLowerCase());
      if (user) user = store.updateUser(user.id, { googleId: profile.sub, avatar: profile.picture || user.avatar });
    }
    if (!user) {
      const base = (profile.email || 'player').split('@')[0];
      user = createUser({
        login: slugLogin(base),
        name: profile.name || base,
        email: profile.email || null,
        avatar: profile.picture || null,
        googleId: profile.sub,
        via: 'google'
      });
    }

    const token = auth.createToken(user.id);
    res.writeHead(302, {
      Location: '/?auth=ok',
      'Set-Cookie': [
        auth.sessionCookie(token, baseUrl(req)),
        auth.clearCookie(auth.OAUTH_COOKIE)
      ]
    });
    return res.end();
  }

  /* ---------- платежи ---------- */
  if (p === '/api/payments' && method === 'POST') {
    const user = requireUser(req, res);
    if (!user) return;
    const limit = rateLimit('pay:' + user.id, 6, 10 * 60 * 1000);
    if (!limit.ok) return tooMany(res, limit.retry);
    const body = await readJson(req);
    if (!body) return sendJson(res, 400, { error: 'bad_json' });
    const payMethod = body.method === 'card' ? 'card' : 'sbp';
    try {
      const payment = await payments.create(user, payMethod, baseUrl(req));
      return sendJson(res, 200, {
        payment: {
          id: payment.id,
          status: payment.status,
          test: payment.test,
          method: payment.method,
          confirmation: payment.confirmation
        }
      });
    } catch (e) {
      if (e.code === 'not_configured') {
        return sendJson(res, 503, {
          error: 'not_configured',
          message: 'Оплата ещё не подключена: магазин ЮKassa не настроен'
        });
      }
      console.error('payment create failed:', e.message, JSON.stringify(e.detail || {}));
      return sendJson(res, 502, {
        error: 'provider',
        message: 'Платёжный сервис не ответил. Попробуй ещё раз или напиши в поддержку.'
      });
    }
  }

  const payMatch = p.match(/^\/api\/payments\/([A-Za-z0-9_-]+)$/);
  if (payMatch && method === 'GET') {
    const user = requireUser(req, res);
    if (!user) return;
    const payment = store.getPayment(payMatch[1]);
    if (!payment || payment.userId !== user.id) return sendJson(res, 404, { error: 'not_found' });
    const fresh = await payments.refresh(payment);
    const owner = store.findUser((u) => u.id === user.id);
    return sendJson(res, 200, {
      payment: {
        id: fresh.id,
        status: fresh.status,
        test: fresh.test,
        method: fresh.method
      },
      user: auth.publicUser(owner)
    });
  }

  if (p === '/api/payments/latest' && method === 'GET') {
    const user = requireUser(req, res);
    if (!user) return;
    const last = store.lastPayment(user.id);
    if (!last) return sendJson(res, 200, { payment: null, user: auth.publicUser(user) });
    const fresh = await payments.refresh(last);
    const owner = store.findUser((u) => u.id === user.id);
    return sendJson(res, 200, {
      payment: { id: fresh.id, status: fresh.status, test: fresh.test, method: fresh.method, confirmation: fresh.confirmation },
      user: auth.publicUser(owner)
    });
  }

  /* Уведомление ЮKassa. Телу запроса не верим: берём только id платежа
     и перепроверяем статус запросом к API с нашими ключами. */
  if (p === '/api/payments/webhook' && method === 'POST') {
    const body = await readJson(req).catch(() => null);
    if (!body || !body.object || typeof body.object.id !== 'string') {
      return sendJson(res, 200, { ok: true });
    }
    const payment = store.getPayment(body.object.id);
    if (payment) await payments.refresh(payment);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'not_found' });
}

/* ---------- static ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (rel === '/' || rel === '') rel = '/index.html';

  /* Служебные файлы и каталоги наружу не отдаём: в .env лежат ключи ЮKassa,
     в server/ — исходники, в .git — история. */
  const segments = rel.split('/').filter(Boolean);
  if (segments.some((s) => s.startsWith('.') || s === 'server' || s === 'node_modules')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }

  const file = path.normalize(path.join(ROOT, rel));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = 'no-cache, must-revalidate';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- server ---------- */
const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    res.writeHead(400).end('Bad request');
    return;
  }

  /* ---------- заголовки безопасности ---------- */
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
  );
  if (/^https:/.test(baseUrl(req))) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url.pathname);
      return;
    }
    res.writeHead(405).end('Method not allowed');
  } catch (e) {
    console.error('request failed', url.pathname, e);
    if (!res.headersSent) sendJson(res, 500, { error: 'server' });
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log('MIMIC server: http://localhost:' + PORT);
  console.log('google oauth: ' + (auth.googleConfigured() ? 'on' : 'off'));
  console.log('payments: ' + (payments.mode() === 'live' ? 'live (ЮKassa)' : 'off (нет ключей)'));
});
