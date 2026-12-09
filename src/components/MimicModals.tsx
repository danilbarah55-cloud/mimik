import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MC_VERSIONS } from '../shared/mcVersions';
import type { AuthMode, HealthInfo, MimicUser, ModalKind, PaymentRecord } from '../types/mimic';
import { generateQrMatrix } from '../utils/qr';

export type PendingIntent = 'checkout' | 'trial' | 'cabinet' | null;

interface MimicModalsProps {
  modal: ModalKind;
  initialAuthMode: AuthMode;
  pendingIntent: PendingIntent;
  user: MimicUser | null;
  health: HealthInfo;
  trialBusy: boolean;
  onClose: () => void;
  onSwitchModal: (next: ModalKind, authMode?: AuthMode) => void;
  onClearIntent: () => void;
  onUserChange: (user: MimicUser | null) => void;
  onActivateTrial: () => Promise<boolean>;
  onToast: (msg: string) => void;
}

const PRESET_SERVERS = [
  { label: 'ReallyWorld', addr: 'mc.reallyworld.ru:25565' },
  { label: 'FunTime', addr: 'mc.funtime.su:25565' },
  { label: 'VimeWorld', addr: 'mc.vimeworld.com:25565' },
  { label: 'WinWorld', addr: 'mc.winworld.su:25565' },
];

