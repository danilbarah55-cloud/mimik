/* Клиент к бэкенду MIMIC. Если сервера нет (статичная версия),
   приложение работает в демо-режиме без запросов. */
window.MimicAPI = (function () {
  'use strict';

  var cfg = null;

  function detect() {
    if (cfg) return Promise.resolve(!!cfg.ok);
    return fetch('/api/health', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('offline');
        return r.json();
      })
      .then(function (data) {
        cfg = data && data.ok ? data : { ok: false };
        return !!cfg.ok;
      })
      .catch(function () {
        cfg = { ok: false };
        return false;
      });
  }

  function request(path, options) {
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    };
    if (opts.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        if (!r.ok) {
          var err = new Error((data && data.message) || 'Сервер недоступен');
          err.code = data && data.error;
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  return {
    detect: detect,
    config: function () { return cfg || { ok: false }; },
    paymentsMode: function () {
      if (!cfg || !cfg.ok) return 'demo';
      return cfg.payments === 'live' ? 'live' : 'off';
    },
    googleEnabled: function () { return !!(cfg && cfg.google); },
    me: function () { return request('/api/auth/me'); },
    register: function (login, password) {
      return request('/api/auth/register', { method: 'POST', body: { login: login, password: password } });
    },
    login: function (login, password) {
      return request('/api/auth/login', { method: 'POST', body: { login: login, password: password } });
    },
    logout: function () { return request('/api/auth/logout', { method: 'POST' }); },
    createPayment: function (method) {
      return request('/api/payments', { method: 'POST', body: { method: method } });
    },
    payment: function (id) { return request('/api/payments/' + encodeURIComponent(id)); },
    latestPayment: function () { return request('/api/payments/latest'); }
  };
})();
