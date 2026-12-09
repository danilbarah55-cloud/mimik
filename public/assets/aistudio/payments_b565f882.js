'use strict';

/* Платежи ЮKassa.
   Подписка включается только после того, как ЮKassa сама подтвердила оплату.
   Клиент не может сообщить серверу «я оплатил» — такого маршрута нет. */

const crypto = require('crypto');
const store = require('./store');

const API = 'https://api.yookassa.ru/v3';
const PRICE = '799.00';
const CURRENCY = 'RUB';
const DAY = 24 * 3600 * 1000;

function configured() {
  return !!(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY);
}

/* live — реальные платежи через ЮKassa, off — ключей нет и оплата честно выключена.
   Отдельного «тестового» режима нет: тестовые платежи делаются на тестовом магазине
   ЮKassa, и статус там приходит от самого провайдера, а не от кнопки на сайте. */
function mode() {
  return configured() ? 'live' : 'off';
}

function authHeader() {
  const raw = process.env.YOOKASSA_SHOP_ID + ':' + process.env.YOOKASSA_SECRET_KEY;
  return 'Basic ' + Buffer.from(raw).toString('base64');
}

/* ---------- подписка ---------- */
function activate(userId, days) {
  const user = store.findUser((u) => u.id === userId);
  if (!user) return null;
  const plan = user.plan || { active: false, until: null };
  const base = plan.active && plan.until && plan.until > Date.now() ? plan.until : Date.now();
  const until = base + (days || 30) * DAY;
  return store.updateUser(user.id, { plan: { active: true, until: until } });
}

/* ---------- создание платежа ---------- */
async function create(user, method, baseUrl) {
  if (!configured()) {
    const err = new Error('not_configured');
    err.code = 'not_configured';
    throw err;
  }

  const body = {
    amount: { value: PRICE, currency: CURRENCY },
    capture: true,
    description: 'MIMIC — подписка на 30 дней',
    metadata: { userId: user.id, method: method },
    confirmation:
      method === 'sbp'
        ? { type: 'qr', return_url: baseUrl + '/?payment=return' }
        : { type: 'redirect', return_url: baseUrl + '/?payment=return' }
  };

  const res = await fetch(API + '/payments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader(),
      'Idempotence-Key': crypto.randomUUID()
    },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error('yookassa_' + res.status);
    err.detail = data;
    throw err;
  }

  const conf = data.confirmation || {};
  const record = {
    id: data.id,
    provider: 'yookassa',
    userId: user.id,
    method: method,
    status: data.status || 'pending',
    amount: 799,
    createdAt: Date.now(),
    confirmation: {
      type: conf.type || (method === 'sbp' ? 'qr' : 'redirect'),
      data: conf.confirmation_data || null,
      url: conf.confirmation_url || null
    },
    activated: false
  };
  store.addPayment(record);
  return record;
}

/* ---------- проверка статуса ----------
   Единственный источник правды — ответ API ЮKassa. Дополнительно сверяем сумму,
   валюту и владельца платежа, чтобы нельзя было подставить чужой или дешёвый платёж. */
async function refresh(payment) {
  if (!payment) return null;
  if (payment.activated && payment.status === 'succeeded') return payment;
  if (payment.status === 'canceled') return payment;

  let data;
  try {
    const res = await fetch(API + '/payments/' + encodeURIComponent(payment.id), {
      headers: { Authorization: authHeader() }
    });
    if (!res.ok) return payment;
    data = await res.json();
  } catch (e) {
    return payment;
  }

  if (!data || data.id !== payment.id) return payment;

  const status = data.status || payment.status;
  const amountOk =
    data.amount &&
    data.amount.value === PRICE &&
    data.amount.currency === CURRENCY;
  const ownerOk =
    !data.metadata || !data.metadata.userId || data.metadata.userId === payment.userId;

  /* Если ЮKassa говорит «оплачено», но сумма, валюта или владелец не совпали,
     платёж не засчитываем и статус успешного не выставляем. */
  if (status === 'succeeded') {
    if (data.paid !== true || !amountOk || !ownerOk) return payment;

    /* Перечитываем запись: вебхук и опрос могли прийти одновременно.
       Между записью флага и начислением нет await, поэтому двойного продления не будет. */
    const current = store.getPayment(payment.id);
    if (!current || current.activated) return current || payment;
    store.updatePayment(payment.id, { status: 'succeeded', activated: true, paidAt: Date.now() });
    activate(payment.userId, 30);
    return store.getPayment(payment.id);
  }

  const patch = { status: status };
  if (status === 'canceled') patch.canceledAt = Date.now();
  return store.updatePayment(payment.id, patch);
}

module.exports = { configured, mode, create, refresh, activate, DAY, PRICE };