function formatDateRu(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function daysRemaining(until: number | null): number {
  if (!until) return 0;
  return Math.max(0, Math.ceil((until - Date.now()) / 86_400_000));
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export const MimicModals: React.FC<MimicModalsProps> = ({
  modal,
  initialAuthMode,
  pendingIntent,
  user,
  health,
  trialBusy,
  onClose,
  onSwitchModal,
  onClearIntent,
  onUserChange,
  onActivateTrial,
  onToast,
}) => {
  // Auth state
  const [authMode, setAuthMode] = useState<AuthMode>(initialAuthMode);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [googleHint, setGoogleHint] = useState(false);

  // Payment state
  const [payMethod, setPayMethod] = useState<'sbp' | 'card'>('sbp');
  const [payStatus, setPayStatus] = useState('Готовим QR-код СБП…');
  const [payError, setPayError] = useState('');
  const [sbpQrData, setSbpQrData] = useState<string | null>(null);
  const [sbpAppUrl, setSbpAppUrl] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(600);
  const [payBusy, setPayBusy] = useState(false);
  const [paidSuccess, setPaidSuccess] = useState(false);
  const activePaymentIdRef = useRef<string | null>(null);

  // Cabinet download config state
  const [targetServer, setTargetServer] = useState('mc.reallyworld.ru:25565');
  const [mcVersion, setMcVersion] = useState('auto');
  const [nick, setNick] = useState('');
  const [lockedHwid, setLockedHwid] = useState('');
  const [sharedSession, setSharedSession] = useState(true);
  const [controlLock, setControlLock] = useState(true);
  const [exeBusy, setExeBusy] = useState(false);
  const [exeError, setExeError] = useState('');

  useEffect(() => {
    setAuthMode(initialAuthMode);
    setAuthError('');
    setGoogleHint(false);
  }, [initialAuthMode, modal]);

  useEffect(() => {
    if (user?.boundDevice?.hwid && !lockedHwid) {
      setLockedHwid(user.boundDevice.hwid);
    }
  }, [user, lockedHwid]);

  // Escape closes active modal
  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose]);

  // Countdown tick while checkout modal is open on SBP
  useEffect(() => {
    if (modal !== 'pay' || paidSuccess || payMethod !== 'sbp' || !sbpQrData) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [modal, paidSuccess, payMethod, sbpQrData]);

  // Start SBP payment automatically when opening Checkout
  useEffect(() => {
    if (modal !== 'pay') {
      setPaidSuccess(false);
      setPayError('');
      setSbpQrData(null);
      setSbpAppUrl(null);
      activePaymentIdRef.current = null;
      return;
    }

    if (payMethod !== 'sbp') return;

    if (health.payments === 'off') {
      setPayStatus('ЮKassa не настроена на сервере');
      setPayError(
        'Онлайн-оплата временно отключена (не заданы ключи ЮKassa). Вы можете сразу активировать бесплатный пробный период на 3 дня.'
      );
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;

    const createSbp = async () => {
      setPayError('');
      setPayStatus('Создаём платёж в ЮKassa…');
      setCountdown(600);
      try {
        const res = await fetch('/api/payments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ method: 'sbp' }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          payment?: PaymentRecord;
        };
        if (cancelled) return;
        if (!res.ok || !data.payment) {
          setPayStatus('Не удалось создать счёт');
          setPayError(
            data.message ||
              data.error ||
              'Платёжный шлюз временно недоступен. Попробуйте позже или активируйте пробный период.'
          );
          return;
        }
        const payment = data.payment;
        activePaymentIdRef.current = payment.id;
        const qrString = payment.confirmation?.data || null;
        setSbpQrData(qrString);
        setSbpAppUrl(payment.confirmation?.url || null);
        setPayStatus(qrString ? 'Ожидаем оплату по СБП' : 'Платёж создан');

        const poll = async () => {
          if (cancelled || !activePaymentIdRef.current) return;
          try {
            const pRes = await fetch(`/api/payments/${encodeURIComponent(activePaymentIdRef.current)}`, {
              credentials: 'same-origin',
            });
            const pData = (await pRes.json().catch(() => ({}))) as {
              payment?: PaymentRecord;
              user?: MimicUser | null;
            };
            if (cancelled) return;
            if (pData.payment?.status === 'succeeded') {
              if (pData.user) onUserChange(pData.user);
              setPaidSuccess(true);
              setPayStatus('Оплачено');
              if (pollTimer !== null) window.clearInterval(pollTimer);
              return;
            }
            if (pData.payment?.status === 'canceled') {
              setPayStatus('Счёт отменён');
              setPayError('Время оплаты истекло или платёж отменён.');
              if (pollTimer !== null) window.clearInterval(pollTimer);
            }
          } catch {
            // Keep polling quietly on transient network hiccup
          }
        };

        pollTimer = window.setInterval(poll, 3500);
      } catch {
        if (!cancelled) {
          setPayStatus('Нет связи с сервером');
          setPayError('Не удалось подключиться к серверу для создания платежа.');
        }
      }
    };

    void createSbp();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [modal, payMethod, health.payments, onUserChange]);

  const qrMatrix = useMemo(() => {
    if (!sbpQrData) return null;
    try {
      return generateQrMatrix(sbpQrData);
    } catch {
      return null;
    }
  }, [sbpQrData]);

  const qrSvgPath = useMemo(() => {
    if (!qrMatrix) return '';
    const cell = 5;
    let d = '';
    for (let r = 0; r < qrMatrix.length; r += 1) {
      for (let c = 0; c < qrMatrix[r].length; c += 1) {
        if (qrMatrix[r][c]) {
          d += `M${c * cell},${r * cell}h${cell}v${cell}h-${cell}z `;
        }
      }
    }
    return d;
  }, [qrMatrix]);

  if (!modal) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const cleanLogin = login.trim();
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(cleanLogin)) {
      setAuthError('Логин: от 3 до 24 символов — латиница, цифры, ., _ или -.');
      return;
    }
    if (password.length < 8) {
      setAuthError('Пароль должен быть не короче 8 символов.');
      return;
    }

    setAuthBusy(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ login: cleanLogin, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: MimicUser;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.user) {
        setAuthError(data.message || data.error || 'Не удалось выполнить вход. Проверьте данные.');
        return;
      }

      onUserChange(data.user);
      setPassword('');

      if (pendingIntent === 'trial') {
        onClearIntent();
        if (!data.user.plan.active && !data.user.trialUsed) {
          await onActivateTrial();
        } else {
          onSwitchModal('cabinet');
        }
        return;
      }

      if (pendingIntent === 'checkout') {
        onClearIntent();
        onSwitchModal('pay');
        return;
      }

      if (pendingIntent === 'cabinet') {
        onClearIntent();
        onSwitchModal('cabinet');
        return;
      }

      onClose();
      onToast(
        authMode === 'register'
          ? `Аккаунт @${data.user.login} создан`
          : `Вы вошли как @${data.user.login}`
      );
    } catch {
      setAuthError('Ошибка соединения с сервером.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCardCheckout = async () => {
    if (health.payments === 'off') {
      setPayError('Ключи ЮKassa ещё не настроены на сервере. Воспользуйтесь бесплатным пробным периодом на 3 дня.');
      return;
    }
    setPayBusy(true);
    setPayError('');
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ method: 'card' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        payment?: PaymentRecord;
        error?: string;
        message?: string;
      };
      const redirectUrl = data.payment?.confirmation?.url;
      if (!res.ok || !redirectUrl) {
        setPayError(data.message || data.error || 'Не удалось создать ссылку для оплаты картой.');
        return;
      }
      window.location.href = redirectUrl;
    } catch {
      setPayError('Ошибка соединения с платёжным шлюзом.');
    } finally {
      setPayBusy(false);
    }
  };

  const handleCopyText = async (value: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onToast(successMessage);
    } catch {
      onToast('Скопируйте вручную из поля выше');
    }
  };

  const handleDownloadExe = async () => {
    setExeError('');
    const cleanTarget = targetServer.trim();
    if (!cleanTarget) {
      setExeError('Укажите адрес сервера Minecraft, например mc.reallyworld.ru:25565');
      return;
    }
    const cleanHwid = lockedHwid.trim().toUpperCase();
    if (cleanHwid && !/^DL-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(cleanHwid)) {
      setExeError('HWID должен быть в формате DL-XXXX-XXXX-XXXX или оставьте пустым для автопривязки');
      return;
    }

    setExeBusy(true);
    try {
      const params = new URLSearchParams({
        target: cleanTarget,
        targetB: cleanTarget,
        mcVersion,
        nick: nick.trim(),
        overrideNick: nick.trim() ? '1' : '0',
        sharedSession: sharedSession ? '1' : '0',
        controlLock: controlLock ? '1' : '0',
        singlePcOnly: '1',
      });
      if (cleanHwid) params.set('lockedHwid', cleanHwid);

      const res = await fetch(`/api/windows-exe/download?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setExeError(errData.error || 'Не удалось собрать файл MIMIC.exe');
        return;
      }

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'MIMIC.exe';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
      onToast('Файл MIMIC.exe сохранён — запустите на Windows 10/11');
    } catch {
      setExeError('Не удалось скачать MIMIC.exe. Проверьте подключение.');
    } finally {
      setExeBusy(false);
    }
  };

  const handleDownloadNodeScript = () => {
    const a = document.createElement('a');
    a.href = '/api/node-script/download';
    a.download = 'mimic-node.mjs';
    document.body.appendChild(a);
    a.click();
    a.remove();
    onToast('Локальный Node-мост сохранён для macOS / Linux');
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    onUserChange(null);
    onClose();
    onToast('Вы вышли из аккаунта');
  };

  const remainingDays = user ? daysRemaining(user.plan.until) : 0;

  return (
    <div className="modal-layer" role="dialog" aria-modal="true">
      <div className="modal-backdrop" onClick={onClose} />

      {modal === 'auth' && (
        <div className="modal">
          <div className="modal-card auth-card">
            <button type="button" className="modal-x" aria-label="Закрыть" onClick={onClose}>
              <svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13" /></svg>
            </button>

            <div className="auth-head">
              <div className="label" style={{ justifyContent: 'center', marginBottom: 10 }}>
                {authMode === 'register' ? 'создание аккаунта' : 'вход в mimic'}
              </div>
              <h2>
                {pendingIntent === 'trial'
                  ? 'Запусти 3 дня бесплатно'
                  : authMode === 'register'
                  ? 'Создай аккаунт'
                  : 'Войди в аккаунт'}
              </h2>
              <p>
                {pendingIntent === 'trial'
                  ? 'После входа сразу выдадим пробный ключ на 3 дня и доступ к скачиванию MIMIC.exe.'
                  : 'Лицензия, привязка ПК и скачивание MIMIC.exe хранятся в вашем личном кабинете.'}
              </p>
            </div>

            <div className="seg" role="tablist">
              <button
                type="button"
                className={`seg-btn ${authMode === 'login' ? 'is-active' : ''}`}
                onClick={() => { setAuthMode('login'); setAuthError(''); }}
              >
                Вход
              </button>
              <button
                type="button"
                className={`seg-btn ${authMode === 'register' ? 'is-active' : ''}`}
                onClick={() => { setAuthMode('register'); setAuthError(''); }}
              >
                Регистрация
              </button>
            </div>

            <button
              type="button"
              className="google-btn"
              onClick={() => {
                if (health.google) {
                  window.location.href = '/api/auth/google';
                } else {
                  setGoogleHint(true);
                }
              }}
            >
              <svg viewBox="0 0 24 24">
                <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z" />
              </svg>
              Продолжить через Google
            </button>
            {googleHint && (
              <p className="google-hint">
                Вход через Google подключается через GOOGLE_CLIENT_ID. Сейчас используйте логин и пароль ниже.
              </p>
            )}

            <div className="or">или</div>

            <form onSubmit={handleAuthSubmit}>
              <label className="field">
                <span>Логин</span>
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="player_one"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  required
                />
              </label>

              <label className="field">
                <span>Пароль</span>
                <span className="field-pass">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="Минимум 8 символов"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="pass-eye"
                    aria-label={showPass ? 'Скрыть пароль' : 'Показать пароль'}
                    onClick={() => setShowPass((v) => !v)}
                  >
                    <svg viewBox="0 0 24 24">
                      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                </span>
              </label>

              {authError && <div className="auth-error">{authError}</div>}

              <button type="submit" className="btn btn-primary btn-block" disabled={authBusy || trialBusy}>
                {authBusy || trialBusy
                  ? 'Подождите…'
                  : authMode === 'register'
                  ? 'Создать аккаунт'
                  : 'Войти'}
              </button>
            </form>

            <p className="auth-note">
              Один бесплатный 3-дневный период выдаётся один раз на аккаунт.
            </p>
          </div>
        </div>
      )}

      {modal === 'pay' && (
        <div className="modal">
          <div className={`modal-card pay-card ${paidSuccess ? 'is-paid' : ''}`}>
            <button type="button" className="modal-x" aria-label="Закрыть" onClick={onClose}>
              <svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13" /></svg>
            </button>

            {paidSuccess ? (
              <div className="pay-success">
                <div className="ok-mark">
                  <svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" /></svg>
                </div>
                <h2>Подписка активирована</h2>
                <p>
                  Доступ открыт на 30 дней. Теперь вы можете скачать готовый <b>MIMIC.exe</b> в личном кабинете.
                </p>
                {user?.key && (
                  <div className="ok-key">
                    <span>Ваш ключ доступа</span>
                    <code>{user.key}</code>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => onSwitchModal('cabinet')}
                >
                  Скачать MIMIC.exe в кабинете
                </button>
              </div>
            ) : (
              <div className="pay-grid">
                <div className="pay-summary">
                  <div className="label">оформление доступа</div>
                  <h2>Подписка MIMIC</h2>
                  <div className="pay-price">
                    <b>799 ₽</b>
                    <span>за 30 дней</span>
                  </div>
                  <ul className="pay-list">
                    <li>
                      <svg className="pay-tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
                      <span>2 клиента Minecraft на 1 аккаунте одновременно</span>
                    </li>
                    <li>
                      <svg className="pay-tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
                      <span>Обход ReallyWorld, FunTime, VimeWorld (общая сессия)</span>
                    </li>
                    <li>
                      <svg className="pay-tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
                      <span>GUI в <b>MIMIC.exe</b> (Windows 10/11) с привязкой к 1 ПК</span>
                    </li>
                    <li>
                      <svg className="pay-tick" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
                      <span>Версии Minecraft 1.8.9 – 1.21.11 + переключение по F8</span>
                    </li>
                  </ul>

                  {user && !user.trialUsed && !user.plan.active && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ marginBottom: 14, width: '100%' }}
                      disabled={trialBusy}
                      onClick={() => void onActivateTrial()}
                    >
                      {trialBusy ? 'Активация…' : 'Или попробовать 3 дня бесплатно'}
                    </button>
                  )}

                  <p className="pay-meta">
                    После оплаты файл <b>MIMIC.exe</b> сразу откроется для скачивания в кабинете и привяжется к вашему ПК.
                  </p>

                  <div className="pay-secure">
                    <svg viewBox="0 0 24 24">
                      <rect x="4" y="10" width="16" height="10" rx="2" />
                      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                    </svg>
                    <span>Безопасная оплата через ЮKassa (СБП и банковские карты РФ).</span>
                  </div>
                </div>

                <div className="pay-method">
                  <div className="pay-method-head">
                    <div className="pay-status">
                      <i />
                      <span>{payStatus}</span>
                    </div>
                  </div>

                  <div className="pay-tabs">
                    <button
                      type="button"
                      className={`pay-tab ${payMethod === 'sbp' ? 'is-active' : ''}`}
                      onClick={() => { setPayMethod('sbp'); setPayError(''); }}
                    >
                      СБП · QR-код
                    </button>
                    <button
                      type="button"
                      className={`pay-tab ${payMethod === 'card' ? 'is-active' : ''}`}
                      onClick={() => { setPayMethod('card'); setPayError(''); }}
                    >
                      Банковская карта
                    </button>
                  </div>

                  {payMethod === 'sbp' ? (
                    <>
                      <div className="qr-box">
                        {qrSvgPath && qrMatrix ? (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox={`0 0 ${qrMatrix.length * 5} ${qrMatrix.length * 5}`}
                            shapeRendering="crispEdges"
                          >
                            <rect width="100%" height="100%" fill="#ffffff" />
                            <path d={qrSvgPath} fill="#000000" />
                          </svg>
                        ) : (
                          <div className="qr-wait">
                            {health.payments === 'off' ? 'ЮKassa выключена' : 'Генерация QR…'}
                          </div>
                        )}
                      </div>
                      <p className="pay-hint">
                        Откройте приложение любого банка и отсканируйте QR-код для мгновенного зачисления.
                      </p>
                      {sbpQrData && (
                        <div className="pay-timer">
                          <span>QR действует</span>
                          <b>{formatCountdown(countdown)}</b>
                        </div>
                      )}
                      {sbpAppUrl && (
                        <a
                          href={sbpAppUrl}
                          className="btn btn-primary btn-block"
                          style={{ marginBottom: 10 }}
                        >
                          Открыть приложение банка
                        </a>
                      )}
                    </>
                  ) : (
                    <div style={{ marginTop: 12 }}>
                      <p className="pay-hint">
                        Перенаправим на защищённую страницу ЮKassa для оплаты картой Мир, Visa или Mastercard.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        disabled={payBusy || health.payments === 'off'}
                        onClick={() => void handleCardCheckout()}
                      >
                        {payBusy ? 'Переходим в ЮKassa…' : 'Оплатить картой · 799 ₽'}
                      </button>
                    </div>
                  )}

                  {payError && (
                    <div className="auth-error" style={{ marginTop: 12 }}>
                      {payError}
                    </div>
                  )}

                  {user && !user.trialUsed && !user.plan.active && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-block"
                      style={{ marginTop: 'auto' }}
                      disabled={trialBusy}
                      onClick={() => void onActivateTrial()}
                    >
                      {trialBusy ? 'Выдаём доступ…' : 'Активировать пробный период 3 дня (0 ₽)'}
                    </button>
                  )}

                  <p className="pay-fine">
                    Без автосписаний — подписка не продлевается автоматически.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {modal === 'cabinet' && user && (
        <div className="modal">
          <div className="modal-card cab-card">
            <button type="button" className="modal-x" aria-label="Закрыть" onClick={onClose}>
              <svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13" /></svg>
            </button>

            <div className="cab-top">
              <div className="cab-ava">{(user.login[0] || 'M').toUpperCase()}</div>
              <div className="cab-id">
                <h2>@{user.login}</h2>
                <span>{user.email || 'Аккаунт MIMIC'}</span>
              </div>
              <div className={`pill ${user.plan.active ? 'is-on' : ''}`}>
                {user.plan.active
                  ? user.plan.isTrial
                    ? `Пробный · ${remainingDays} дн.`
                    : `Активен · ${remainingDays} дн.`
                  : 'Нет доступа'}
              </div>
            </div>

            <div className="cab-grid">
              {/* Plan & Trial */}
              <div className="cab-box">
                <div className="cab-box-head">
                  <div className="label">доступ</div>
                  <b>
                    {user.plan.active
                      ? user.plan.isTrial
                        ? 'Пробный период (3 дня)'
                        : 'Подписка · 30 дней'
                      : 'Не активен'}
                  </b>
                </div>
                <div className="cab-plan-line">
                  {user.plan.active ? (
                    <>
                      Действует до <em>{formatDateRu(user.plan.until)}</em> (осталось {remainingDays} дн.).
                    </>
                  ) : !user.trialUsed ? (
                    <>Доступен бесплатный пробный период на {health.trialDays} дня — без привязки карты.</>
                  ) : (
                    <>Пробный период уже использован. Оформите подписку на 30 дней для запуска MIMIC.exe.</>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {!user.plan.active && !user.trialUsed && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={trialBusy}
                      onClick={() => void onActivateTrial()}
                    >
                      {trialBusy ? 'Активация…' : `Активировать ${health.trialDays} дня бесплатно`}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${user.plan.active || user.trialUsed ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => onSwitchModal('pay')}
                  >
                    {user.plan.active ? 'Продлить на 30 дней · 799 ₽' : 'Оформить подписку · 799 ₽'}
                  </button>
                </div>
              </div>

              {/* License Key & Device Lock */}
              <div className="cab-box cab-key">
                <div className="cab-box-head">
                  <div className="label">лицензия и привязка 1 пк</div>
                  {user.plan.active && user.key && (
                    <button
                      type="button"
                      className="copy-btn"
                      onClick={() => void handleCopyText(user.key!, 'Лицензионный ключ скопирован')}
                    >
                      Копировать ключ
                    </button>
                  )}
                </div>
                <code className={user.plan.active && user.key ? '' : 'is-locked'}>
                  {user.plan.active && user.key
                    ? user.key
                    : 'Ключ и загрузка MIMIC.exe появятся после активации пробного периода или оплаты.'}
                </code>
                <div style={{ marginTop: 10, fontSize: 12, color: '#8C8C8C' }}>
                  Устройство:{' '}
                  {user.boundDevice ? (
                    <span style={{ color: '#3FCF8E', fontFamily: 'var(--font-m)', fontSize: 11 }}>
                      {user.boundDevice.hostname} ({user.boundDevice.hwid}) · 1 / 1 ПК
                    </span>
                  ) : (
                    <span>0 / 1 ПК — привяжется автоматически при первом запуске MIMIC.exe</span>
                  )}
                </div>
              </div>

              {/* Download MIMIC.exe */}
              <div className="cab-box">
                <div className="cab-box-head">
                  <div className="label">скачать mimic.exe · windows 10/11</div>
                  <b>GUI + защита 1 ПК</b>
                </div>

                {user.plan.active ? (
                  <>
                    <div className="cab-presets">
                      {PRESET_SERVERS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          className={`cab-preset ${targetServer === p.addr ? 'is-sel' : ''}`}
                          onClick={() => setTargetServer(p.addr)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="cab-form-grid">
                      <label className="field" style={{ marginBottom: 0 }}>
                        <span>Сервер Minecraft</span>
                        <input
                          type="text"
                          value={targetServer}
                          onChange={(e) => setTargetServer(e.target.value)}
                          placeholder="mc.reallyworld.ru:25565"
                        />
                      </label>
                      <label className="field" style={{ marginBottom: 0 }}>
                        <span>Версия Minecraft</span>
                        <select value={mcVersion} onChange={(e) => setMcVersion(e.target.value)}>
                          {MC_VERSIONS.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field" style={{ marginBottom: 0 }}>
                        <span>Ник (необязательно)</span>
                        <input
                          type="text"
                          value={nick}
                          onChange={(e) => setNick(e.target.value)}
                          placeholder="Как в лаунчере"
                        />
                      </label>
                      <label className="field" style={{ marginBottom: 0 }}>
                        <span>HWID ПК (опционально)</span>
                        <input
                          type="text"
                          value={lockedHwid}
                          onChange={(e) => setLockedHwid(e.target.value)}
                          placeholder="Автопривязка 1 ПК"
                        />
                      </label>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 14, fontSize: 12, color: '#B4B4B4' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={sharedSession}
                          onChange={(e) => setSharedSession(e.target.checked)}
                        />
                        <span>Обход ReallyWorld / FunTime (1 сессия)</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={controlLock}
                          onChange={(e) => setControlLock(e.target.checked)}
                        />
                        <span>Control Lock (блок второго окна)</span>
                      </label>
                    </div>

                    {exeError && <div className="auth-error">{exeError}</div>}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ flex: '1 1 220px' }}
                        disabled={exeBusy}
                        onClick={() => void handleDownloadExe()}
                      >
                        {exeBusy ? 'Собираем MIMIC.exe…' : 'Скачать MIMIC.exe (Windows 10/11)'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleDownloadNodeScript}
                      >
                        macOS / Linux (.mjs)
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 12.5, color: '#8C8C8C', lineHeight: 1.55 }}>
                    Загрузка GUI-программы <b>MIMIC.exe</b> доступна с активным пробным периодом или подпиской.
                    Нажмите «Активировать {health.trialDays} дня бесплатно» выше — сборка откроется сразу.
                  </div>
                )}
              </div>
            </div>

            <div className="cab-foot">
              <span>Ключ вшит в ваш MIMIC.exe · передача файла другому ПК заблокирована</span>
              <button type="button" className="cab-logout" onClick={() => void handleLogout()}>
                Выйти из аккаунта
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
