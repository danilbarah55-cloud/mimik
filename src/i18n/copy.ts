export type Lang = 'ru' | 'en';

export interface CopyBundle {
  brand: string;
  nav: {
    routing: string;
    diagnostics: string;
    scripts: string;
    setup: string;
  };
  actions: {
    startNodes: string;
    stopNodes: string;
    starting: string;
    stopping: string;
    switchFocus: string;
    clearLogs: string;
    copy: string;
    copied: string;
    downloadNode: string;
    downloadPy: string;
    syncRoom: string;
    copyRoomLink: string;
    testRelayA: string;
    testRelayB: string;
    testUpstreamA: string;
    testUpstreamB: string;
    runFirstCheck: string;
  };
  room: {
    label: string;
    peers: string;
    hint: string;
  };
  minimal: {
    mcIpLabel: string;
    mcIpHint: string;
    targetLabel: string;
    targetPlaceholder: string;
    versionLabel: string;
    nicknameLabel: string;
    nicknamePlaceholder: string;
    overrideNicknameLabel: string;
    presetsLabel: string;
    syncAuto: string;
    syncing: string;
    synced: string;
    localReady: string;
    localMissing: string;
    directCopy: string;
    macTab: string;
    windowsTab: string;
    downloadExe: string;
    buildingExe: string;
    singlePcLabel: string;
    singlePcHint: string;
    hwidLabel: string;
    hwidPlaceholder: string;
    downloadBat: string;
    downloadMacCommand: string;
    macCmdCopy: string;
    localRunTitle: string;
    macHint: string;
    windowsHint: string;
    copyCmd: string;
    advancedToggle: string;
    logsToggle: string;
    roleActive: string;
    roleViewer: string;
    roleFree: string;
    makeActive: string;
    transferBtn: string;
    controlLockLabel: string;
    controlLockHint: string;
    clientASub: string;
    clientBSub: string;
    sharedSessionLabel: string;
    sharedSessionHint: string;
    bridgeOffline: string;
    waitingActive: string;
    waitingViewer: string;
    localWaitingMc: string;
  };
  workspaceSubtitle: string;
  focus: {
    title: string;
    subtitle: string;
    activeLabel: string;
    hotkeyHint: string;
    clientA: string;
    clientB: string;
  };
  profiles: {
    profileA: string;
    profileB: string;
    modeBridge: string;
    modeSocks5: string;
    listenPort: string;
    targetServer: string;
    connectAddr: string;
    useSocks5: string;
    upstreamLabel: string;
    modeDirect: string;
    modeProxy: string;
    statusRunning: string;
    statusStopped: string;
    statusError: string;
    activeConns: string;
    totalConns: string;
    traffic: string;
    portHint: string;
    windowsLocalNote: string;
  };
  logs: {
    title: string;
    empty: string;
    filters: {
      all: string;
      a: string;
      b: string;
      focus: string;
      errors: string;
    };
  };
  diagnostics: {
    title: string;
    subtitle: string;
    relayCardTitle: string;
    relayCardDesc: string;
    upstreamCardTitle: string;
    upstreamCardDesc: string;
    historyTitle: string;
    emptyTitle: string;
    emptyDesc: string;
    colTime: string;
    colProfile: string;
    colKind: string;
    colTarget: string;
    colResult: string;
    colLatency: string;
    colFrames: string;
    kindRelay: string;
    kindUpstream: string;
    statusPass: string;
    statusFail: string;
  };
  scripts: {
    title: string;
    subtitle: string;
    nodeTab: string;
    pythonTab: string;
    nodeCommandLabel: string;
    nodeCommandHint: string;
    repairsTitle: string;
    colIssue: string;
    colBefore: string;
    colAfter: string;
    runHint: string;
  };
  setup: {
    title: string;
    subtitle: string;
    pingTitle: string;
    pingDesc: string;
    pingPlaceholder: string;
    pingAction: string;
    pinging: string;
    jvmTitle: string;
    jvmDesc: string;
    clientALabel: string;
    clientBLabel: string;
    stepsTitle: string;
    steps: Array<{ title: string; body: string }>;
  };
}

