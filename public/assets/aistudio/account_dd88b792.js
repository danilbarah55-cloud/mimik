/* ============================================================
   MIMIC · account, auth, checkout
   ============================================================ */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const PRICE = 799;
  const DAY = 86400000;

  /* состояние живёт в памяти страницы: превью не даёт доступ к хранилищу */
  let users = {};
  let session = null;
  let remote = null;            // профиль с сервера
  let online = false;           // доступен ли бэкенд
  let activePayment = null;
  let pollId = null;
  const save = () => {};
  let authMode = 'login';
  let pendingIntent = null;
  let lastFocus = null;
  let timerId = null;
  let qrLeft = 600;

  const norm = (v) => String(v || '').trim().toLowerCase();
  const userKey = (login) => norm(login);

  const el = {
    layer: $('#modalLayer'),
    authModal: $('#authModal'),
    payModal: $('#payModal'),
    cabinetModal: $('#cabinetModal'),
    authForm: $('#authForm'),
    authTitle: $('#authTitle'),
    authSub: $('#authSub'),
    authSubmit: $('#authSubmit'),
    authNote: $('#authNote'),
    googleHint: $('#googleHint'),
    authError: $('#authError'),
    passEye: $('#passEye'),
    googleBtn: $('#googleBtn'),
    payCard: $('#payCard'),
    payForm: $('#payForm'),
    paySuccess: $('#paySuccess'),
    qrBox: $('#qrBox'),
    qrTimer: $('#qrTimer'),
    sbpError: $('#sbpError'),
    cardReal: $('#cardReal'),
    cardRedirect: $('#cardRedirect'),
    sbpTestNote: $('#sbpTestNote'),
    payStatus: $('#payStatus'),
    cardNote: $('#cardNote'),
    payNotice: $('#payNotice'),
    paySoon: $('#paySoon'),
    payFineSafe: $('#payFineSafe'),
    sbpQrWrap: $('#sbpQrWrap'),
    sbpAppWrap: $('#sbpAppWrap'),
    sbpApp: $('#sbpApp'),
    cabFoot: $('#cabFoot'),
    okKey: $('#okKey'),
    toast: $('#toast')
  };

  const nav = {
    login: $('#loginBtn'),
    mobileLogin: $('#mobileLogin'),
    account: $('#account'),
    accountBtn: $('#accountBtn'),
    accountAva: $('#accountAva'),
    accountName: $('#accountName'),
    menu: $('#accountMenu'),
    menuName: $('#menuName'),
    menuPlan: $('#menuPlan'),
    navBuy: $('#navBuy'),
    planBuy: $('#planBuy')
  };

  const cab = {
    ava: $('#cabAva'),
    login: $('#cabLogin'),
    pill: $('#cabPill'),
    planState: $('#cabPlanState'),
    planLine: $('#cabPlanLine'),
    pay: $('#cabPay'),
    key: $('#cabKey'),
    copy: $('#cabCopy'),
    logout: $('#cabLogout'),
    devCount: $('#cabDevCount')
  };

  /* ---------- helpers ---------- */
  const currentUser = () => remote || (session && users[userKey(session.login)]) || null;
  const isActive = () => {
    const u = currentUser();
    return !!(u && u.plan && u.plan.active && u.plan.until > Date.now());
  };
  const initial = (name) => (norm(name).charAt(0) || 'M').toUpperCase();

  const plural = (n, forms) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  };

  const fmtDate = (ts) => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
  const fmtShort = (ts) => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

  function genKey() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const block = () => Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
    return 'MIMIC-' + block() + '-' + block() + '-' + block();
  }

  async function hashPass(login, pass) {
    const data = 'mimic|' + norm(login) + '|' + pass;
    if (window.crypto && crypto.subtle) {
      try {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) {}
    }
    let h = 5381;
    for (let i = 0; i < data.length; i++) h = ((h << 5) + h + data.charCodeAt(i)) | 0;
    return 'f' + (h >>> 0).toString(16);
  }

  let toastTimer = null;
  function toast(text) {
    el.toast.textContent = text;
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('is-on'), 2400);
  }

  async function copyText(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message || 'Скопировано');
    } catch (e) {
      toast('Не удалось скопировать');
    }
  }

  /* ---------- nav state ---------- */
  function applySession() {
    const u = currentUser();
    const logged = !!u;
    const active = isActive();

    if (nav.login) nav.login.hidden = logged;
    if (nav.mobileLogin) nav.mobileLogin.hidden = logged;
    if (nav.account) nav.account.hidden = !logged;

    if (!logged) {
      if (nav.navBuy) {
        nav.navBuy.textContent = 'Купить';
        nav.navBuy.setAttribute('href', '#pricing');
        nav.navBuy.dataset.buy = 'checkout';
      }
      if (nav.planBuy) nav.planBuy.textContent = 'Оформить подписку';
      return;
    }

    nav.accountAva.textContent = initial(u.login);
    nav.accountName.textContent = u.login;
    nav.menuName.textContent = u.login;
    nav.menuPlan.textContent = active ? 'подписка активна' : 'подписка не активна';

    if (nav.navBuy) {
      nav.navBuy.textContent = active ? 'Кабинет' : 'Купить';
      nav.navBuy.dataset.buy = active ? 'cabinet' : 'checkout';
      nav.navBuy.setAttribute('href', '#');
    }
    if (nav.planBuy) nav.planBuy.textContent = active ? 'Продлить подписку' : 'Оформить подписку';
  }

  function startSession(login, via) {
    session = { login: users[userKey(login)].login, via: via || 'password', since: Date.now() };
    save();
    applySession();
  }

  async function logout() {
    if (online) {
      try { await MimicAPI.logout(); } catch (e) {}
      remote = null;
    }
    session = null;
    save();
    applySession();
    closeModal();
    toast('Вы вышли из аккаунта');
  }

  /* ---------- modal shell ---------- */
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  function stopPoll() {
    if (pollId) { clearInterval(pollId); pollId = null; }
  }

  function applyRemoteUser(user) {
    if (!user) return;
    remote = user;
    session = { login: user.login };
    applySession();
  }

  function openModal(id) {
    lastFocus = document.activeElement;
    el.layer.hidden = false;
    document.body.classList.add('is-locked');
    $$('.modal', el.layer).forEach((m) => {
      const on = m.id === id;
      m.classList.remove('is-open');
      m.classList.toggle('is-mounted', on);
      m.hidden = !on;
    });
    /* Даём браузеру зафиксировать начальное состояние, иначе окно появляется рывком. */
    void el.layer.offsetWidth;
    const activeModal = $('#' + id);
    requestAnimationFrame(() => {
      el.layer.classList.add('is-open');
      activeModal.classList.add('is-open');
    });
    const active = $('#' + id);
    setTimeout(() => {
      const focusable = active.querySelector('input, .seg-btn, .pay-tab, .btn-primary');
      if (focusable) focusable.focus({ preventScroll: true });
    }, 140);
  }

  function closeModal() {
    el.layer.classList.remove('is-open');
    $$('.modal', el.layer).forEach((m) => m.classList.remove('is-open'));
    document.body.classList.remove('is-locked');
    stopTimer();
    stopPoll();
    setTimeout(() => {
      if (!el.layer.classList.contains('is-open')) {
        el.layer.hidden = true;
        $$('.modal', el.layer).forEach((m) => { m.hidden = true; m.classList.remove('is-mounted'); });
      }
    }, 260);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', (ev) => {
    if (el.layer.hidden) return;
    if (ev.key === 'Escape') { closeModal(); return; }
    if (ev.key !== 'Tab') return;
    const active = $('.modal.is-open', el.layer);
    if (!active) return;
    const items = $$('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])', active)
      .filter((n) => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  el.layer.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-close]')) closeModal();
  });

  /* ---------- auth ---------- */
  function setAuthMode(mode) {
    authMode = mode;
    $$('.seg-btn', el.authModal).forEach((b) => {
      const on = b.dataset.auth === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const reg = mode === 'register';
    el.authTitle.textContent = reg ? 'Создать аккаунт' : 'Вход в MIMIC';
    el.authSub.textContent = reg
      ? 'Один аккаунт на два устройства — связка готова.'
      : 'Аккаунт хранит подписку, ключ и связку устройств.';
    el.authSubmit.textContent = reg ? 'Создать аккаунт' : 'Войти';
    const pass = el.authForm.querySelector('input[name="password"]');
    if (pass) pass.setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    hideAuthError();
  }

  function showAuthError(text) {
    el.authError.textContent = text;
    el.authError.hidden = false;
  }
  function hideAuthError() {
    el.authError.hidden = true;
    el.authError.textContent = '';
  }

  function openAuth(mode, intent) {
    setAuthMode(mode || 'login');
    pendingIntent = intent || null;
    el.authForm.reset();
    const pass = el.authForm.querySelector('input[name="password"]');
    if (pass) pass.type = 'password';
    el.passEye.setAttribute('aria-label', 'Показать пароль');
    openModal('authModal');
  }

  el.authForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    hideAuthError();

    const data = new FormData(el.authForm);
    const login = String(data.get('login') || '').trim();
    const pass = String(data.get('password') || '');
    const key = userKey(login);

    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(login)) {
      showAuthError('Логин: от 3 до 24 символов, латиница, цифры, точка, дефис или подчёркивание.');
      return;
    }
    if (pass.length < 6) {
      showAuthError('Пароль должен быть не короче 6 символов.');
      return;
    }

    el.authSubmit.disabled = true;
    el.authSubmit.textContent = authMode === 'register' ? 'Создаём…' : 'Проверяем…';

    if (online) {
      try {
        const res = authMode === 'register'
          ? await MimicAPI.register(login, pass)
          : await MimicAPI.login(login, pass);
        applyRemoteUser(res.user);
        finishAuth(res.user.login, authMode === 'register' ? 'Аккаунт создан' : 'С возвращением');
      } catch (err) {
        showAuthError(err.message || 'Не удалось выполнить вход.');
        el.authSubmit.disabled = false;
        el.authSubmit.textContent = authMode === 'register' ? 'Создать аккаунт' : 'Войти';
      }
      return;
    }

    await new Promise((r) => setTimeout(r, 380));
    const hash = await hashPass(login, pass);

    if (authMode === 'register') {
      if (users[key]) {
        showAuthError('Такой логин уже занят. Войди или выбери другой.');
        el.authSubmit.disabled = false;
        el.authSubmit.textContent = 'Создать аккаунт';
        return;
      }
      users[key] = {
        login: login,
        hash: hash,
        via: 'password',
        created: Date.now(),
        key: genKey(),
        plan: { active: false, until: null }
      };
      save();
      startSession(login, 'password');
      finishAuth(login, 'Аккаунт создан');
    } else {
      const u = users[key];
      if (!u || u.hash !== hash) {
        showAuthError('Неверный логин или пароль.');
        el.authSubmit.disabled = false;
        el.authSubmit.textContent = 'Войти';
        return;
      }
      if (!u.key) { u.key = genKey(); save(); }
      startSession(u.login, 'password');
      finishAuth(u.login, 'С возвращением');
    }
  });

  function finishAuth(login, note) {
    el.authSubmit.disabled = false;
    el.authSubmit.textContent = authMode === 'register' ? 'Создать аккаунт' : 'Войти';
    closeModal();
    toast(note + ', ' + login);
    if (pendingIntent === 'checkout') {
      pendingIntent = null;
      setTimeout(openCheckout, 320);
    }
  }

  $$('.seg-btn', el.authModal).forEach((b) => {
    b.addEventListener('click', () => setAuthMode(b.dataset.auth));
  });

  el.passEye.addEventListener('click', () => {
    const pass = el.authForm.querySelector('input[name="password"]');
    const hidden = pass.type === 'password';
    pass.type = hidden ? 'text' : 'password';
    el.passEye.setAttribute('aria-label', hidden ? 'Скрыть пароль' : 'Показать пароль');
    pass.focus({ preventScroll: true });
  });

  if (el.googleHint && !(online && MimicAPI.googleEnabled())) {
    el.googleHint.hidden = false;
    el.googleHint.textContent = online
      ? 'Google-вход не настроен на сервере. Сейчас доступен вход по логину и паролю.'
      : 'Вход через Google работает только на сервере. На этой странице доступен вход по логину и паролю.';
  }

  el.googleBtn.addEventListener('click', () => {
    if (online && MimicAPI.googleEnabled()) {
      window.location.href = '/api/auth/google';
      return;
    }
    toast(online ? 'Вход через Google пока не настроен' : 'Вход через Google включится после подключения сервера');
    const login = el.authForm.querySelector('input[name="login"]');
    if (login) login.focus({ preventScroll: true });
  });

  /* ---------- QR ---------- */
  function qrMarkup(seed) {
    const n = 29;
    const size = n * 6;
    let h = 2166136261;
    const str = 'mimic-sbp|' + seed;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const rnd = () => {
      h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
      return h / 4294967296;
    };
    const grid = Array.from({ length: n }, () => Array(n).fill(0));

    const finder = (x, y) => {
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) {
          const on = i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4);
          grid[y + i][x + j] = on ? 1 : 0;
        }
      }
      for (let i = -1; i < 8; i++) {
        for (let j = -1; j < 8; j++) {
          const yy = y + i;
          const xx = x + j;
          if (yy < 0 || xx < 0 || yy >= n || xx >= n) continue;
          if (i === -1 || i === 7 || j === -1 || j === 7) grid[yy][xx] = 0;
        }
      }
    };

    finder(0, 0);
    finder(n - 7, 0);
    finder(0, n - 7);

    for (let i = 8; i < n - 8; i++) {
      grid[6][i] = i % 2 ? 0 : 1;
      grid[i][6] = i % 2 ? 0 : 1;
    }

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const inFinder =
          (x < 8 && y < 8) ||
          (x > n - 9 && y < 8) ||
          (x < 8 && y > n - 9);
        if (inFinder) continue;
        if (x === 6 || y === 6) continue;
        grid[y][x] = rnd() > 0.48 ? 1 : 0;
      }
    }

    let rects = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (grid[y][x]) rects += '<rect x="' + x * 6 + '" y="' + y * 6 + '" width="6" height="6"/>';
      }
    }
    return '<svg viewBox="0 0 ' + size + ' ' + size + '" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
  }

  function renderQr() {
    const seed = (session && session.login) || 'guest';
    el.qrBox.innerHTML = qrMarkup(seed);
  }

  function renderRealQr(data) {
    if (!window.qrcode || !data) { renderQr(); return; }
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(data);
      qr.make();
      el.qrBox.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 0, scalable: true });
    } catch (e) {
      renderQr();
    }
  }

  function showSbpError(text) {
    if (!el.sbpError) return;
    el.sbpError.textContent = text;
    el.sbpError.hidden = false;
  }

  function hideSbpError() {
    if (!el.sbpError) return;
    el.sbpError.hidden = true;
    el.sbpError.textContent = '';
  }

  function startQrTimer() {
    if (timerId) return;
    qrLeft = 600;
    const paint = () => {
      const m = Math.floor(qrLeft / 60);
      const s = qrLeft % 60;
      el.qrTimer.textContent = m + ':' + String(s).padStart(2, '0');
      if (el.qrTimer.parentElement) {
        el.qrTimer.parentElement.classList.toggle('is-low', qrLeft <= 60);
      }
    };
    paint();
    timerId = setInterval(() => {
      qrLeft -= 1;
      if (qrLeft <= 0) {
        qrLeft = 0;
        paint();
        stopTimer();
        return;
      }
      paint();
    }, 1000);
  }

  /* ---------- checkout ---------- */
  function setPane(name) {
    $$('.pay-tab', el.payModal).forEach((t) => {
      const on = t.dataset.pane === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.pay-pane', el.payModal).forEach((p) => p.classList.toggle('is-active', p.dataset.paneBody === name));
    paintStatus();
    if (name === 'sbp') startQrTimer(); else stopTimer();
  }

  const isMobile = () =>
    window.matchMedia('(max-width: 760px)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  /* live — реальная оплата через ЮKassa, off — сервер без ключей,
     demo — статичная страница без бэкенда. */
  const payMode = () => MimicAPI.paymentsMode();

  function setSbpPresentation(data) {
    const app = isMobile() && !!data;
    if (el.sbpQrWrap) el.sbpQrWrap.hidden = app;
    if (el.sbpAppWrap) el.sbpAppWrap.hidden = !app;
    if (app && el.sbpApp) el.sbpApp.href = data;
  }

  let payStatusText = '';
  let payStatusPaid = false;

  function paintStatus() {
    if (!el.payStatus) return;
    const pane = $('.pay-pane.is-active', el.payModal);
    const onSbp = pane && pane.dataset.paneBody === 'sbp';
    if (!payStatusText || !onSbp) {
      el.payStatus.hidden = true;
      return;
    }
    el.payStatus.hidden = false;
    el.payStatus.classList.toggle('is-paid', payStatusPaid);
    const label = el.payStatus.querySelector('b');
    if (label) label.textContent = payStatusText;
  }

  function setStatus(text, paid) {
    payStatusText = text || '';
    payStatusPaid = !!paid;
    paintStatus();
  }

  async function openCheckout() {
    if (!currentUser()) {
      openAuth('login', 'checkout');
      return;
    }

    el.payCard.classList.remove('is-paid');
    el.payForm.style.display = '';
    el.paySuccess.hidden = true;
    hideSbpError();
    setStatus(null);
    if (el.cardNote) el.cardNote.textContent = 'После оплаты вернёшься на сайт — подписка включится автоматически.';

    const mode = payMode();
    const real = mode === 'live';

    /* Карту принимает только ЮKassa: полей карты на сайте нет ни в одном режиме. */
    if (el.cardReal) el.cardReal.hidden = mode === 'off';
    if (el.sbpTestNote) el.sbpTestNote.hidden = true;
    if (el.payNotice) el.payNotice.hidden = true;
    if (el.paySoon) el.paySoon.hidden = true;
    if (el.payFineSafe) el.payFineSafe.hidden = false;

    activePayment = null;
    stopPoll();
    el.qrBox.innerHTML = '';
    setPane('sbp');
    openModal('payModal');

    const sbpBtn = $('#sbpPay');
    const redirectBtn = el.cardRedirect;
    const tabs = $('.pay-tabs', el.payModal);
    const timers = $$('.pay-timer', el.payModal);

    [sbpBtn, redirectBtn].forEach((b) => { if (b) b.disabled = false; });
    if (tabs) tabs.hidden = false;
    if (sbpBtn) sbpBtn.hidden = false;
    if (el.sbpQrWrap) el.sbpQrWrap.hidden = false;
    timers.forEach((t) => { t.hidden = false; });

    if (mode === 'off') {
      if (el.sbpQrWrap) el.sbpQrWrap.hidden = true;
      if (tabs) tabs.hidden = true;
      if (sbpBtn) sbpBtn.hidden = true;
      if (redirectBtn) redirectBtn.disabled = true;
      timers.forEach((t) => { t.hidden = true; });
      showSbpError('Оплата временно недоступна: магазин ЮKassa ещё не подключён.');
      return;
    }

    if (mode === 'demo') {
      if (el.sbpQrWrap) el.sbpQrWrap.hidden = true;
      if (el.payNotice) el.payNotice.hidden = false;
      if (el.paySoon) el.paySoon.hidden = false;
      if (el.payFineSafe) el.payFineSafe.hidden = true;
      if (sbpBtn) sbpBtn.hidden = true;
      if (redirectBtn) redirectBtn.disabled = true;
      timers.forEach((t) => { t.hidden = true; });
      if (el.cardNote) el.cardNote.textContent = 'Демо-режим: оплата картой включится вместе с приёмом платежей.';
      return;
    }

    el.qrBox.innerHTML = '<div class="qr-wait">Создаём код оплаты…</div>';
    if (sbpBtn) sbpBtn.disabled = true;
    await startSbpPayment();
  }

  async function startSbpPayment() {
    try {
      const res = await MimicAPI.createPayment('sbp');
      activePayment = res.payment;
      const data = res.payment.confirmation && res.payment.confirmation.data;
      if (!data) throw new Error('no_qr');
      renderRealQr(data);
      setSbpPresentation(data);
      hideSbpError();
      if ($('#sbpPay')) $('#sbpPay').disabled = false;
      setStatus('Ожидаем оплату');
      startPoll(activePayment.id);
    } catch (e) {
      el.qrBox.innerHTML = '';
      setStatus(null);
      showSbpError('Не удалось создать код оплаты. Попробуй ещё раз через минуту.');
    }
  }

  function startPoll(id) {
    stopPoll();
    pollId = setInterval(() => checkPayment(id), 3500);
  }

  /* Статус платежа всегда приходит с сервера, а сервер спрашивает ЮKassa.
     Клиент не может объявить платёж успешным. */
  async function checkPayment(id) {
    try {
      const r = await MimicAPI.payment(id);
      if (r.payment.status === 'succeeded') {
        stopPoll();
        applyRemoteUser(r.user);
        setStatus('Оплачено', true);
        showPaid();
        toast('Подписка активирована');
      } else if (r.payment.status === 'canceled') {
        stopPoll();
        setStatus(null);
        showSbpError('Платёж отменён. Создай новый код оплаты.');
      }
    } catch (e) {}
  }

  function showPaid() {
    const u = currentUser();
    if (!u) return;
    stopTimer();
    stopPoll();
    setStatus('Оплачено', true);
    el.okKey.textContent = u.key || '—';
    el.payForm.style.display = 'none';
    el.paySuccess.hidden = false;
    el.payCard.classList.add('is-paid');
  }

  $$('.pay-tab', el.payModal).forEach((t) => {
    t.addEventListener('click', () => setPane(t.dataset.pane));
  });

  const payButtons = $$('[data-pay]');
  payButtons.forEach((b) => {
    b.addEventListener('click', async () => {
      if (payMode() !== 'live' || !activePayment) return;
      b.disabled = true;
      const label = b.textContent;
      b.textContent = 'Проверяем оплату…';
      await checkPayment(activePayment.id);
      b.disabled = false;
      b.textContent = label;
    });
  });

  if (el.cardRedirect) {
    el.cardRedirect.addEventListener('click', async () => {
      if (payMode() !== 'live') return;
      el.cardRedirect.disabled = true;
      const label = el.cardRedirect.textContent;
      el.cardRedirect.textContent = 'Переходим к оплате…';
      hideSbpError();
      try {
        const res = await MimicAPI.createPayment('card');
        const url = res.payment.confirmation && res.payment.confirmation.url;
        if (!url) throw new Error('no_url');
        window.location.href = url;
      } catch (e) {
        el.cardRedirect.disabled = false;
        el.cardRedirect.textContent = label;
        showSbpError('Не удалось перейти к оплате. Попробуй ещё раз.');
      }
    });
  }

  $('#goCabinet').addEventListener('click', () => {
    closeModal();
    setTimeout(openCabinet, 260);
  });

  /* ---------- cabinet ---------- */
  function openCabinet() {
    const u = currentUser();
    if (!u) { openAuth('login'); return; }
    const active = isActive();

    cab.ava.textContent = initial(u.login);
    cab.login.textContent = '@' + u.login;
    cab.pill.textContent = active ? 'подписка активна' : 'нет подписки';
    cab.pill.classList.toggle('is-on', active);
    cab.planState.textContent = active ? 'Активна' : 'Не активна';
    cab.planLine.innerHTML = active
      ? 'Оплачена до <em>' + fmtDate(u.plan.until) + '</em>. Продление — 799 ₽ за 30 дней, без автоплатежа.'
      : '799 ₽ в месяц, активация сразу после оплаты.';
    cab.pay.textContent = active ? 'Продлить на 30 дней' : 'Оплатить 799 ₽';
    cab.key.textContent = active && u.key ? u.key : 'Появится после оплаты';
    cab.key.classList.toggle('is-locked', !(active && u.key));
    if (cab.copy) cab.copy.hidden = !(active && u.key);
    cab.devCount.textContent = '0 / 2';
    if (el.cabFoot) {
      el.cabFoot.textContent = online
        ? 'Аккаунт и подписка хранятся на сервере'
        : 'Демо-режим: данные живут до перезагрузки';
    }
    openModal('cabinetModal');
  }

  cab.pay.addEventListener('click', () => {
    closeModal();
    setTimeout(openCheckout, 260);
  });

  cab.copy.addEventListener('click', () => {
    const u = currentUser();
    if (u && isActive() && u.key) copyText(u.key, 'Ключ скопирован');
  });

  cab.logout.addEventListener('click', logout);

  /* ---------- nav account menu ---------- */
  function closeMenu() {
    nav.account.classList.remove('is-open');
    nav.accountBtn.setAttribute('aria-expanded', 'false');
  }

  nav.accountBtn.addEventListener('click', () => {
    const open = nav.account.classList.toggle('is-open');
    nav.accountBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  document.addEventListener('click', (ev) => {
    if (!nav.account.contains(ev.target)) closeMenu();
  });

  $('#openCabinet').addEventListener('click', () => { closeMenu(); openCabinet(); });
  $('#menuPay').addEventListener('click', () => { closeMenu(); openCheckout(); });
  $('#menuLogout').addEventListener('click', () => { closeMenu(); logout(); });

  $$('[data-auth-open]').forEach((b) => {
    b.addEventListener('click', () => openAuth('login'));
  });

  $$('[data-buy]').forEach((b) => {
    b.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (!session || !currentUser()) { openAuth('login', 'checkout'); return; }
      if (b.dataset.buy === 'cabinet' || isActive() && b === nav.navBuy) openCabinet();
      else openCheckout();
    });
  });

  $$('.pay-tab', el.payModal).forEach((t) => t.setAttribute('role', 'tab'));

  async function resolveReturnPayment() {
    for (let i = 0; i < 8; i += 1) {
      try {
        const r = await MimicAPI.latestPayment();
        applyRemoteUser(r.user);
        if (r.payment && r.payment.status === 'succeeded') {
          openModal('payModal');
          showPaid();
          toast('Подписка активирована');
          return;
        }
        if (r.payment && r.payment.status === 'canceled') {
          toast('Платёж отменён');
          return;
        }
      } catch (e) {
        return;
      }
      await new Promise((res) => setTimeout(res, 2500));
    }
    toast('Банк ещё подтверждает платёж, загляни в кабинет через минуту');
  }

  /* ---------- возврат с внешних страниц ---------- */
  async function handleReturn() {
    let query;
    try { query = new URLSearchParams(window.location.search); } catch (e) { return; }
    const authResult = query.get('auth');
    const paymentResult = query.get('payment');
    if (!authResult && !paymentResult) return;

    try {
      history.replaceState(null, '', window.location.pathname + window.location.hash);
    } catch (e) {}

    if (authResult === 'ok') toast('Вошли через Google');
    else if (authResult === 'denied') toast('Вход через Google отменён');
    else if (authResult === 'state') toast('Сессия входа истекла, попробуй снова');
    else if (authResult === 'unconfigured') toast('Google-вход не настроен на сервере');
    else if (authResult === 'error') toast('Google не пустил в аккаунт, попробуй ещё раз');

    if (paymentResult === 'return' && online) {
      await resolveReturnPayment();
    }
  }

  /* ---------- boot ---------- */
  (async function boot() {
    online = await MimicAPI.detect();
    if (online) {
      try {
        const me = await MimicAPI.me();
        if (me && me.user) applyRemoteUser(me.user);
      } catch (e) {}
    }
    if (session && !currentUser()) session = null;
    applySession();
    setAuthMode('login');
    handleReturn();
  })();
})();
