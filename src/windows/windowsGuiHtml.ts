export const WINDOWS_EMBEDDED_GUI_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DualLink — Windows Edition</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #080A0E;
      --card: #0F1218;
      --card-active: #121722;
      --bar: #0B0E14;
      --border: #1C222D;
      --text: #F3F4F6;
      --muted: #7D8590;
      --sub: #C9D1D9;
      --blue: #2563EB;
      --blue-hover: #1D4ED8;
      --green: #4ADE80;
      --sky: #60A5FA;
      --red: #F87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .wrap { max-width: 1080px; margin: 0 auto; padding: 24px 20px 40px; }
    .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-title { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
    .meta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; margin-bottom: 16px; }
    .summary { padding: 14px 22px; border-bottom: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    @media (max-width: 780px) { .grid-2 { grid-template-columns: 1fr; } }
    .col { padding: 22px; display: flex; flex-direction: column; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--border); }
    @media (min-width: 781px) { .col:first-child { border-right: 1px solid var(--border); } .col { border-bottom: 0; } }
    .col.active-conn { background: var(--card-active); }
    .col-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .col-title { font-size: 16px; font-weight: 700; margin: 0 0 4px; }
    .col-sub { font-size: 12px; color: var(--muted); margin: 0; }
    .ip-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .ip-val { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
    .btn-row { display: flex; align-items: center; gap: 8px; }
    button {
      font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
      border-radius: 8px; height: 36px; padding: 0 14px; border: 1px solid transparent;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      white-space: nowrap; transition: background-color 150ms ease, border-color 150ms ease;
    }
    .btn-primary { background: var(--blue); color: #fff; }
    .btn-primary:hover { background: var(--blue-hover); }
    .btn-secondary { background: #19202D; border-color: #283244; color: #E6EDF3; }
    .btn-secondary:hover { background: #222B3C; }
    .btn-quiet { background: var(--bg); border-color: var(--border); color: var(--sub); height: 32px; padding: 0 10px; }
    .btn-quiet:hover { background: #161B24; }
    .telemetry { padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--muted); }
    .telemetry strong { color: #E6EDF3; font-weight: 600; }
    .handoff { padding: 16px 22px; background: var(--bar); border-top: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; }
    .checks { display: flex; flex-direction: column; gap: 10px; }
    label.chk { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 500; cursor: pointer; user-select: none; }
    input[type="checkbox"] { width: 15px; height: 15px; accent-color: #3B82F6; cursor: pointer; }
    .chk-hint { margin: 2px 0 0 23px; font-size: 12px; color: var(--muted); }
    .form-strip { padding: 20px 22px; border-top: 1px solid var(--border); display: grid; grid-template-columns: 5fr 3fr 4fr; gap: 16px; align-items: end; }
    @media (max-width: 820px) { .form-strip { grid-template-columns: 1fr; } }
    .field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 12px; color: #9CA3AF; }
    .presets { display: flex; gap: 10px; }
    .presets button { background: none; border: 0; padding: 0; height: auto; font-size: 12px; font-weight: 500; color: var(--muted); }
    .presets button.sel { color: var(--sky); text-decoration: underline; text-underline-offset: 4px; }
    input[type="text"], input[type="number"], select {
      width: 100%; height: 38px; padding: 0 12px; border-radius: 8px;
      background: var(--bg); border: 1px solid var(--border); color: var(--text);
      font-size: 13px; outline: none;
    }
    input:focus, select:focus { border-color: #3B82F6; }
    .logs-box { height: 200px; overflow-y: auto; background: var(--bg); padding: 14px 22px; font-size: 12px; line-height: 1.55; border-top: 1px solid var(--border); }
    .log-line { display: flex; gap: 12px; }
    .log-ts { color: #5C6675; shrink: 0; }
    .c-ok { color: var(--green); }
    .c-info { color: var(--sky); }
    .c-warn { color: #FBBF24; }
    .c-err { color: var(--red); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <div class="brand">
        <h1 class="brand-title">DualLink</h1>
        <span class="meta-row">
          <span>Windows (.exe)</span>
          <span>·</span>
          <span id="lockModeText">Только 1 ПК</span>
          <span>·</span>
          <span class="mono" id="hwidText">HWID: ...</span>
        </span>
      </div>
      <div class="btn-row">
        <button type="button" class="btn-quiet mono" id="copyHwidBtn">Копировать HWID</button>
      </div>
    </div>

    <div class="card">
      <div class="summary">
        <div>
          <strong style="color:#E6EDF3;">Адрес для Minecraft (Сетевая игра)</strong>
          <span style="color:#4B5563;margin:0 6px;">·</span>
          <span id="summaryStatus" class="c-info">Мост запущен — ждёт вход в Minecraft</span>
        </div>
        <span class="mono" style="font-size:12px;color:var(--muted);" id="hostLabel">127.0.0.1 · Windows</span>
      </div>

      <div class="grid-2">
        <div class="col" id="colA">
          <div>
            <div class="col-head">
              <div>
                <h2 class="col-title" id="titleA">CLIENT A</h2>
                <p class="col-sub">Главное окно Minecraft на этом ПК</p>
              </div>
              <span id="statusA" style="font-size:12px;font-weight:500;white-space:nowrap;">Не подключён</span>
            </div>
            <div class="ip-row" style="margin-top:16px;">
              <span class="ip-val mono" id="ipA">127.0.0.1:25565</span>
              <div class="btn-row">
                <button type="button" class="btn-secondary" id="copyA">Копировать IP</button>
                <button type="button" class="btn-primary" id="focusA" style="display:none;">Передать сюда</button>
              </div>
            </div>
          </div>
          <div class="telemetry mono">
            <span>Сокеты: <strong id="connsA">0</strong> · Сессии: <strong id="totalA">0</strong></span>
            <span id="bytesA">0 B / 0 B</span>
          </div>
        </div>

        <div class="col" id="colB">
          <div>
            <div class="col-head">
              <div>
                <h2 class="col-title" id="titleB">CLIENT B</h2>
                <p class="col-sub">Второе окно Minecraft на этом ПК</p>
              </div>
              <span id="statusB" style="font-size:12px;font-weight:500;white-space:nowrap;">Не подключён</span>
            </div>
            <div class="ip-row" style="margin-top:16px;">
              <span class="ip-val mono" id="ipB">127.0.0.1:25566</span>
              <div class="btn-row">
                <button type="button" class="btn-secondary" id="copyB">Копировать IP</button>
                <button type="button" class="btn-primary" id="focusB">Передать сюда</button>
              </div>
            </div>
          </div>
          <div class="telemetry mono">
            <span>Сокеты: <strong id="connsB">0</strong> · Сессии: <strong id="totalB">0</strong></span>
            <span id="bytesB">0 B / 0 B</span>
          </div>
        </div>
      </div>

      <div class="handoff">
        <div class="checks">
          <div>
            <label class="chk">
              <input type="checkbox" id="sharedSessionChk" checked />
              <span>Обход ReallyWorld (1 сессия на 2 клиента)</span>
            </label>
            <p class="chk-hint">Оба окна входят через одно подключение — сервер не кикает за 2-е окно.</p>
          </div>
          <div>
            <label class="chk">
              <input type="checkbox" id="controlLockChk" checked />
              <span>Блокировать второй клиент</span>
            </label>
            <p class="chk-hint">Второе окно видит игру в реальном времени, но не может двигаться до передачи (F8).</p>
          </div>
        </div>
        <button type="button" class="btn-primary" id="switchBtn" style="height:40px;padding:0 18px;">
          Передать управление (F8)
        </button>
      </div>

      <div class="form-strip">
        <div>
          <div class="field-head">
            <span>Сервер Minecraft</span>
            <div class="presets">
              <button type="button" data-srv="mc.reallyworld.ru:25565">ReallyWorld</button>
              <button type="button" data-srv="vimeworld.net:25565">VimeWorld</button>
              <button type="button" data-srv="mc.winworld.su:25565">WinWorld</button>
            </div>
          </div>
          <input type="text" id="targetInput" class="mono" value="mc.reallyworld.ru:25565" />
        </div>

        <div>
          <div class="field-head">
            <span>Версия Minecraft</span>
            <span class="mono">Java 17 / 21</span>
          </div>
          <select id="versionSelect" class="mono">
            <option value="auto">Авто (как в лаунчере)</option>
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
              <span>Подменять ник</span>
            </label>
          </div>
          <input type="text" id="nickInput" class="mono" maxlength="16" placeholder="Steve" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="summary" style="border-bottom:0;">
        <span style="font-weight:600;color:#E6EDF3;">События (DualLink.exe)</span>
        <span class="mono" style="color:var(--muted);" id="logCount">0</span>
      </div>
      <div class="logs-box mono" id="logsBox"></div>
    </div>
  </div>

  <script>
    const $ = (id) => document.getElementById(id);
    let latestState = null;
    let dirtyTimeout = null;

    function fmtBytes(b) {
      if (b < 1024) return b + ' B';
      if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
      return (b / 1048576).toFixed(2) + ' MB';
    }

    function copyText(btn, val, origText) {
      navigator.clipboard.writeText(val).then(() => {
        btn.textContent = 'Скопировано';
        setTimeout(() => { btn.textContent = origText; }, 1400);
      }).catch(() => {});
    }

    function render(s) {
      latestState = s;
      const isA = s.activeClient === 'CLIENT A';
      const anyConn = s.nodeA.activeConnections > 0 || s.nodeB.activeConnections > 0;
      $('hwidText').textContent = 'HWID: ' + (s.hwid || '—');
      $('lockModeText').textContent = s.singlePcOnly ? 'Только 1 ПК (127.0.0.1)' : 'LAN режим';
      $('hostLabel').textContent = (s.localAgent.hostname || 'Windows PC') + (s.localAgent.lastPlayer ? ' · ' + s.localAgent.lastPlayer : '');
      $('summaryStatus').textContent = anyConn
        ? 'Подключено к игре (' + (s.localAgent.hostname || 'Windows') + ')'
        : 'Мост запущен — ждёт вход в Minecraft';
      $('summaryStatus').className = anyConn ? 'c-ok' : 'c-info';

      $('ipA').textContent = '127.0.0.1:' + s.nodeA.listenPort;
      $('ipB').textContent = '127.0.0.1:' + s.nodeB.listenPort;
      $('titleA').textContent = 'CLIENT A' + (s.nodeA.nickname ? ' · ' + s.nodeA.nickname : '');
      $('titleB').textContent = 'CLIENT B' + (s.nodeB.nickname ? ' · ' + s.nodeB.nickname : '');

      const aConn = s.nodeA.activeConnections > 0;
      const bConn = s.nodeB.activeConnections > 0;
      $('colA').className = 'col' + (isA && aConn ? ' active-conn' : '');
      $('colB').className = 'col' + (!isA && bConn ? ' active-conn' : '');

      $('statusA').textContent = !aConn ? (isA ? 'Не подключён · приоритет' : 'Не подключён · наблюдатель') : (isA ? 'Подключён · играет' : (s.controlLock ? 'Подключён · смотрит' : 'Подключён · свободно'));
      $('statusA').style.color = !aConn ? (isA ? '#C9D1D9' : '#7D8590') : (isA ? '#4ADE80' : '#60A5FA');
      $('statusB').textContent = !bConn ? (!isA ? 'Не подключён · приоритет' : 'Не подключён · наблюдатель') : (!isA ? 'Подключён · играет' : (s.controlLock ? 'Подключён · смотрит' : 'Подключён · свободно'));
      $('statusB').style.color = !bConn ? (!isA ? '#C9D1D9' : '#7D8590') : (!isA ? '#4ADE80' : '#60A5FA');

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
      box.innerHTML = '';
      for (const l of logs) {
        const row = document.createElement('div');
        row.className = 'log-line';
        const ts = document.createElement('span');
        ts.className = 'log-ts';
        ts.textContent = l.timestamp;
        const msg = document.createElement('span');
        msg.textContent = l.message;
        msg.className = l.level === 'success' ? 'c-ok' : l.level === 'warn' ? 'c-warn' : l.level === 'error' ? 'c-err' : (l.source === 'focus' ? 'c-info' : '');
        row.appendChild(ts);
        row.appendChild(msg);
        box.appendChild(row);
      }
      box.scrollTop = box.scrollHeight;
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

    async function syncCfg() {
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
      if (r.ok) render(await r.json());
    }

    function scheduleSync() {
      clearTimeout(dirtyTimeout);
      dirtyTimeout = setTimeout(syncCfg, 350);
    }

    $('copyHwidBtn').onclick = () => copyText($('copyHwidBtn'), latestState?.hwid || '', 'Копировать HWID');
    $('copyA').onclick = () => copyText($('copyA'), $('ipA').textContent, 'Копировать IP');
    $('copyB').onclick = () => copyText($('copyB'), $('ipB').textContent, 'Копировать IP');
    $('focusA').onclick = () => postFocus('CLIENT A');
    $('focusB').onclick = () => postFocus('CLIENT B');
    $('switchBtn').onclick = () => postFocus();
    $('sharedSessionChk').onchange = () => syncCfg();
    $('controlLockChk').onchange = () => syncCfg();
    $('targetInput').oninput = scheduleSync;
    $('versionSelect').onchange = () => syncCfg();
    $('nickInput').oninput = scheduleSync;
    $('overrideNickChk').onchange = () => syncCfg();
    document.querySelectorAll('.presets button').forEach((btn) => {
      btn.onclick = () => {
        $('targetInput').value = btn.dataset.srv;
        syncCfg();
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