export const COPY: Record<Lang, CopyBundle> = {
  ru: {
    brand: 'DualLink',
    nav: {
      routing: 'Консоль',
      diagnostics: 'Диагностика',
      scripts: 'Node.js / Python',
      setup: 'Подключение MC',
    },
    actions: {
      startNodes: 'Запустить мост',
      stopNodes: 'Остановить',
      starting: 'Запуск...',
      stopping: 'Остановка...',
      switchFocus: 'Переключить (F8)',
      clearLogs: 'Очистить',
      copy: 'Копировать IP',
      copied: 'Скопировано',
      downloadNode: 'Скачать duallink-node.mjs',
      downloadPy: 'Скачать duallink_1.21.11.py',
      syncRoom: 'Обновить',
      copyRoomLink: 'Ссылка для 2-го ПК',
      testRelayA: 'Проверить узел A',
      testRelayB: 'Проверить узел B',
      testUpstreamA: 'Проверить апстрим A',
      testUpstreamB: 'Проверить апстрим B',
      runFirstCheck: 'Запустить первую проверку',
    },
    room: {
      label: 'Комната синхронизации',
      peers: 'ПК онлайн',
      hint: 'Откройте эту ссылку на втором компьютере — сервер и активный клиент синхронизируются автоматически',
    },
    minimal: {
      mcIpLabel: 'Адрес для Minecraft (Сетевая игра)',
      mcIpHint: 'Вставьте 127.0.0.1:25565 в Legacy Launcher на MacBook или Windows (адрес 0.0.0.0:25565).',
      targetLabel: 'Сервер Minecraft',
      targetPlaceholder: 'mc.reallyworld.ru:25565',
      versionLabel: 'Версия Minecraft',
      nicknameLabel: 'Никнейм игрока',
      nicknamePlaceholder: 'Steve',
      overrideNicknameLabel: 'Подменять ник',
      presetsLabel: 'Быстрый выбор:',
      syncAuto: 'Автосинхронизация',
      syncing: 'Синхронизация...',
      synced: 'Синхронизировано',
      localReady: 'Устройство подключено',
      localMissing: 'На вашем устройстве мост не запущен (127.0.0.1:25565 даст -61)',
      directCopy: 'Прямой вход:',
      macTab: 'MacBook (macOS)',
      windowsTab: 'Windows (.exe)',
      downloadExe: 'Скачать DualLink.exe',
      buildingExe: 'Сборка DualLink.exe...',
      singlePcLabel: 'Только один ПК (127.0.0.1 + привязка к HWID)',
      singlePcHint: 'Запускает сервер только локально и блокирует повторный запуск или копирование на другой компьютер.',
      hwidLabel: 'Привязать к HWID (необязательно)',
      hwidPlaceholder: 'DL-XXXX-XXXX-XXXX',
      downloadBat: 'Скачать (.bat)',
      downloadMacCommand: 'Скачать (.command)',
      macCmdCopy: 'Копировать для Terminal',
      localRunTitle: 'Запуск на устройстве',
      macHint: 'Откройте «Терминал» на MacBook, вставьте команду и нажмите Enter (нужен Node.js 18+).',
      windowsHint: 'Скачайте и запустите DualLink.exe — встроенный мост и окно управления откроются на этом ПК без установки Node.js.',
      copyCmd: 'Команда',
      advancedToggle: 'Порты и SOCKS5',
      logsToggle: 'События',
      roleActive: 'Подключён · играет',
      roleViewer: 'Подключён · смотрит',
      roleFree: 'Подключён · свободно',
      makeActive: 'Передать сюда',
      transferBtn: 'Передать управление (F8)',
      controlLockLabel: 'Блокировать второй клиент',
      controlLockHint: 'Главный клиент играет, второй видит всё в реальном времени, но не может двигаться, бить и писать до передачи управления.',
      clientASub: 'Главный ПК / MacBook',
      clientBSub: 'Второй клиент / 2-е окно',
      sharedSessionLabel: 'Обход ReallyWorld (1 сессия на 2 клиента)',
      sharedSessionHint: 'Оба клиента входят через одно подключение — сервер не кикает за 2-е окно и синхронизирует одного игрока.',
      bridgeOffline: 'Мост не запущен',
      waitingActive: 'Не подключён · приоритет',
      waitingViewer: 'Не подключён · наблюдатель',
      localWaitingMc: 'Мост запущен — ждёт вход в Minecraft',
    },
    workspaceSubtitle:
      'Главный клиент играет на сервере, второй наблюдает — переключайте управление одной кнопкой или клавишей F8',
    focus: {
      title: 'Синхронизация ПК',
      subtitle: 'Состояние синхронизируется между всеми компьютерами в комнате',
      activeLabel: 'Активный клиент',
      hotkeyHint: 'Нажмите F8 для переключения клиента на всех ПК',
      clientA: 'CLIENT A',
      clientB: 'CLIENT B',
    },
    profiles: {
      profileA: 'Профиль A',
      profileB: 'Профиль B',
      modeBridge: 'MC-мост',
      modeSocks5: 'SOCKS5-прокси',
      listenPort: 'Локальный порт',
      targetServer: 'Целевой сервер Minecraft',
      connectAddr: 'IP для подключения',
      useSocks5: 'Внешний SOCKS5',
      upstreamLabel: 'Апстрим (host:port)',
      modeDirect: 'DIRECT',
      modeProxy: 'SOCKS5',
      statusRunning: 'Активен',
      statusStopped: 'Остановлен',
      statusError: 'Ошибка',
      activeConns: 'Сокеты',
      totalConns: 'Сессии',
      traffic: 'Трафик',
      portHint: 'Порт для первого или второго окна',
      windowsLocalNote:
        'Предпросмотр в браузере работает в облаке. Чтобы порт 25565 открылся на вашем ПК, скачайте duallink-node.mjs и запустите его в Node.js.',
    },
    logs: {
      title: 'События',
      empty: 'События отсутствуют.',
      filters: {
        all: 'Все',
        a: 'Узел A',
        b: 'Узел B',
        focus: 'Синхр.',
        errors: 'Ошибки',
      },
    },
    diagnostics: {
      title: 'Диагностика узлов',
      subtitle: 'Проверка MC-моста, рукопожатия SOCKS5 и доступности внешних апстримов',
      relayCardTitle: 'Проверка локального узла',
      relayCardDesc:
        'Проверяет TCP-приёмник 25565/25566 и реальный ответ целевого сервера Minecraft (или SOCKS5-рукопожатие).',
      upstreamCardTitle: 'Проверка внешнего SOCKS5',
      upstreamCardDesc:
        'Подключается к указанному host:port, проверяет поддержку SOCKS5 NO_AUTH и замеряет пинг.',
      historyTitle: 'История проверок',
      emptyTitle: 'Проверки ещё не выполнялись',
      emptyDesc: 'Запустите узлы и выполните проверку работы узла A или B.',
      colTime: 'Время',
      colProfile: 'Профиль',
      colKind: 'Тип',
      colTarget: 'Цель',
      colResult: 'Статус',
      colLatency: 'Пинг',
      colFrames: 'Детали',
      kindRelay: 'MC / SOCKS5',
      kindUpstream: 'Апстрим',
      statusPass: 'Успешно',
      statusFail: 'Сбой',
    },
    scripts: {
      title: 'Локальный запуск на Node.js и Python',
      subtitle:
        'Чтобы Legacy Launcher на вашем компьютере мог подключиться к 127.0.0.1:25565, запустите скрипт локально на своём ПК',
      nodeTab: 'Node.js (duallink-node.mjs)',
      pythonTab: 'Python Tkinter (duallink_1.21.11.py)',
      nodeCommandLabel: 'Команда запуска на вашем ПК с синхронизацией комнаты',
      nodeCommandHint: 'Без зависимостей (нужен только установленный Node.js 18+). Открывает 0.0.0.0:25565 и 25566.',
      repairsTitle: 'Что исправлено в Python-версии',
      colIssue: 'Исправление',
      colBefore: 'Было',
      colAfter: 'Стало',
      runHint: 'Локальный запуск: python duallink_1.21.11.py',
    },
    setup: {
      title: 'Legacy Launcher и адрес сервера',
      subtitle: 'Быстрая проверка реального IP сервера и инструкция подключения без ошибки соединения',
      pingTitle: 'Проверка IP сервера Minecraft',
      pingDesc:
        'Для игры напрямую в одно окно вводите этот адрес в игре (для ReallyWorld — mc.reallyworld.ru).',
      pingPlaceholder: 'mc.reallyworld.ru',
      pingAction: 'Проверить сервер',
      pinging: 'Проверка...',
      jvmTitle: 'Аргументы JVM (только для режима SOCKS5-прокси)',
      jvmDesc:
        'Для режима MC-моста (127.0.0.1:25565) аргументы JVM не нужны — просто вводите адрес моста в «Сетевая игра».',
      clientALabel: 'Окно 1 — Профиль A',
      clientBLabel: 'Окно 2 — Профиль B',
      stepsTitle: 'Как убрать ошибку -61 на MacBook и Windows',
      steps: [
        {
          title: 'Ошибка -61 при входе на 127.0.0.1:25565 — запустите мост в Terminal (MacBook) или .bat (Windows)',
          body: 'На macOS код -61 означает ECONNREFUSED: локальный порт 25565 закрыт, пока на вашем MacBook не запущен скрипт. Скопируйте команду для «Терминала» (или скачайте .bat на Windows). Для игры напрямую в 1 окно просто введите mc.reallyworld.ru.',
        },
        {
          title: 'Ошибка -61 (class file version 61.0) при запуске Minecraft — проверьте версию Java',
          body: 'Если ошибка -61 появляется при старте самой игры в Legacy Launcher, откройте настройки лаунчера и выберите нужную Java: Java 8 (1.8–1.16.5), Java 17 (1.18–1.20.4) или Java 21 (1.20.5–1.21+).',
        },
        {
          title: 'Версия, никнейм и автосинхронизация между компьютерами',
          body: 'Выберите сервер, версию Minecraft и никнейм — параметры синхронизируются между всеми устройствами по ссылке комнаты.',
        },
      ],
    },
  },
  en: {
    brand: 'DualLink',
    nav: {
      routing: 'Console',
      diagnostics: 'Diagnostics',
      scripts: 'Node.js / Python',
      setup: 'MC Setup',
    },
    actions: {
      startNodes: 'Start Bridge',
      stopNodes: 'Stop',
      starting: 'Starting...',
      stopping: 'Stopping...',
      switchFocus: 'Switch (F8)',
      clearLogs: 'Clear',
      copy: 'Copy IP',
      copied: 'Copied',
      downloadNode: 'Download duallink-node.mjs',
      downloadPy: 'Download duallink_1.21.11.py',
      syncRoom: 'Sync',
      copyRoomLink: 'Copy 2nd PC Link',
      testRelayA: 'Test Node A',
      testRelayB: 'Test Node B',
      testUpstreamA: 'Probe Upstream A',
      testUpstreamB: 'Probe Upstream B',
      runFirstCheck: 'Run First Check',
    },
    room: {
      label: 'Sync Room',
      peers: 'PCs online',
      hint: 'Open this link on a second computer to auto-sync server target and active client focus',
    },
    minimal: {
      mcIpLabel: 'Minecraft Multiplayer Address',
      mcIpHint: 'Paste 127.0.0.1:25565 into Legacy Launcher on MacBook or Windows (bound on 0.0.0.0:25565).',
      targetLabel: 'Minecraft Server',
      targetPlaceholder: 'mc.reallyworld.ru:25565',
      versionLabel: 'Minecraft Version',
      nicknameLabel: 'Player Nickname',
      nicknamePlaceholder: 'Steve',
      overrideNicknameLabel: 'Override nick',
      presetsLabel: 'Quick presets:',
      syncAuto: 'Auto-sync',
      syncing: 'Syncing...',
      synced: 'Synced',
      localReady: 'Device connected',
      localMissing: 'Bridge is not running on this device (127.0.0.1:25565 returns -61)',
      directCopy: 'Direct IP:',
      macTab: 'MacBook (macOS)',
      windowsTab: 'Windows (.exe)',
      downloadExe: 'Download DualLink.exe',
      buildingExe: 'Building DualLink.exe...',
      singlePcLabel: 'Single PC only (127.0.0.1 + HWID lock)',
      singlePcHint: 'Binds only to this computer and blocks duplicate instances or running copies on another PC.',
      hwidLabel: 'Bind to HWID (optional)',
      hwidPlaceholder: 'DL-XXXX-XXXX-XXXX',
      downloadBat: 'Download (.bat)',
      downloadMacCommand: 'Download (.command)',
      macCmdCopy: 'Copy Terminal Command',
      localRunTitle: 'Run on Device',
      macHint: 'Open Terminal on your MacBook, paste the command, and press Return (requires Node.js 18+).',
      windowsHint: 'Download and double-click DualLink.exe — standalone bridge and local GUI start without Node.js.',
      copyCmd: 'Command',
      advancedToggle: 'Ports & SOCKS5',
      logsToggle: 'Events',
      roleActive: 'Connected · playing',
      roleViewer: 'Connected · watching',
      roleFree: 'Connected · unlocked',
      makeActive: 'Give control',
      transferBtn: 'Switch Control (F8)',
      controlLockLabel: 'Lock passive client',
      controlLockHint: 'Active client plays normally while the passive client watches live with movement, attacks, and chat locked until switched.',
      clientASub: 'Primary MacBook / PC',
      clientBSub: 'Second Client / 2nd Window',
      sharedSessionLabel: 'Single-Session Bypass (ReallyWorld 2-in-1)',
      sharedSessionHint: 'Both clients share one upstream login so servers never kick the 2nd window and mirror the exact same player.',
      bridgeOffline: 'Bridge offline',
      waitingActive: 'Not connected · priority',
      waitingViewer: 'Not connected · viewer',
      localWaitingMc: 'Bridge running — waiting for Minecraft login',
    },
    workspaceSubtitle:
      'Active client plays while the second client watches live — hand off control instantly with F8',
    focus: {
      title: 'Multi-PC Sync',
      subtitle: 'State auto-syncs across all computers in the room',
      activeLabel: 'Active Client',
      hotkeyHint: 'Press F8 to toggle active client across all connected PCs',
      clientA: 'CLIENT A',
      clientB: 'CLIENT B',
    },
    profiles: {
      profileA: 'Profile A',
      profileB: 'Profile B',
      modeBridge: 'MC Bridge',
      modeSocks5: 'SOCKS5 Proxy',
      listenPort: 'Bind Port',
      targetServer: 'Target Minecraft Server',
      connectAddr: 'Local Connect IP',
      useSocks5: 'External SOCKS5',
      upstreamLabel: 'Upstream (host:port)',
      modeDirect: 'DIRECT',
      modeProxy: 'SOCKS5',
      statusRunning: 'Running',
      statusStopped: 'Stopped',
      statusError: 'Error',
      activeConns: 'Sockets',
      totalConns: 'Sessions',
      traffic: 'Traffic',
      portHint: 'Port for first or second MC window',
      windowsLocalNote:
        'Browser preview runs in the cloud. Download and run duallink-node.mjs locally on your PC so port 25565 opens for Legacy Launcher.',
    },
    logs: {
      title: 'Events',
      empty: 'No events yet.',
      filters: {
        all: 'All',
        a: 'Node A',
        b: 'Node B',
        focus: 'Sync',
        errors: 'Errors',
      },
    },
    diagnostics: {
      title: 'Node Diagnostics',
      subtitle: 'Live MC bridge handshake, SOCKS5 relay, and upstream reachability checks',
      relayCardTitle: 'Local Node Check',
      relayCardDesc:
        'Tests the 25565/25566 listener and verifies the live Minecraft server response or SOCKS5 handshake.',
      upstreamCardTitle: 'External SOCKS5 Probe',
      upstreamCardDesc:
        'Connects to host:port, verifies NO_AUTH support, and measures latency.',
      historyTitle: 'Check History',
      emptyTitle: 'No checks run yet',
      emptyDesc: 'Start the nodes and test Profile A or B.',
      colTime: 'Time',
      colProfile: 'Profile',
      colKind: 'Type',
      colTarget: 'Target',
      colResult: 'Status',
      colLatency: 'Latency',
      colFrames: 'Details',
      kindRelay: 'MC / SOCKS5',
      kindUpstream: 'Upstream',
      statusPass: 'Passed',
      statusFail: 'Failed',
    },
    scripts: {
      title: 'Local Runner (Node.js & Python)',
      subtitle:
        'Run the standalone Node.js bridge on your own PC so Legacy Launcher can connect locally to 127.0.0.1:25565',
      nodeTab: 'Node.js (duallink-node.mjs)',
      pythonTab: 'Python Tkinter (duallink_1.21.11.py)',
      nodeCommandLabel: 'Run locally on your PC with live room sync',
      nodeCommandHint: 'Zero npm dependencies (requires Node.js 18+). Opens 0.0.0.0:25565 and 25566.',
      repairsTitle: 'Repairs Applied to Python Script',
      colIssue: 'Change',
      colBefore: 'Before',
      colAfter: 'After',
      runHint: 'Run locally: python duallink_1.21.11.py',
    },
    setup: {
      title: 'Legacy Launcher & Server Setup',
      subtitle: 'Check live Minecraft server status and connect without local port errors',
      pingTitle: 'Minecraft Server IP Checker',
      pingDesc: 'For single-window play without a bridge, enter this domain directly in Multiplayer (e.g. mc.reallyworld.ru).',
      pingPlaceholder: 'mc.reallyworld.ru',
      pingAction: 'Check Server',
      pinging: 'Checking...',
      jvmTitle: 'JVM Arguments (SOCKS5 mode only)',
      jvmDesc: 'Not needed in MC Bridge mode (127.0.0.1:25565) — just enter the bridge address in Multiplayer.',
      clientALabel: 'Window 1 — Profile A',
      clientBLabel: 'Window 2 — Profile B',
      stepsTitle: 'How to fix error -61 on MacBook and Windows',
      steps: [
        {
          title: 'Error -61 on 127.0.0.1:25565 — start the bridge in Terminal (MacBook) or .bat (Windows)',
          body: 'On macOS, errno 61 (-61) means ECONNREFUSED: local port 25565 is closed until the script runs on your MacBook. Copy the Terminal command (or run .bat on Windows). For single-window play, join mc.reallyworld.ru directly.',
        },
        {
          title: 'Error -61 (class file version 61.0) on launch — match your Java version',
          body: 'If Legacy Launcher fails at startup with -61 / class file version 61.0, select the matching Java in launcher settings: Java 8 (1.8–1.16.5), Java 17 (1.18–1.20.4), or Java 21 (1.20.5–1.21+).',
        },
        {
          title: 'Version, nickname & multi-device auto-sync',
          body: 'Pick server, Minecraft version, and nickname — all settings sync automatically across devices in the same room.',
        },
      ],
    },
  },
};
