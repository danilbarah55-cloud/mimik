import { ArrowLeftRight, Check, Copy, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RoutingConsole } from './components/RoutingConsole';
import { COPY, type Lang } from './i18n/copy';
import type { ClientId, DualLinkState, ProfileConfig } from './shared/types';

const LOCAL_BRIDGE_API = 'http://127.0.0.1:25569';

function getInitialRoom(): string {
  if (typeof window === 'undefined') return 'default';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') ?? 'default';
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return clean || 'default';
}

const INITIAL_STATE: DualLinkState = {
  room: 'default',
  version: 0,
  connectedPeers: 1,
  activeClient: 'CLIENT A',
  controlLock: true,
  sharedSession: true,
  nodesRunning: false,
  localAgent: {
    connected: false,
    hostname: null,
    lanIp: null,
    lastSeen: null,
    lastPlayer: null,
  },
  nodeA: {
    id: 'A',
    label: 'Профиль A',
    mode: 'mc-bridge',
    listenPort: 25565,
    targetServer: 'mc.reallyworld.ru:25565',
    mcVersion: 'auto',
    nickname: '',
    overrideNickname: false,
    useProxy: false,
    upstream: '127.0.0.1:9050',
    modeLabel: 'MC -> mc.reallyworld.ru:25565 (DIRECT)',
    status: 'stopped',
    activeConnections: 0,
    totalConnections: 0,
    bytesIn: 0,
    bytesOut: 0,
    lastError: null,
    startedAt: null,
  },
  nodeB: {
    id: 'B',
    label: 'Профиль B',
    mode: 'mc-bridge',
    listenPort: 25566,
    targetServer: 'mc.reallyworld.ru:25565',
    mcVersion: 'auto',
    nickname: '',
    overrideNickname: false,
    useProxy: false,
    upstream: '127.0.0.1:9050',
    modeLabel: 'MC -> mc.reallyworld.ru:25565 (DIRECT)',
    status: 'stopped',
    activeConnections: 0,
    totalConnections: 0,
    bytesIn: 0,
    bytesOut: 0,
    lastError: null,
    startedAt: null,
  },
  logs: [],
  diagnostics: [],
};

