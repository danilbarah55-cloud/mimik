import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MC_VERSIONS } from './shared/mcVersions';

type TabKey = 'session' | 'handoff' | 'versions' | 'exe';

interface TabEntry {
  countLabel: string;
  items: Array<{ name: string; desc: string; file: string }>;
}

const SERVER_PRESETS = [
  { label: 'ReallyWorld', value: 'mc.reallyworld.ru:25565' },
  { label: 'FunTime', value: 'play.funtime.su:25565' },
  { label: 'VimeWorld', value: 'vimeworld.net:25565' },
  { label: 'WinWorld', value: 'mc.winworld.su:25565' },
];

const MODE_TABS: Record<TabKey, TabEntry> = {
  session: {
    countLabel: '4 модуля',
    items: [
      {
        name: 'Единое подключение к серверу (1 TCP сокет)',
        desc: 'Client A держит реальную сессию с сервером. Когда входит Client B, мост передаёт ему слепок конфигурации и мира без создания второго сокета.',
        file: 'SharedSession.ts',
      },
      {
        name: 'Обход защиты ReallyWorld / FunTime / Velocity',
        desc: 'Исключает дублирование KeepAlive, Pong, Chunk Batch Received и синтетических телепортов — античит и прокси видят одного игрока.',
        file: 'RelayBypass.ts',
      },
      {
        name: 'Синхронизация Configuration → Play без DecoderException',
        desc: 'Корректно буферизирует переходы между серверами (Start Configuration) и не допускает смешивания пакетов до входа второго окна в мир.',
        file: 'PacketBridge.ts',
      },
      {
        name: 'Честная статистика и журнал моста',
        desc: 'Встроенный GUI отображает реальные подключения на :25565 (этот ПК) и :25566 (2-й ПК по LAN/VPN), без фейковых статусов.',
        file: 'LiveTelemetry.ts',
      },
    ],
  },
  handoff: {
    countLabel: '3 модуля',
    items: [
      {
        name: 'Мгновенное переключение по F8',
        desc: 'Нажатие F8 (работает прямо в окне Minecraft на Windows) или кнопки в GUI передаёт роль управляющего от Client A к Client B и обратно.',
        file: 'FocusControl.ts',
      },
      {
        name: 'Control Lock пассивного окна',
        desc: 'Второй клиент получает все движения и смену слота в реальном времени, а его клики и движение отфильтровываются мостом.',
        file: 'ControlLock.ts',
      },
      {
        name: 'Точная передача координат при смене роли',
        desc: 'При переключении активному клиенту сразу отправляется актуальная позиция персонажа, чтобы не возникал сдвиг или откат.',
        file: 'PositionSync.ts',
      },
    ],
  },
  versions: {
    countLabel: '3 модуля',
    items: [
      {
        name: 'Все версии Java Edition 1.8.9 – 1.21.11',
        desc: 'Таблицы пакетов Play/Config выверены для всех протоколов от 1.8.9 до 1.21.11; доступно автоопределение из handshake.',
        file: 'ProtoSpecs.ts',
      },
      {
        name: 'Запуск программы только на 1 ПК',
        desc: 'MIMIC.exe работает только у управляющего. Второй компьютер просто заходит в Minecraft на IP управляющего:25566 без установки софта.',
        file: 'LocalBridge.ts',
      },
      {
        name: 'Пресеты и опциональная подмена ника',
        desc: 'Быстрый выбор популярных серверов или любой свой адрес, а также возможность зафиксировать ник в параметрах сборки.',
        file: 'ServerPresets.ts',
      },
    ],
  },
  exe: {
    countLabel: '3 модуля',
    items: [
      {
        name: 'Нативное окно управления в MIMIC.exe',
        desc: 'Двойной клик по MIMIC.exe открывает панель с готовым IP управляющего (для 2-го ПК по Wi-Fi, LAN или Radmin VPN).',
        file: 'MIMIC.exe',
      },
      {
        name: 'Привязка .exe к ПК управляющего',
        desc: 'Файл программы привязывается к вашему HWID, а второй компьютер подключается как обычный игрок к порту :25566.',
        file: 'SinglePcLock.ts',
      },
      {
        name: 'Скрипт для macOS и Linux',
        desc: 'Помимо Windows .exe можно скачать облегчённый bridge-скрипт mimic-node.mjs с тем же обходом двух ПК.',
        file: 'mimic-node.mjs',
      },
    ],
  },
};

