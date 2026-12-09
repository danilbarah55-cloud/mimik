'use strict';

/* Простое файловое хранилище: пользователи и платежи в JSON.
   Для одного сервера и небольших нагрузок этого достаточно. */

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let db = { users: [], payments: {} };

function load() {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    db = { users: [], payments: {} };
  }
  if (!Array.isArray(db.users)) db.users = [];
  if (!db.payments || typeof db.payments !== 'object') db.payments = {};
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
}

load();

module.exports = {
  save,
  allUsers: () => db.users,
  findUser(fn) {
    return db.users.find(fn) || null;
  },
  addUser(user) {
    db.users.push(user);
    save();
    return user;
  },
  updateUser(id, patch) {
    const user = db.users.find((u) => u.id === id);
    if (user) Object.assign(user, patch);
    save();
    return user || null;
  },
  addPayment(payment) {
    db.payments[payment.id] = payment;
    save();
    return payment;
  },
  getPayment(id) {
    return db.payments[id] || null;
  },
  updatePayment(id, patch) {
    const payment = db.payments[id];
    if (payment) Object.assign(payment, patch);
    save();
    return payment || null;
  },
  lastPayment(userId) {
    return (
      Object.values(db.payments)
        .filter((p) => p.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt)[0] || null
    );
  }
};
