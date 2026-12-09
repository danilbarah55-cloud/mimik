export const WINDOWS_EMBEDDED_GUI_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MIMIC — Панель управления</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #000000;
      --surface: #080808;
      --surface-2: #0d0d0d;
      --surface-active: #141414;
      --bar: #060606;
      --border: rgba(255, 255, 255, 0.1);
      --border-2: rgba(255, 255, 255, 0.2);
      --text: #f2f2f2;
      --muted: #9e9e9e;
      --dim: #6e6e6e;
      --green: #3fcf8e;
      --warn: #f59e0b;
      --red: #f87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .mono {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .wrap { max-width: 1020px; margin: 0 auto; padding: 20px 20px 28px; }
    .topbar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 14px; padding-bottom: 14px; margin-bottom: 16px; border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; }
    .brand-logo { display: inline-flex; align-items: center; gap: 8px; }
    .brand-logo svg { width: 20px; height: 20px; fill: none; stroke: #f2f2f2; stroke-width: 2; stroke-linecap: round; }
    .brand-title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
    .brand-meta { font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .sep { color: #3a3a3a; }
    .top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

    button {
      font-family: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer;
      border-radius: 8px; height: 34px; padding: 0 14px; border: 1px solid transparent;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      white-space: nowrap; transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
    }
    button:active { transform: translateY(1px); }
    .btn-primary { background: #f2f2f2; color: #080808; border-color: #f2f2f2; font-weight: 600; }
    .btn-primary:hover { background: #ffffff; }
    .btn-secondary { background: #141414; border-color: var(--border-2); color: #e8e8e8; }
    .btn-secondary:hover { background: #1d1d1d; border-color: rgba(255,255,255,0.3); }
    .btn-quiet { background: var(--surface); border-color: var(--border); color: var(--muted); height: 30px; padding: 0 10px; font-size: 11.5px; }
    .btn-quiet:hover { color: var(--text); border-color: var(--border-2); }

    .guide-bar {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
      border: 1px solid var(--border); border-radius: 10px; overflow: hidden;
      background: var(--surface); margin-bottom: 14px;
    }
    @media (max-width: 760px) { .guide-bar { grid-template-columns: 1fr; } }
    .guide-step {
      padding: 11px 15px; border-right: 1px solid var(--border); font-size: 12px; color: var(--muted);
    }
    .guide-step:last-child { border-right: 0; }
    @media (max-width: 760px) {
      .guide-step { border-right: 0; border-bottom: 1px solid var(--border); }
      .guide-step:last-child { border-bottom: 0; }
    }
    .guide-step strong { color: var(--text); font-weight: 600; display: block; margin-bottom: 2px; font-size: 12.5px; }

    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; overflow: hidden; margin-bottom: 14px;
    }
    .summary {
      padding: 12px 18px; border-bottom: 1px solid var(--border); background: var(--bar);
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; font-size: 12.5px;
    }
    .live-ind { display: inline-flex; align-items: center; gap: 8px; }
    .live-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dim); flex-shrink: 0; }
    .live-dot.is-on { background: var(--green); }

    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    @media (max-width: 760px) { .grid-2 { grid-template-columns: 1fr; } }
    .col {
      padding: 18px; display: flex; flex-direction: column; justify-content: space-between; gap: 14px;
      background: var(--surface); border-bottom: 1px solid var(--border); transition: background 0.2s;
    }
    @media (min-width: 761px) {
      .col:first-child { border-right: 1px solid var(--border); }
      .col { border-bottom: 0; }
    }
    .col.active-conn { background: var(--surface-active); }
    .col-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .col-title { font-size: 15px; font-weight: 600; letter-spacing: -0.015em; margin: 0 0 2px; }
    .col-sub { font-size: 12px; color: var(--dim); margin: 0; }
    .state-txt { font-size: 11.5px; font-weight: 600; color: var(--dim); white-space: nowrap; }
    .state-txt.is-master { color: var(--green); }
    .state-txt.is-online { color: var(--text); }

    .ip-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .ip-val { font-size: 22px; font-weight: 600; letter-spacing: -0.02em; color: var(--text); }
    .btn-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

    .telemetry {
      padding-top: 11px; border-top: 1px solid rgba(255,255,255,0.06);
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 11.5px; color: var(--dim);
    }
    .telemetry strong { color: #d8d8d8; font-weight: 500; }

    .handoff {
      padding: 16px 18px; background: var(--bar); border-top: 1px solid var(--border);
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px;
    }
    .checks { display: flex; flex-direction: column; gap: 10px; flex: 1; min-width: 260px; }
    label.chk { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 500; color: #e8e8e8; cursor: pointer; user-select: none; }
    input[type="checkbox"] { width: 15px; height: 15px; accent-color: #3fcf8e; cursor: pointer; }
    .chk-hint { margin: 2px 0 0 23px; font-size: 11.5px; color: var(--dim); }

    .form-strip {
      padding: 16px 18px; border-top: 1px solid var(--border); background: var(--surface-2);
      display: grid; grid-template-columns: 5fr 3fr 4fr auto; gap: 12px; align-items: end;
    }
    @media (max-width: 860px) { .form-strip { grid-template-columns: 1fr; } }
    .field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 11.5px; color: var(--muted); }
    .presets { display: flex; gap: 8px; flex-wrap: wrap; }
    .presets button { background: none; border: 0; padding: 0; height: auto; font-size: 11.5px; font-weight: 500; color: var(--dim); }
    .presets button:hover { color: var(--text); }
    .presets button.sel { color: var(--green); text-decoration: underline; text-underline-offset: 4px; }
    input[type="text"], select {
      width: 100%; height: 36px; padding: 0 11px; border-radius: 8px;
      background: #040404; border: 1px solid var(--border); color: var(--text);
      font-size: 12.5px; outline: none; transition: border-color 150ms ease;
    }
    input:focus, select:focus { border-color: rgba(255, 255, 255, 0.42); }
    .save-feedback { font-size: 11.5px; color: var(--green); margin-left: 8px; opacity: 0; transition: opacity 150ms ease; }
    .save-feedback.is-on { opacity: 1; }

    .logs-box {
      height: 176px; overflow-y: auto; background: #040404; padding: 12px 18px;
      font-size: 11.5px; line-height: 1.65; border-top: 1px solid var(--border);
    }
    .log-empty { color: var(--dim); padding: 14px 0; }
    .log-line { display: flex; gap: 12px; }
    .log-ts { color: #525252; flex-shrink: 0; }
    .c-ok { color: var(--green); }
    .c-info { color: #e4e4e4; }
    .c-warn { color: var(--warn); }
    .c-err { color: var(--red); }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <div class="brand">
        <div class="brand-logo">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M9 5.5c8.5 4 6.5 17 15 21" />
            <path d="M23 5.5c-8.5 4-6.5 17-15 21" />
            <path d="M11.6 11.5h8.9M11.5 20.5h9" opacity=".55" />
          </svg>
          <h1 class="brand-title">MIMIC</h1>
        </div>
        <div class="brand-meta">
          <span id="buildLabel">Windows (.exe)</span>
          <span class="sep">·</span>
          <span id="lockModeText">Запуск только на 1 ПК · 2-й ПК без программы</span>
          <span class="sep">·</span>
          <span class="mono" id="hostLabel">Windows PC</span>
        </div>
      </div>
      <div class="top-actions">
        <span class="mono" style="font-size:11.5px;color:var(--dim);" id="hwidText">HWID: ...</span>
        <button type="button" class="btn-quiet mono" id="copyHwidBtn">Копировать HWID</button>
        <button type="button" class="btn-quiet mono" id="copyKeyBtn" style="display:none;">Ключ</button>
      </div>
    </header>

    <div class="guide-bar">
      <div class="guide-step">
        <strong>1. Управляющий (этот ПК)</strong>
        Зайдите в Minecraft на <span class="mono">127.0.0.1:25565</span>. Программа запущена только здесь.
      </div>
      <div class="guide-step">
        <strong>2. Второй ПК (без программы)</strong>
        На 2-м ПК ничего не запускайте — просто откройте Minecraft на <span class="mono" id="guideIpB">IP:25566</span>.
      </div>
      <div class="guide-step">
        <strong>3. Переключение по F8</strong>
        Управляющий играет, пассивный наблюдает. Клавиша <span class="mono">F8</span> передаёт контроль.
      </div>
    </div>

    <div class="card">
      <div class="summary">
        <div class="live-ind">
          <span class="live-dot" id="liveDot"></span>
          <span id="summaryStatus" class="c-info">Мост запущен — ждёт подключения Minecraft</span>
        </div>
        <span class="mono" style="font-size:11.5px;color:var(--dim);" id="bypassBadge">1 сокет на сервере · запуск только на этом ПК</span>
      </div>

      <div class="grid-2">
        <div class="col" id="colA">
          <div>
            <div class="col-head">
              <div>
                <h2 class="col-title" id="titleA">CLIENT A</h2>
                <p class="col-sub">Этот ПК (управляющий)</p>
              </div>
              <span id="statusA" class="state-txt">Ожидание входа · управляющий</span>
            </div>
            <div class="ip-row" style="margin-top:14px;">
              <span class="ip-val mono" id="ipA">127.0.0.1:25565</span>
              <div class="btn-row">
                <button type="button" class="btn-secondary" id="copyA">Копировать IP</button>
                <button type="button" class="btn-primary" id="focusA" style="display:none;">Передать сюда</button>
              </div>
            </div>
          </div>
          <div class="telemetry mono">
            <span>Активных подключений: <strong id="connsA">0</strong> · Всего: <strong id="totalA">0</strong></span>
            <span id="bytesA">0 B / 0 B</span>
          </div>
        </div>

        <div class="col" id="colB">
          <div>
            <div class="col-head">
              <div>
                <h2 class="col-title" id="titleB">CLIENT B</h2>
                <p class="col-sub">Второй ПК (запуск MIMIC не нужен) · LAN / Radmin VPN</p>
              </div>
              <span id="statusB" class="state-txt">Ожидание входа · наблюдение</span>
            </div>
            <div class="ip-row" style="margin-top:14px;">
              <span class="ip-val mono" id="ipB">127.0.0.1:25566</span>
              <div class="btn-row">
                <button type="button" class="btn-secondary" id="copyB">Копировать IP для 2-го ПК</button>
                <button type="button" class="btn-primary" id="focusB">Передать сюда</button>
              </div>
            </div>
            <div style="margin-top:8px;font-size:11.5px;color:var(--dim);display:flex;flex-wrap:wrap;gap:10px;align-items:center;" class="mono">
              <span id="ipBLocal">На одном ПК: 127.0.0.1:25566</span>
              <span class="presets" id="lanIpPicker"></span>
            </div>
          </div>
          <div class="telemetry mono">
            <span>Активных подключений: <strong id="connsB">0</strong> · Всего: <strong id="totalB">0</strong></span>
            <span id="bytesB">0 B / 0 B</span>
          </div>
        </div>
      </div>

      <div class="handoff">
        <div class="checks">
          <div>
            <label class="chk">
              <input type="checkbox" id="sharedSessionChk" checked />
              <span>Обход ReallyWorld / FunTime (1 сессия на 2 окна)</span>
            </label>
            <p class="chk-hint">Открывает ровно 1 сокет к серверу Minecraft — защита от двойного входа не срабатывает.</p>
          </div>
          <div>
            <label class="chk">
              <input type="checkbox" id="controlLockChk" checked />
              <span>Control Lock: блокировать ввод на пассивном клиенте</span>
            </label>
            <p class="chk-hint">Второе окно транслирует мир в реальном времени и не отправляет лишних пакетов на сервер.</p>
          </div>
        </div>
        <button type="button" class="btn-primary" id="switchBtn" style="height:38px;padding:0 18px;">
          Сменить управляющего (F8)
        </button>
      </div>

      <div class="form-strip">
        <div>
          <div class="field-head">
            <span>Целевой сервер</span>
            <div class="presets">
              <button type="button" data-srv="mc.reallyworld.ru:25565">ReallyWorld</button>
              <button type="button" data-srv="play.funtime.su:25565">FunTime</button>
              <button type="button" data-srv="vimeworld.net:25565">VimeWorld</button>
              <button type="button" data-srv="mc.winworld.su:25565">WinWorld</button>
            </div>
          </div>
          <input type="text" id="targetInput" class="mono" value="mc.reallyworld.ru:25565" />
        </div>

        <div>
          <div class="field-head">
            <span>Версия Minecraft</span>
            <span class="mono">1.8.9–1.21.11</span>
          </div>
          <select id="versionSelect" class="mono">
            <option value="auto">Авто (как в клиенте)</option>
            <option value="1.21.11">1.21.11</option>
            <option value="1.21.8">1.21.8</option>
            <option value="1.21.5">1.21.5</option>
            <option value="1.21.4">1.21.4</option>
            <option value="1.21.1">1.21.1</option>
            <option value="1.20.4">1.20.4</option>
            <option value="1.20.1">1.20.1</option>
            <option value="1.19.4">1.19.4</option>
            <option value="1.18.2">1.18.2</option>
            <option value="1.16.5">1.16.5</option>
            <option value="1.12.2">1.12.2</option>
            <option value="1.8.9">1.8.9</option>
          </select>
        </div>

        <div>
          <div class="field-head">
            <span>Никнейм (<span id="nickOwner">A</span>)</span>
            <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
              <input type="checkbox" id="overrideNickChk" />
              <span>Подменять</span>
            </label>
          </div>
          <input type="text" id="nickInput" class="mono" maxlength="16" placeholder="Без подмены" />
        </div>

        <div style="display:flex;align-items:center;">
          <button type="button" class="btn-secondary" id="applyCfgBtn" style="height:36px;">Применить</button>
          <span id="saveFeedback" class="save-feedback">Сохранено</span>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="summary" style="border-bottom:0;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-weight:600;color:#e8e8e8;">Журнал событий моста</span>
          <span class="mono" style="color:var(--dim);font-size:11.5px;" id="logCount">0</span>
        </div>
        <button type="button" class="btn-quiet" id="clearLogsBtn">Очистить</button>
      </div>
      <div class="logs-box mono" id="logsBox">
        <div class="log-empty">Пока нет подключений — добавьте 127.0.0.1:25565 в Minecraft.</div>
      </div>
    </div>
  </div>

  <script>
    const $ = (id) => document.getElementById(id);
    let latestState = null;
    let dirtyTimeout = null;
    let saveHideTimeout = null;

    function fmtBytes(b) {
      if (b < 1024) return b + ' B';
      if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
      return (b / 1048576).toFixed(2) + ' MB';
    }

    function fmtShortDate(ts) {
      try {
        return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
      } catch {
        return '';
      }
    }

    function copyText(btn, val, origText) {
      if (!val) return;
      navigator.clipboard.writeText(val).then(() => {
        btn.textContent = 'Скопировано';
        setTimeout(() => { btn.textContent = origText; }, 1400);
      }).catch(() => {});
    }

    function flashSaved() {
      const el = $('saveFeedback');
      el.classList.add('is-on');
      clearTimeout(saveHideTimeout);
      saveHideTimeout = setTimeout(() => el.classList.remove('is-on'), 1800);
    }

    let selectedLanIp = null;

    function render(s) {
      latestState = s;
      const isA = s.activeClient === 'CLIENT A';
      const anyConn = s.nodeA.activeConnections > 0 || s.nodeB.activeConnections > 0;
      const hostName = s.localAgent.hostname || 'Windows PC';
      const defaultLan = (s.localAgent && s.localAgent.lanIp) || '127.0.0.1';
      const allNets = (s.localAgent && Array.isArray(s.localAgent.lanIps)) ? s.localAgent.lanIps : [];
      if (!selectedLanIp || (allNets.length > 0 && !allNets.some((n) => n.ip === selectedLanIp))) {
        selectedLanIp = defaultLan;
      }
      const displayIpB = selectedLanIp + ':' + s.nodeB.listenPort;

      $('hwidText').textContent = 'HWID: ' + (s.hwid || '—');
      $('lockModeText').textContent = 'Запуск только на 1 ПК · 2-й ПК без программы';
      $('hostLabel').textContent = hostName + (s.localAgent.lastPlayer ? ' · ' + s.localAgent.lastPlayer : '');

      $('buildLabel').textContent = s.planUntil
        ? (s.planIsTrial ? 'Пробный · до ' : 'Лицензия · до ') + fmtShortDate(s.planUntil)
        : 'Windows (.exe) · Бесплатная сборка';

      if (s.licenseKey && s.licenseKey !== 'DEMO-LOCAL' && s.licenseKey !== 'MIMIC-FREE') {
        $('copyKeyBtn').style.display = 'inline-flex';
        $('copyKeyBtn').textContent = s.licenseKey;
      }

      $('liveDot').className = 'live-dot' + (anyConn ? ' is-on' : '');
      $('summaryStatus').textContent = anyConn
        ? 'Синхронизация активна — управление у ' + s.activeClient
        : 'Мост запущен на этом ПК — ждёт Minecraft';
      $('summaryStatus').className = anyConn ? 'c-ok' : 'c-info';
      $('bypassBadge').textContent = s.sharedSession
        ? '1 сокет на сервере · 2-й ПК без .exe'
        : 'Прямой режим · 2 сокета';

      $('ipA').textContent = '127.0.0.1:' + s.nodeA.listenPort;
      $('ipB').textContent = displayIpB;
      $('guideIpB').textContent = displayIpB;
      $('ipBLocal').textContent = 'На одном ПК: 127.0.0.1:' + s.nodeB.listenPort;

      const picker = $('lanIpPicker');
      picker.textContent = '';
      if (allNets.length > 1) {
        for (const item of allNets.slice(0, 4)) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = item.ip;
          b.title = item.name;
          if (item.ip === selectedLanIp) b.className = 'sel';
          b.onclick = () => {
            selectedLanIp = item.ip;
            render(latestState);
          };
          picker.appendChild(b);
        }
      }

      $('titleA').textContent = 'CLIENT A' + (s.nodeA.nickname ? ' · ' + s.nodeA.nickname : '');
      $('titleB').textContent = 'CLIENT B' + (s.nodeB.nickname ? ' · ' + s.nodeB.nickname : '');

      const aConn = s.nodeA.activeConnections > 0;
      const bConn = s.nodeB.activeConnections > 0;
      $('colA').className = 'col' + (isA ? ' active-conn' : '');
      $('colB').className = 'col' + (!isA ? ' active-conn' : '');

      const stA = $('statusA');
      stA.textContent = !aConn
        ? (isA ? 'Ожидание входа · роль: управляющий' : 'Ожидание входа · роль: наблюдение')
        : (isA ? 'В игре · управляет' : (s.controlLock ? 'В игре · только просмотр' : 'В игре · без блокировки'));
      stA.className = 'state-txt' + (isA && aConn ? ' is-master' : (aConn ? ' is-online' : ''));

      const stB = $('statusB');
      stB.textContent = !bConn
        ? (!isA ? 'Ожидание входа · роль: управляющий' : 'Ожидание входа · роль: наблюдение')
        : (!isA ? 'В игре · управляет' : (s.controlLock ? 'В игре · только просмотр' : 'В игре · без блокировки'));
      stB.className = 'state-txt' + (!isA && bConn ? ' is-master' : (bConn ? ' is-online' : ''));

      $('focusA').style.display = isA ? 'none' : 'inline-flex';
      $('focusB').style.display = !isA ? 'none' : 'inline-flex';

      $('connsA').textContent = String(s.nodeA.activeConnections);
      $('totalA').textContent = String(s.nodeA.totalConnections);
      $('bytesA').textContent = fmtBytes(s.nodeA.bytesIn) + ' / ' + fmtBytes(s.nodeA.bytesOut);

      $('connsB').textContent = String(s.nodeB.activeConnections);
      $('totalB').textContent = String(s.nodeB.totalConnections);
      $('bytesB').textContent = fmtBytes(s.nodeB.bytesIn) + ' / ' + fmtBytes(s.nodeB.bytesOut);

      $('sharedSessionChk').checked = Boolean(s.sharedSession);
      $('controlLockChk').checked = Boolean(s.controlLock);

      if (document.activeElement !== $('targetInput')) {
        $('targetInput').value = s.nodeA.targetServer || 'mc.reallyworld.ru:25565';
      }
      if (document.activeElement !== $('versionSelect')) {
        $('versionSelect').value = s.nodeA.mcVersion || 'auto';
      }
      const activeProf = isA ? s.nodeA : s.nodeB;
      $('nickOwner').textContent = isA ? 'A' : 'B';
      if (document.activeElement !== $('nickInput')) {
        $('nickInput').value = activeProf.nickname || '';
      }
      $('overrideNickChk').checked = Boolean(activeProf.overrideNickname);

      document.querySelectorAll('.presets button').forEach((btn) => {
        btn.className = btn.dataset.srv === $('targetInput').value.trim().toLowerCase() ? 'sel' : '';
      });

      const logs = s.logs || [];
      $('logCount').textContent = String(logs.length);
      const box = $('logsBox');
      box.textContent = '';
      if (logs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'log-empty';
        empty.textContent = 'Пока нет подключений — добавьте 127.0.0.1:25565 в Minecraft.';
        box.appendChild(empty);
      } else {
        for (const l of logs) {
          const row = document.createElement('div');
          row.className = 'log-line';
          const ts = document.createElement('span');
          ts.className = 'log-ts';
          ts.textContent = l.timestamp;
          const msg = document.createElement('span');
          msg.textContent = l.message;
          msg.className = l.level === 'success' ? 'c-ok' : l.level === 'warn' ? 'c-warn' : l.level === 'error' ? 'c-err' : (l.source === 'focus' ? 'c-ok' : '');
          row.appendChild(ts);
          row.appendChild(msg);
          box.appendChild(row);
        }
        box.scrollTop = box.scrollHeight;
      }
    }

    async function postFocus(client) {
      const r = await fetch('/api/focus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client,
          controlLock: $('controlLockChk').checked,
          sharedSession: $('sharedSessionChk').checked,
        }),
      });
      if (r.ok) render(await r.json());
    }

    async function syncCfg(showSave) {
      if (!latestState) return;
      const isA = latestState.activeClient === 'CLIENT A';
      const target = $('targetInput').value.trim() || 'mc.reallyworld.ru:25565';
      const mcVersion = $('versionSelect').value;
      const nick = $('nickInput').value.trim();
      const ov = $('overrideNickChk').checked;
      const body = {
        controlLock: $('controlLockChk').checked,
        sharedSession: $('sharedSessionChk').checked,
        nodeA: {
          targetServer: target,
          mcVersion,
          nickname: isA ? nick : latestState.nodeA.nickname,
          overrideNickname: isA ? ov : latestState.nodeA.overrideNickname,
        },
        nodeB: {
          targetServer: target,
          mcVersion,
          nickname: !isA ? nick : latestState.nodeB.nickname,
          overrideNickname: !isA ? ov : latestState.nodeB.overrideNickname,
        },
      };
      const r = await fetch('/api/sync/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (r.ok) {
        render(await r.json());
        if (showSave) flashSaved();
      }
    }

    function scheduleSync() {
      clearTimeout(dirtyTimeout);
      dirtyTimeout = setTimeout(() => syncCfg(false), 350);
    }

    $('copyHwidBtn').onclick = () => copyText($('copyHwidBtn'), latestState?.hwid || '', 'Копировать HWID');
    $('copyKeyBtn').onclick = () => copyText($('copyKeyBtn'), latestState?.licenseKey || '', latestState?.licenseKey || 'Ключ');
    $('copyA').onclick = () => copyText($('copyA'), $('ipA').textContent, 'Копировать IP');
    $('copyB').onclick = () => copyText($('copyB'), $('ipB').textContent, 'Копировать IP для 2-го ПК');
    $('focusA').onclick = () => postFocus('CLIENT A');
    $('focusB').onclick = () => postFocus('CLIENT B');
    $('switchBtn').onclick = () => postFocus();
    $('sharedSessionChk').onchange = () => syncCfg(true);
    $('controlLockChk').onchange = () => syncCfg(true);
    $('targetInput').oninput = scheduleSync;
    $('versionSelect').onchange = () => syncCfg(true);
    $('nickInput').oninput = scheduleSync;
    $('overrideNickChk').onchange = () => syncCfg(true);
    $('applyCfgBtn').onclick = () => syncCfg(true);
    $('clearLogsBtn').onclick = () => {
      fetch('/api/logs/clear', { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) render(d); })
        .catch(() => {});
    };

    document.querySelectorAll('.presets button').forEach((btn) => {
      btn.onclick = () => {
        $('targetInput').value = btn.dataset.srv;
        syncCfg(true);
      };
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F8' || e.key === 'F8') {
        e.preventDefault();
        postFocus();
      }
    });

    fetch('/api/state').then((r) => r.json()).then(render).catch(() => {});
    const es = new EventSource('/api/events');
    es.onmessage = (ev) => {
      try { render(JSON.parse(ev.data)); } catch {}
    };
  </script>
</body>
</html>`;