export default function App() {
  const [lang, setLang] = useState<Lang>('ru');
  const [room, setRoom] = useState<string>(getInitialRoom);
  const [roomDraft, setRoomDraft] = useState<string>(getInitialRoom);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const [state, setState] = useState<DualLinkState>(INITIAL_STATE);
  const [localBridgeState, setLocalBridgeState] = useState<DualLinkState | null>(null);
  const [controlLock, setControlLock] = useState<boolean>(true);
  const [sharedSession, setSharedSession] = useState<boolean>(true);
  const [configA, setConfigA] = useState<ProfileConfig>({
    mode: 'mc-bridge',
    listenPort: 25565,
    targetServer: 'mc.reallyworld.ru:25565',
    mcVersion: 'auto',
    nickname: '',
    overrideNickname: false,
    useProxy: false,
    upstream: '127.0.0.1:9050',
  });
  const [configB, setConfigB] = useState<ProfileConfig>({
    mode: 'mc-bridge',
    listenPort: 25566,
    targetServer: 'mc.reallyworld.ru:25565',
    mcVersion: 'auto',
    nickname: '',
    overrideNickname: false,
    useProxy: false,
    upstream: '127.0.0.1:9050',
  });
  const [busyFocus, setBusyFocus] = useState(false);
  const [busySync, setBusySync] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const lastVersionRef = useRef<number>(0);
  const suppressAutoSyncRef = useRef<boolean>(false);

  const copy = COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Connect to cloud room SSE
  useEffect(() => {
    let active = true;
    lastVersionRef.current = 0;

    const applySnapshot = (next: DualLinkState) => {
      if (!active) return;
      setState(next);
      if (next.version > lastVersionRef.current) {
        lastVersionRef.current = next.version;
        suppressAutoSyncRef.current = true;
        setControlLock(typeof next.controlLock === 'boolean' ? next.controlLock : true);
        setSharedSession(typeof next.sharedSession === 'boolean' ? next.sharedSession : true);
        setConfigA({
          mode: next.nodeA.mode,
          listenPort: next.nodeA.listenPort,
          targetServer: next.nodeA.targetServer,
          mcVersion: next.nodeA.mcVersion || 'auto',
          nickname: next.nodeA.nickname ?? '',
          overrideNickname: Boolean(next.nodeA.overrideNickname),
          useProxy: next.nodeA.useProxy,
          upstream: next.nodeA.upstream,
        });
        setConfigB({
          mode: next.nodeB.mode,
          listenPort: next.nodeB.listenPort,
          targetServer: next.nodeB.targetServer,
          mcVersion: next.nodeB.mcVersion || 'auto',
          nickname: next.nodeB.nickname ?? '',
          overrideNickname: Boolean(next.nodeB.overrideNickname),
          useProxy: next.nodeB.useProxy,
          upstream: next.nodeB.upstream,
        });
      }
    };

    const q = encodeURIComponent(room);
    fetch(`/api/state?room=${q}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DualLinkState | null) => {
        if (data) applySnapshot(data);
      })
      .catch(() => {});

    const es = new EventSource(`/api/events?room=${q}`);
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as DualLinkState;
        applySnapshot(parsed);
      } catch {
        // Ignore malformed SSE frame
      }
    };

    return () => {
      active = false;
      es.close();
    };
  }, [room]);

  // Connect directly to local Mac/PC bridge daemon (:25569) when running locally
  useEffect(() => {
    let active = true;
    const pollLocal = async () => {
      try {
        const res = await fetch(`${LOCAL_BRIDGE_API}/api/state`);
        if (res.ok && active) {
          const data = (await res.json()) as DualLinkState;
          setLocalBridgeState(data);
        }
      } catch {
        if (active) setLocalBridgeState(null);
      }
    };

    void pollLocal();
    const timer = setInterval(() => void pollLocal(), 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Push config updates to both cloud room and local bridge
  useEffect(() => {
    if (lastVersionRef.current === 0) return;
    if (suppressAutoSyncRef.current) {
      suppressAutoSyncRef.current = false;
      return;
    }

    const timer = setTimeout(async () => {
      setBusySync(true);
      const payload = { room, nodeA: configA, nodeB: configB, controlLock, sharedSession };
      try {
        const [cloudRes, localRes] = await Promise.allSettled([
          fetch(`/api/sync/config?room=${encodeURIComponent(room)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
          fetch(`${LOCAL_BRIDGE_API}/api/sync/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        ]);
        if (cloudRes.status === 'fulfilled' && cloudRes.value.ok) {
          const next = (await cloudRes.value.json()) as DualLinkState;
          lastVersionRef.current = Math.max(lastVersionRef.current, next.version);
          setState(next);
        }
        if (localRes.status === 'fulfilled' && localRes.value.ok) {
          const nextLocal = (await localRes.value.json()) as DualLinkState;
          setLocalBridgeState(nextLocal);
        }
      } catch {
        // Silent retry on next edit
      } finally {
        setBusySync(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [configA, configB, controlLock, sharedSession, room]);

  const effectiveState: DualLinkState = localBridgeState
    ? {
        ...state,
        activeClient: localBridgeState.activeClient,
        controlLock: localBridgeState.controlLock,
        sharedSession: localBridgeState.sharedSession,
        nodesRunning: true,
        localAgent: localBridgeState.localAgent,
        nodeA: {
          ...state.nodeA,
          status: 'running',
          activeConnections: localBridgeState.nodeA.activeConnections,
          totalConnections: localBridgeState.nodeA.totalConnections,
          bytesIn: localBridgeState.nodeA.bytesIn,
          bytesOut: localBridgeState.nodeA.bytesOut,
        },
        nodeB: {
          ...state.nodeB,
          status: 'running',
          activeConnections: localBridgeState.nodeB.activeConnections,
          totalConnections: localBridgeState.nodeB.totalConnections,
          bytesIn: localBridgeState.nodeB.bytesIn,
          bytesOut: localBridgeState.nodeB.bytesOut,
        },
        logs: [...state.logs.slice(-60), ...localBridgeState.logs.slice(-60)].slice(-120),
      }
    : state;

  const handleToggleFocus = useCallback(
    async (target?: ClientId) => {
      setBusyFocus(true);
      const nextTarget: ClientId =
        target === 'CLIENT A' || target === 'CLIENT B'
          ? target
          : effectiveState.activeClient === 'CLIENT A'
          ? 'CLIENT B'
          : 'CLIENT A';

      try {
        const body = JSON.stringify({ client: nextTarget, controlLock, sharedSession, room });
        const [cloudRes, localRes] = await Promise.allSettled([
          fetch(`/api/focus?room=${encodeURIComponent(room)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          }),
          fetch(`${LOCAL_BRIDGE_API}/api/focus`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          }),
        ]);
        if (cloudRes.status === 'fulfilled' && cloudRes.value.ok) {
          const next = (await cloudRes.value.json()) as DualLinkState;
          lastVersionRef.current = Math.max(lastVersionRef.current, next.version);
          setState(next);
        }
        if (localRes.status === 'fulfilled' && localRes.value.ok) {
          setLocalBridgeState((await localRes.value.json()) as DualLinkState);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Network error');
      } finally {
        setBusyFocus(false);
      }
    },
    [room, controlLock, sharedSession, effectiveState.activeClient]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        void handleToggleFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleFocus]);

  const handleSyncConfig = async () => {
    setErrorBanner(null);
    setBusySync(true);
    try {
      const payload = { room, nodeA: configA, nodeB: configB, controlLock, sharedSession };
      const [res, localRes] = await Promise.all([
        fetch(`/api/sync/config?room=${encodeURIComponent(room)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        fetch(`${LOCAL_BRIDGE_API}/api/sync/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => null),
      ]);
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error ?? 'Failed to sync room config');
      } else {
        const next = data as DualLinkState;
        lastVersionRef.current = Math.max(lastVersionRef.current, next.version);
        setState(next);
      }
      if (localRes && localRes.ok) {
        setLocalBridgeState((await localRes.json()) as DualLinkState);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Network error');
    } finally {
      setBusySync(false);
    }
  };

  const handleClearLogs = async () => {
    try {
      const res = await fetch(`/api/logs/clear?room=${encodeURIComponent(room)}`, { method: 'POST' });
      if (res.ok) {
        setState((await res.json()) as DualLinkState);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Network error');
    }
  };

  const applyRoom = (nextRaw: string) => {
    const clean = nextRaw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'default';
    setRoomDraft(clean);
    setRoom(clean);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (clean === 'default') url.searchParams.delete('room');
      else url.searchParams.set('room', clean);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleCopyRoomLink = async () => {
    const targetRoom = room === 'default' ? 'sync-mc' : room;
    if (room === 'default') {
      applyRoom(targetRoom);
      void fetch(`/api/sync/config?room=${encodeURIComponent(targetRoom)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: targetRoom, nodeA: configA, nodeB: configB, controlLock, sharedSession }),
      }).catch(() => {});
    }
    const url = new URL(window.location.href);
    url.searchParams.set('room', targetRoom);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedRoomLink(true);
      setTimeout(() => setCopiedRoomLink(false), 1800);
    } catch {
      setCopiedRoomLink(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080A0E] text-[#E6EDF3]">
      {/* Minimalist Single-Row Top Bar (Zero Extra Tabs) */}
      <header className="border-b border-[#1A1F29] bg-[#080A0E]">
        <div className="max-w-[1120px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <span className="font-display text-lg font-bold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0">
            {copy.brand}
          </span>

          <div className="hidden sm:flex items-center gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyRoom(roomDraft);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={roomDraft}
                onChange={(e) => setRoomDraft(e.target.value)}
                onBlur={() => applyRoom(roomDraft)}
                aria-label={copy.room.label}
                placeholder="default"
                className="w-28 h-8 px-2.5 rounded-md bg-[#10131A] border border-[#1E2430] text-xs font-mono text-[#E6EDF3] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              />
              <button
                type="button"
                onClick={() => void handleCopyRoomLink()}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md bg-[#10131A] hover:bg-[#171C26] border border-[#1E2430] text-xs font-medium text-[#C9D1D9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedRoomLink ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedRoomLink ? copy.actions.copied : copy.actions.copyRoomLink}</span>
              </button>
            </form>

            <div
              className="inline-flex items-center p-0.5 bg-[#10131A] border border-[#1E2430] rounded-md shrink-0"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => setLang('ru')}
                className={`h-7 px-2.5 rounded text-xs font-mono font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  lang === 'ru' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
                }`}
              >
                RU
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`h-7 px-2.5 rounded text-xs font-mono font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  lang === 'en' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
                }`}
              >
                EN
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={busyFocus}
            onClick={() => void handleToggleFocus()}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span>{copy.minimal.transferBtn}</span>
          </button>
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-6 py-7 space-y-6">
        {errorBanner && (
          <div
            role="alert"
            className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-[#2A1215] border border-[#7F1D1D] text-sm text-[#FCA5A5]"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="p-1 text-[#FCA5A5] hover:text-white cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <RoutingConsole
          copy={copy}
          state={effectiveState}
          controlLock={controlLock}
          onChangeControlLock={setControlLock}
          sharedSession={sharedSession}
          onChangeSharedSession={setSharedSession}
          configA={configA}
          configB={configB}
          onChangeA={setConfigA}
          onChangeB={setConfigB}
          onToggleFocus={handleToggleFocus}
          onSyncConfig={handleSyncConfig}
          onClearLogs={handleClearLogs}
          busyFocus={busyFocus}
          busySync={busySync}
        />
      </main>
    </div>
  );
}