const TAB_LABELS: Array<{ key: TabKey; label: string }> = [
  { key: 'session', label: 'Обход и 1 сессия' },
  { key: 'handoff', label: 'Передача по F8' },
  { key: 'versions', label: 'Версии и порты' },
  { key: 'exe', label: 'GUI в MIMIC.exe' },
];

export function App() {
  const [activeClient, setActiveClient] = useState<'A' | 'B'>('A');
  const [flashTarget, setFlashTarget] = useState<'A' | 'B' | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('session');

  const [targetServer, setTargetServer] = useState('mc.reallyworld.ru:25565');
  const [mcVersion, setMcVersion] = useState('auto');
  const [nickname, setNickname] = useState('');
  const [overrideNickname, setOverrideNickname] = useState(false);
  const [sharedSession, setSharedSession] = useState(true);
  const [controlLock, setControlLock] = useState(true);
  const [downloadingExe, setDownloadingExe] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);

  const lastScrollYRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastVisible(false), 3200);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(1, Math.max(0, y / max)));
      setNavScrolled(y > 24);
      if (y > 220 && y > lastScrollYRef.current + 12) {
        setNavHidden(true);
      } else if (y < lastScrollYRef.current - 12 || y < 120) {
        setNavHidden(false);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const triggerHandoff = useCallback(() => {
    setActiveClient((prev) => {
      const next = prev === 'A' ? 'B' : 'A';
      setFlashTarget(next);
      window.setTimeout(() => setFlashTarget(null), 600);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        triggerHandoff();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerHandoff]);

  const buildExeQuery = () => {
    const params = new URLSearchParams({
      target: targetServer.trim() || 'mc.reallyworld.ru:25565',
      mcVersion,
      sharedSession: sharedSession ? '1' : '0',
      controlLock: controlLock ? '1' : '0',
      singlePcOnly: '1',
    });
    const cleanNick = nickname.trim();
    if (overrideNickname && cleanNick) {
      params.set('nick', cleanNick);
      params.set('overrideNick', '1');
    }
    return params.toString();
  };

  const handleDownloadExe = async () => {
    const cleanTarget = targetServer.trim();
    if (!cleanTarget) {
      showToast('Укажите адрес сервера Minecraft (например, mc.reallyworld.ru:25565)');
      return;
    }
    setDownloadingExe(true);
    try {
      const res = await fetch(`/api/windows-exe/download?${buildExeQuery()}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(errBody.error || 'Не удалось собрать MIMIC.exe');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'MIMIC.exe';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast('Сборка MIMIC.exe загружается — запустите файл на Windows');
    } catch {
      showToast('Ошибка при скачивании MIMIC.exe');
    } finally {
      setDownloadingExe(false);
    }
  };

  const activeTabData = MODE_TABS[activeTab];
  const nodeRunCmd = `node mimic-node.mjs --target ${targetServer.trim() || 'mc.reallyworld.ru:25565'} --mc-version ${mcVersion}${sharedSession ? '' : ' --no-shared'}${controlLock ? '' : ' --no-lock'}`;

  return (
    <>
      <div className="scroll-progress" style={{ transform: `scaleX(${scrollProgress})` }} />

      {/* TOP BAR: Strictly 3 zones */}
      <header className={`nav ${navScrolled ? 'is-scrolled' : ''} ${navHidden ? 'is-hidden' : ''} ${menuOpen ? 'menu-open' : ''}`}>
        <div className="wrap nav-inner">
          <a href="#top" className="brand" aria-label="MIMIC">
            <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 17V7l7 6 7-6v10" />
            </svg>
            <span className="brand-text">MIMIC</span>
          </a>

          <nav className="nav-links" aria-label="Разделы">
            <a href="#how" onClick={() => setMenuOpen(false)}>Как работает</a>
            <a href="#download" onClick={() => setMenuOpen(false)}>Скачать</a>
            <a href="#modes" onClick={() => setMenuOpen(false)}>Механика</a>
            <a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a>
          </nav>

          <div className="nav-actions">
            <a href="#download" className="btn btn-primary btn-sm" onClick={() => setMenuOpen(false)}>
              Скачать .exe
            </a>
            <button
              type="button"
              className="burger"
              aria-label="Меню"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section className="hero" id="top">
          <div className="wrap hero-inner">
            <div>
              <div className="hero-meta-line">
                <span className="acc">Бесплатно и без регистрации</span>
                <span>·</span>
                <span>Windows 10/11 (.exe) и macOS</span>
                <span>·</span>
                <span>1.8.9–1.21.11</span>
              </div>

              <h1 className="hero-title">
                <span className="line">Играй в два окна.</span>
                <span className="line">
                  Управляй <em>в один клик.</em>
                </span>
              </h1>

              <p className="hero-sub">
                Запускай два клиента Minecraft на одном аккаунте, пока второе окно наблюдает за игрой без
                лишних нажатий. Сервер видит ровно одно подключение, а клавиша <b>F8</b> мгновенно передаёт
                управление.
              </p>

              <div className="hero-cta">
                <a href="#download" className="btn btn-primary btn-lg">
                  Скачать MIMIC.exe бесплатно
                  <svg viewBox="0 0 16 16"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
                </a>
                <button type="button" className="btn btn-ghost btn-lg" onClick={triggerHandoff}>
                  Проверить F8 справа
                </button>
              </div>

              <p className="hero-note">
                Без привязки Google и без оплаты — готовая сборка для Windows с встроенным окном управления.
              </p>
            </div>

            {/* INTERACTIVE DEMO WINDOW */}
            <div className="hero-visual">
              <div className="gui-window">
                <div className="gui-bar">
                  <div className="gui-name">
                    <svg viewBox="0 0 24 24"><path d="M5 17V7l7 6 7-6v10" /></svg>
                    <span>MIMIC · GUI</span>
                  </div>
                  <div className="gui-hint">1 сокет на сервере</div>
                </div>

                <div className="sync-body">
                  <div className={`dev ${activeClient === 'A' ? 'is-master' : ''} ${flashTarget === 'A' ? 'is-flash' : ''}`}>
                    <div className="dev-head">
                      <div className="dev-ico">
                        <svg viewBox="0 0 24 24">
                          <rect x="3" y="4" width="18" height="12" rx="2" />
                          <path d="M8 20h8M12 16v4" />
                        </svg>
                      </div>
                      <div className="dev-title">
                        <span>Client A — Основное окно</span>
                        <em>127.0.0.1:25565</em>
                      </div>
                      <span className={`dev-role ${activeClient === 'A' ? 'is-master' : ''}`}>
                        {activeClient === 'A' ? 'управляющий' : 'наблюдение'}
                      </span>
                    </div>
                    <div className="dev-rows">
                      <div className="dev-row">
                        <span>Сервер</span>
                        <b className="mono">{targetServer || 'mc.reallyworld.ru:25565'}</b>
                      </div>
                      <div className="dev-row">
                        <span>Управление</span>
                        <b>{activeClient === 'A' ? 'Активно' : 'Заблокировано'}</b>
                      </div>
                      <div className="dev-row">
                        <span>Подключение</span>
                        <b>Общая сессия</b>
                      </div>
                    </div>
                  </div>

                  <div className="sync-link">
                    <i />
                    <span>общая сессия · F8</span>
                    <i />
                  </div>

                  <div className={`dev ${activeClient === 'B' ? 'is-master' : ''} ${flashTarget === 'B' ? 'is-flash' : ''}`}>
                    <div className="dev-head">
                      <div className="dev-ico">
                        <svg viewBox="0 0 24 24">
                          <rect x="3" y="4" width="18" height="12" rx="2" />
                          <path d="M8 20h8M12 16v4" />
                        </svg>
                      </div>
                      <div className="dev-title">
                        <span>Client B — Второй ПК (без .exe)</span>
                        <em>&lt;IP_ПК_1&gt;:25566</em>
                      </div>
                      <span className={`dev-role ${activeClient === 'B' ? 'is-master' : ''}`}>
                        {activeClient === 'B' ? 'управляющий' : 'наблюдение'}
                      </span>
                    </div>
                    <div className="dev-rows">
                      <div className="dev-row">
                        <span>Режим</span>
                        <b>{activeClient === 'B' ? 'Управляет миром' : 'Только просмотр'}</b>
                      </div>
                      <div className="dev-row">
                        <span>Управление</span>
                        <b>{activeClient === 'B' ? 'Активно' : 'Заблокировано'}</b>
                      </div>
                      <div className="dev-row">
                        <span>Античит / Прокси</span>
                        <b>1 игрок · OK</b>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="handoff"
                  aria-pressed={activeClient === 'B'}
                  onClick={triggerHandoff}
                >
                  <svg viewBox="0 0 24 24">
                    <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
                  </svg>
                  Передать управление ({activeClient === 'A' ? 'A → B' : 'B → A'}) · F8
                </button>

                <div className="gui-status">
                  <span>Control Lock: {controlLock ? 'ВКЛ' : 'ВЫКЛ'}</span>
                  <span>Обход 2 окон: {sharedSession ? 'ВКЛ' : 'ВЫКЛ'}</span>
                  <span>MIMIC.exe</span>
                </div>
              </div>
              <p className="sync-hint">Интерактивный макет: нажмите кнопку выше или клавишу F8</p>
            </div>
          </div>

          <div className="wrap hero-stats">
            <div className="stat">
              <b>2 окна · 1 аккаунт</b>
              <span>Одновременно в одном мире</span>
            </div>
            <div className="stat">
              <b>1 сокет к серверу</b>
              <span>Сервер не видит второе окно</span>
            </div>
            <div className="stat">
              <b>1.8.9 – 1.21.11</b>
              <span>Поддержка всех версий Minecraft</span>
            </div>
            <div className="stat">
              <b>0 ₽ · без входа</b>
              <span>Скачивание MIMIC.exe в один клик</span>
            </div>
          </div>
        </section>

        {/* 01 HOW IT WORKS */}
        <section className="section" id="how">
          <div className="wrap">
            <div className="sec-head">
              <div className="sec-kicker">01. Как это работает</div>
              <h2>
                От скачивания до входа двумя окнами — <em>за одну минуту.</em>
              </h2>
              <p className="sec-lead">
                Никаких консольных команд и ручных настроек. Все порты и обход уже встроены в единый
                файл MIMIC.exe.
              </p>
            </div>

            <div className="steps">
              <div className="step">
                <div className="step-num">01.</div>
                <h3>Настройте и скачайте</h3>
                <p>
                  Выберите сервер (ReallyWorld, FunTime, VimeWorld или свой) и версию Minecraft ниже —
                  скачайте готовый MIMIC.exe без регистрации.
                </p>
              </div>
              <div className="step">
                <div className="step-num">02.</div>
                <h3>Запустите MIMIC.exe</h3>
                <p>
                  Откроется отдельное окно управления на вашем ПК с готовыми адресами для двух
                  клиентов и журналом подключений.
                </p>
              </div>
              <div className="step">
                <div className="step-num">03.</div>
                <h3>Зайдите с 1 или 2 компьютеров</h3>
                <p>
                  Программа запускается только у управляющего (127.0.0.1:25565). На втором ПК ничего
                  ставить не нужно — игрок просто заходит на &lt;IP_управляющего&gt;:25566.
                </p>
              </div>
              <div className="step">
                <div className="step-num">04.</div>
                <h3>Переключайте по F8</h3>
                <p>
                  Главное окно играет, второе окно синхронно показывает мир. Нажмите F8 — и
                  управление сразу перейдёт ко второму клиенту.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 02 FREE DOWNLOAD CONFIGURATOR */}
        <section className="section" id="download">
          <div className="wrap">
            <div className="sec-head">
              <div className="sec-kicker">02. Скачать бесплатно</div>
              <h2>
                Соберите и скачайте <em>MIMIC.exe прямо сейчас.</em>
              </h2>
              <p className="sec-lead">
                Параметры сразу вшиваются в файл, но их также можно менять в любой момент внутри GUI
                самого MIMIC.exe.
              </p>
            </div>

            <div className="dl-card">
              <div className="dl-form">
                <div className="dl-field">
                  <label htmlFor="cfgTarget">Быстрый выбор или свой адрес сервера Minecraft</label>
                  <div className="presets-row">
                    {SERVER_PRESETS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        className={`preset-btn ${targetServer.trim().toLowerCase() === p.value ? 'is-active' : ''}`}
                        onClick={() => setTargetServer(p.value)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <input
                    id="cfgTarget"
                    type="text"
                    className="mono"
                    value={targetServer}
                    onChange={(e) => setTargetServer(e.target.value)}
                    placeholder="mc.reallyworld.ru:25565"
                  />
                </div>

                <div className="dl-grid-2">
                  <div className="dl-field">
                    <label htmlFor="cfgVersion">Версия Minecraft</label>
                    <select
                      id="cfgVersion"
                      className="mono"
                      value={mcVersion}
                      onChange={(e) => setMcVersion(e.target.value)}
                    >
                      {MC_VERSIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="dl-field">
                    <label htmlFor="cfgNick">Подмена ника (необязательно)</label>
                    <input
                      id="cfgNick"
                      type="text"
                      className="mono"
                      maxLength={16}
                      value={nickname}
                      onChange={(e) => {
                        setNickname(e.target.value);
                        if (e.target.value.trim() && !overrideNickname) {
                          setOverrideNickname(true);
                        }
                      }}
                      placeholder="Оставить ник из лаунчера"
                    />
                  </div>
                </div>

                <div className="dl-checks">
                  <label className="dl-chk">
                    <input
                      type="checkbox"
                      checked={sharedSession}
                      onChange={(e) => setSharedSession(e.target.checked)}
                    />
                    <span>
                      Обход 2 подключений (1 сокет на сервере)
                      <small>Обязательно для ReallyWorld, FunTime и VimeWorld — сервер не обнаружит второе окно.</small>
                    </span>
                  </label>

                  <label className="dl-chk">
                    <input
                      type="checkbox"
                      checked={controlLock}
                      onChange={(e) => setControlLock(e.target.checked)}
                    />
                    <span>
                      Control Lock второго окна
                      <small>Пассивный клиент видит игру и не отправляет лишних пакетов до нажатия F8.</small>
                    </span>
                  </label>
                </div>
              </div>

              <div className="dl-side">
                <div>
                  <div className="dl-summary-list">
                    <div className="dl-sum-row">
                      <span>Целевой сервер</span>
                      <b className="mono">{targetServer.trim() || 'mc.reallyworld.ru:25565'}</b>
                    </div>
                    <div className="dl-sum-row">
                      <span>Версия</span>
                      <b className="mono">{mcVersion === 'auto' ? 'Авто' : mcVersion}</b>
                    </div>
                    <div className="dl-sum-row">
                      <span>Client A / Client B</span>
                      <b className="mono">127.0.0.1:25565 / :25566</b>
                    </div>
                    <div className="dl-sum-row">
                      <span>Режим обхода</span>
                      <b>{sharedSession ? '1 сессия (Стелс)' : 'Прямой (2 сокета)'}</b>
                    </div>
                    <div className="dl-sum-row">
                      <span>Доступ</span>
                      <b style={{ color: 'var(--green)' }}>Бесплатно</b>
                    </div>
                  </div>
                </div>

                <div className="dl-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-block"
                    disabled={downloadingExe}
                    onClick={() => void handleDownloadExe()}
                  >
                    {downloadingExe ? 'Собираем MIMIC.exe…' : 'Скачать MIMIC.exe (Windows)'}
                    <svg viewBox="0 0 16 16"><path d="M8 2v9M4 7l4 4 4-4M2 14h12" /></svg>
                  </button>

                  <a
                    href="/api/node-script/download"
                    download="mimic-node.mjs"
                    className="btn btn-ghost btn-block"
                    onClick={() => showToast('Скачивается mimic-node.mjs для macOS / Linux')}
                  >
                    Скачать для macOS / Linux (.mjs)
                  </a>

                  <div className="dl-cmd" title="Команда запуска для macOS / Linux">
                    {nodeRunCmd}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 03 ARCHITECTURE */}
        <section className="section" id="modes">
          <div className="wrap">
            <div className="sec-head centered">
              <div className="sec-kicker">03. Механика моста</div>
              <h2>
                Почему сервер видит <em>только одно подключение.</em>
              </h2>
              <p className="sec-lead">
                Локальный мост управляет протоколом на уровне пакетов и не пропускает дубликаты от
                второго клиента.
              </p>
            </div>

            <div className="tabs-wrap">
              <div className="tabs" role="tablist">
                {TAB_LABELS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === t.key}
                    className={`tab ${activeTab === t.key ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(t.key)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-bar">
                <div className="panel-title">
                  {TAB_LABELS.find((t) => t.key === activeTab)?.label}
                </div>
                <div className="panel-count">{activeTabData.countLabel}</div>
              </div>

              <div>
                {activeTabData.items.map((item) => (
                  <div className="pmod" key={item.name}>
                    <div>
                      <div className="pmod-name">{item.name}</div>
                      <div className="pmod-desc">{item.desc}</div>
                    </div>
                    <div className="pmod-file">{item.file}</div>
                  </div>
                ))}
              </div>

              <div className="panel-foot">
                <span>
                  <kbd>F8</kbd> переключение активного окна (Client A ↔ Client B)
                </span>
                <span>127.0.0.1:25565 · 127.0.0.1:25566</span>
              </div>
            </div>
          </div>
        </section>

        {/* 04 FEATURES & COMPARISON */}
        <section className="section" id="features">
          <div className="wrap">
            <div className="sec-head">
              <div className="sec-kicker">04. Возможности</div>
              <h2>
                Стабильная связка <em>без лишних настроек.</em>
              </h2>
            </div>

            <div className="feature-grid" style={{ marginBottom: 42 }}>
              <div className="fcard is-wide">
                <h3>Невидимое второе окно (1 TCP сокет к серверу)</h3>
                <p>
                  В отличие от обычного запуска двух клиентов, второе окно не открывает нового соединения
                  с игровым сервером и не отправляет повторных KeepAlive, Pong или Chunk Batch пакетов.
                  Для сервера и античита играет ровно один клиент.
                </p>
              </div>
              <div className="fcard">
                <h3>Передача по F8 прямо в игре</h3>
                <p>
                  Глобальный перехват F8 в Windows работает даже когда свёрнут браузер и открыт Minecraft.
                </p>
              </div>
              <div className="fcard">
                <h3>Control Lock второго окна</h3>
                <p>
                  Пассивное окно отображает мир, инвентарь, чат и позицию, а случайные клики не уходят на сервер.
                </p>
              </div>
              <div className="fcard">
                <h3>Нативное окно GUI в MIMIC.exe</h3>
                <p>
                  Видны реальные подключения 127.0.0.1:25565 и :25566, смена сервера, версий и журнал событий.
                </p>
              </div>
              <div className="fcard">
                <h3>Работает с лобби и переходами</h3>
                <p>
                  Переходы между хабом и режимами (Start Configuration / Respawn) корректно пересылаются обоим окнам.
                </p>
              </div>
            </div>

            <div className="cmp-scroll">
              <div className="cmp">
                <div className="cmp-row cmp-head">
                  <div>Сравнение</div>
                  <div>Обычный перезаход вручную</div>
                  <div className="is-us">MIMIC.exe</div>
                </div>
                <div className="cmp-row">
                  <div>Подключения на сервере</div>
                  <div>2 сокета — мгновенный кик за двойной вход</div>
                  <div className="cmp-us">1 сокет — сервер видит одного игрока</div>
                </div>
                <div className="cmp-row">
                  <div>Переключение управления</div>
                  <div>Выход из игры, повторная авторизация и очередь</div>
                  <div className="cmp-us">Мгновенно по клавише F8 без выхода</div>
                </div>
                <div className="cmp-row">
                  <div>Поведение второго окна</div>
                  <div>Не синхронизировано с основным</div>
                  <div className="cmp-us">Живой просмотр мира + Control Lock</div>
                </div>
                <div className="cmp-row">
                  <div>Интерфейс на Windows</div>
                  <div>Командная строка и ручные скрипты</div>
                  <div className="cmp-us">Готовый файл MIMIC.exe с GUI</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 05 FAQ */}
        <section className="section" id="faq">
          <div className="wrap faq-wrap">
            <div className="sec-head">
              <div className="sec-kicker">05. Вопросы</div>
              <h2>
                Частые вопросы <em>о MIMIC.</em>
              </h2>
            </div>

            <div className="faq">
              <details open>
                <summary>
                  Почему сервер не обнаруживает два подключения?
                  <span className="plus" />
                </summary>
                <div className="faq-body">
                  При включённой опции общей сессии MIMIC.exe открывает ровно один TCP-сокет до игрового
                  сервера. Первый клиент проходит вход, а второй подключается локально внутри памяти моста:
                  мост отфильтровывает дублирующиеся KeepAlive, Pong, Chunk Batch ack и телепорты.
                </div>
              </details>

              <details>
                <summary>
                  Как играть с 2 компьютеров, запуская MIMIC.exe только на одном?
                  <span className="plus" />
                </summary>
                <div className="faq-body">
                  Запустите MIMIC.exe только на компьютере управляющего. Вы заходите в Minecraft на
                  127.0.0.1:25565. На втором компьютере программу запускать не нужно — второй игрок
                  просто открывает Minecraft и подключается по вашему IP из окна программы (например,
                  192.168.1.42:25566 по Wi-Fi или IP Radmin VPN). Для игры с одного ПК подойдёт 127.0.0.1:25566.
                </div>
              </details>

              <details>
                <summary>
                  Нужно ли регистрироваться или оплачивать подписку?
                  <span className="plus" />
                </summary>
                <div className="faq-body">
                  Нет — сейчас сборка MIMIC.exe и скрипт для macOS/Linux доступны для скачивания
                  бесплатно и без входа в аккаунт.
                </div>
              </details>

              <details>
                <summary>
                  Какие версии Minecraft поддерживаются и что делать при ошибке DecoderException?
                  <span className="plus" />
                </summary>
                <div className="faq-body">
                  Поддерживаются все основные версии с 1.8.9 по 1.21.11. Важно, чтобы оба окна Minecraft
                  заходили на одной и той же версии игры. По умолчанию в настройках стоит режим «Авто».
                </div>
              </details>

              <details>
                <summary>
                  Что делать, если Windows SmartScreen предупреждает о новом .exe файле?
                  <span className="plus" />
                </summary>
                <div className="faq-body">
                  Так как файл собирается персонально под ваши настройки без платной цифровой подписи
                  издателя, Windows может показать экран защиты. Нажмите «Подробнее» → «Выполнить в любом
                  случае».
                </div>
              </details>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="footer">
        <div className="wrap">
          <div className="footer-top">
            <div className="footer-brand">
              <a href="#top" className="brand">
                <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 17V7l7 6 7-6v10" />
                </svg>
                <span className="brand-text">MIMIC</span>
              </a>
              <p>
                Локальный мост для синхронизации двух клиентов Minecraft на одном аккаунте, единая
                сессия и переключение по F8.
              </p>
            </div>

            <div className="footer-cols">
              <div className="fcol">
                <h4>Разделы</h4>
                <a href="#how">Как работает</a>
                <a href="#modes">Механика обхода</a>
                <a href="#features">Возможности</a>
              </div>
              <div className="fcol">
                <h4>Файлы</h4>
                <a href="#download">Скачать MIMIC.exe</a>
                <a href="/api/node-script/download" download="mimic-node.mjs">Скачать для macOS / Linux</a>
                <a href="#faq">Частые вопросы</a>
              </div>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© 2026 MIMIC · Не связано с Mojang AB или Microsoft.</span>
            <span>Windows 10/11 (.exe) · macOS / Linux (.mjs)</span>
          </div>
        </div>
      </footer>

      <div className={`toast ${toastVisible ? 'is-on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </>
  );
}

export default App;
