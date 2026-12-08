import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  Eye,
  Gamepad2,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CopyBundle } from '../i18n/copy';
import {
  buildBridgeCliArgs,
  buildCompactMacTerminalCommand,
  buildMacCommandScript,
  buildMacTerminalCommand,
  buildWindowsBatScript,
} from '../shared/localCommands';
import { getMcVersionInfo, MC_VERSIONS } from '../shared/mcVersions';
import { STANDALONE_NODE_SCRIPT } from '../shared/nodeScript';
import type { ClientId, DualLinkState, NodeMode, NodeRuntimeState, ProfileConfig } from '../shared/types';

type LogFilter = 'all' | 'node-a' | 'node-b' | 'focus' | 'errors';
type TargetOs = 'mac' | 'windows';

interface RoutingConsoleProps {
  copy: CopyBundle;
  state: DualLinkState;
  controlLock: boolean;
  onChangeControlLock: (next: boolean) => void;
  sharedSession: boolean;
  onChangeSharedSession: (next: boolean) => void;
  configA: ProfileConfig;
  configB: ProfileConfig;
  onChangeA: (next: ProfileConfig) => void;
  onChangeB: (next: ProfileConfig) => void;
  onToggleFocus: (target?: ClientId) => void;
  onSyncConfig: () => Promise<void>;
  onClearLogs: () => void;
  busyFocus: boolean;
  busySync: boolean;
}

const PRESET_SERVERS = [
  { label: 'ReallyWorld', value: 'mc.reallyworld.ru:25565' },
  { label: 'VimeWorld', value: 'vimeworld.net:25565' },
  { label: 'WinWorld', value: 'mc.winworld.su:25565' },
];

function detectDefaultOs(): TargetOs {
  if (typeof navigator === 'undefined') return 'mac';
  const ua = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (ua.includes('win')) return 'windows';
  return 'mac';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getStatusLabel(status: NodeRuntimeState['status'], copy: CopyBundle): string {
  if (status === 'running') return copy.profiles.statusRunning;
  if (status === 'error') return copy.profiles.statusError;
  return copy.profiles.statusStopped;
}

export function RoutingConsole({
  copy,
  state,
  controlLock,
  onChangeControlLock,
  sharedSession,
  onChangeSharedSession,
  configA,
  configB,
  onChangeA,
  onChangeB,
  onToggleFocus,
  onSyncConfig,
  onClearLogs,
  busyFocus,
  busySync,
}: RoutingConsoleProps) {
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [targetOs, setTargetOs] = useState<TargetOs>(detectDefaultOs);
  const [singlePcOnly, setSinglePcOnly] = useState(true);
  const [lockedHwid, setLockedHwid] = useState('');
  const [buildingExe, setBuildingExe] = useState(false);
  const [exeError, setExeError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const filteredLogs = useMemo(() => {
    return state.logs.filter((entry) => {
      if (logFilter === 'all') return true;
      if (logFilter === 'errors') return entry.level === 'error' || entry.level === 'warn';
      return entry.source === logFilter;
    });
  }, [state.logs, logFilter]);

  useEffect(() => {
    if (showLogs) {
      logEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [filteredLogs.length, showLogs]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  const triggerBlobDownload = (content: string, filename: string, mime = 'application/octet-stream') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const isClientA = state.activeClient === 'CLIENT A';
  const activeConfig = isClientA ? configA : configB;
  const directServerIp = activeConfig.targetServer.replace(/:25565$/i, '');
  const versionInfo = getMcVersionInfo(activeConfig.mcVersion);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://YOUR_APP_URL';
  const fallbackMacCmd = useMemo(
    () => buildMacTerminalCommand(configA, configB, originUrl, state.room, controlLock, sharedSession),
    [configA, configB, originUrl, state.room, controlLock, sharedSession]
  );
  const [macTerminalCmd, setMacTerminalCmd] = useState<string>(fallbackMacCmd);
  useEffect(() => {
    let active = true;
    setMacTerminalCmd(fallbackMacCmd);
    void buildCompactMacTerminalCommand(configA, configB, originUrl, state.room, controlLock, sharedSession).then((compact) => {
      if (active) setMacTerminalCmd(compact);
    });
    return () => {
      active = false;
    };
  }, [configA, configB, originUrl, state.room, controlLock, sharedSession, fallbackMacCmd]);

  const windowsNodeCmd = useMemo(
    () => `node duallink-node.mjs ${buildBridgeCliArgs(configA, configB, originUrl, state.room, controlLock, sharedSession)}`,
    [configA, configB, originUrl, state.room, controlLock, sharedSession]
  );

  const handleDownloadNodeScript = () => {
    triggerBlobDownload(STANDALONE_NODE_SCRIPT, 'duallink-node.mjs', 'text/javascript;charset=utf-8');
  };

  const handleDownloadMacCommand = () => {
    const commandScript = buildMacCommandScript(configA, configB, originUrl, state.room, controlLock, sharedSession);
    triggerBlobDownload(commandScript, 'duallink-mac.command', 'text/plain;charset=utf-8');
  };

  const handleDownloadWindowsBat = () => {
    const batContent = buildWindowsBatScript(configA, configB, originUrl, state.room, controlLock, sharedSession);
    triggerBlobDownload(batContent, 'duallink-start.bat');
  };

  const handleDownloadWindowsExe = async () => {
    setExeError(null);
    setBuildingExe(true);
    try {
      const params = new URLSearchParams();
      params.set('target', configA.targetServer.trim() || 'mc.reallyworld.ru:25565');
      params.set('targetB', configB.targetServer.trim() || configA.targetServer.trim() || 'mc.reallyworld.ru:25565');
      params.set('mcVersion', configA.mcVersion || 'auto');
      if (configA.nickname.trim()) params.set('nick', configA.nickname.trim());
      if (configB.nickname.trim()) params.set('nickB', configB.nickname.trim());
      if (configA.overrideNickname || configB.overrideNickname) params.set('overrideNick', '1');
      params.set('portA', String(configA.listenPort));
      params.set('portB', String(configB.listenPort));
      params.set('controlLock', controlLock ? '1' : '0');
      params.set('sharedSession', sharedSession ? '1' : '0');
      params.set('singlePcOnly', singlePcOnly ? '1' : '0');
      if (lockedHwid.trim()) params.set('lockedHwid', lockedHwid.trim().toUpperCase());
      if (configA.useProxy && configA.upstream.trim()) params.set('proxyA', configA.upstream.trim());
      if (configB.useProxy && configB.upstream.trim()) params.set('proxyB', configB.upstream.trim());
      params.set('room', state.room || 'default');
      if (originUrl.startsWith('http')) params.set('syncUrl', originUrl);

      const resp = await fetch(`/api/windows-exe/download?${params.toString()}`);
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'DualLink.exe';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setExeError(err instanceof Error ? err.message : String(err));
    } finally {
      setBuildingExe(false);
    }
  };

  const handlePrimaryTargetChange = (nextTarget: string) => {
    onChangeA({ ...configA, targetServer: nextTarget });
    onChangeB({ ...configB, targetServer: nextTarget });
  };

  const handlePrimaryVersionChange = (nextVersion: string) => {
    onChangeA({ ...configA, mcVersion: nextVersion });
    onChangeB({ ...configB, mcVersion: nextVersion });
  };

  const handlePrimaryNicknameChange = (nextNick: string) => {
    if (isClientA) {
      onChangeA({ ...configA, nickname: nextNick });
    } else {
      onChangeB({ ...configB, nickname: nextNick });
    }
  };

  const handlePrimaryOverrideChange = (checked: boolean) => {
    if (isClientA) {
      onChangeA({ ...configA, overrideNickname: checked });
    } else {
      onChangeB({ ...configB, overrideNickname: checked });
    }
  };

  const renderClientColumn = (
    clientId: ClientId,
    title: string,
    subtitle: string,
    node: NodeRuntimeState,
    config: ProfileConfig,
    isActive: boolean
  ) => {
    const localIp = `127.0.0.1:${config.listenPort}`;
    const zeroIp = `0.0.0.0:${config.listenPort}`;
    const lanAddr = state.localAgent.lanIp ? `${state.localAgent.lanIp}:${config.listenPort}` : null;
    const copyId = `copy-${clientId}`;
    const copyZeroId = `copy-zero-${clientId}`;
    const copyLanId = `copy-lan-${clientId}`;

    const isBridgeOnline = state.localAgent.connected;
    const isClientConnected = isBridgeOnline && node.activeConnections > 0;

    let roleLabel = copy.minimal.bridgeOffline;
    let roleColor = 'text-[#7D8590]';
    if (isBridgeOnline) {
      if (!isClientConnected) {
        roleLabel = isActive ? copy.minimal.waitingActive : copy.minimal.waitingViewer;
        roleColor = isActive ? 'text-[#C9D1D9]' : 'text-[#7D8590]';
      } else if (isActive) {
        roleLabel = copy.minimal.roleActive;
        roleColor = 'text-[#4ADE80]';
      } else {
        roleLabel = controlLock ? copy.minimal.roleViewer : copy.minimal.roleFree;
        roleColor = 'text-[#60A5FA]';
      }
    }

    return (
      <div
        className={`p-6 flex flex-col justify-between gap-5 transition-colors ${
          isActive && isClientConnected ? 'bg-[#121722]' : 'bg-[#0F1218]'
        }`}
      >
        <div className="space-y-4">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {isActive ? (
                  <Gamepad2 className={`w-4 h-4 shrink-0 ${isClientConnected ? 'text-[#4ADE80]' : 'text-[#7D8590]'}`} />
                ) : (
                  <Eye className={`w-4 h-4 shrink-0 ${isClientConnected ? 'text-[#60A5FA]' : 'text-[#7D8590]'}`} />
                )}
                <h2 className="font-display text-base font-bold text-[#F3F4F6] tracking-tight">
                  {title}
                  {config.nickname ? ` · ${config.nickname}` : ''}
                </h2>
              </div>
              <p className="text-xs text-[#7D8590]">{subtitle}</p>
            </div>

            <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${roleColor}`}>{roleLabel}</span>
          </div>

          {/* Crisp Connect IP & Actions */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-2xl sm:text-[26px] font-bold tracking-tight text-[#F3F4F6] tabular-nums">
                {localIp}
              </span>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopy(copyId, localIp)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#19202D] hover:bg-[#222B3C] border border-[#283244] text-xs font-medium text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === copyId ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === copyId ? copy.actions.copied : copy.actions.copy}</span>
                </button>

                {!isActive && (
                  <button
                    type="button"
                    disabled={busyFocus}
                    onClick={() => onToggleFocus(clientId)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <span>{copy.minimal.makeActive}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#7D8590]">
              <button
                type="button"
                onClick={() => void handleCopy(copyZeroId, zeroIp)}
                className="hover:text-[#E6EDF3] underline decoration-[#2A3242] underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedKey === copyZeroId ? copy.actions.copied : zeroIp}
              </button>

              {lanAddr && clientId === 'CLIENT B' && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(copyLanId, lanAddr)}
                    className="hover:text-[#E6EDF3] underline decoration-[#2A3242] underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedKey === copyLanId ? copy.actions.copied : `LAN ${lanAddr}`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Telemetry Row */}
        <div className="pt-3 border-t border-[#1C222D] flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-[#7D8590]">
          <div className="flex items-center gap-4">
            <span>
              {copy.profiles.activeConns}: <strong className="text-[#E6EDF3] font-medium">{node.activeConnections}</strong>
            </span>
            <span>
              {copy.profiles.totalConns}: <strong className="text-[#E6EDF3] font-medium">{node.totalConnections}</strong>
            </span>
          </div>
          <span>
            {formatBytes(node.bytesIn)} / {formatBytes(node.bytesOut)}
          </span>
        </div>
      </div>
    );
  };

  const renderProfileSection = (
    id: 'A' | 'B',
    title: string,
    node: NodeRuntimeState,
    config: ProfileConfig,
    onChange: (next: ProfileConfig) => void
  ) => {
    const isBridge = config.mode === 'mc-bridge';
    const bindHost = isBridge ? '0.0.0.0' : '127.0.0.1';

    const switchMode = (nextMode: NodeMode) => {
      if (nextMode === config.mode) return;
      const defaultPort =
        nextMode === 'mc-bridge'
          ? id === 'A'
            ? 25565
            : 25566
          : id === 'A'
          ? 10801
          : 10802;
      onChange({
        ...config,
        mode: nextMode,
        listenPort: defaultPort,
      });
    };

    return (
      <div className="p-6 flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-sm font-semibold text-[#F3F4F6] tracking-tight">{title}</h3>
            <span className="text-xs text-[#7D8590] font-mono tabular-nums">
              {bindHost}:{config.listenPort} · {getStatusLabel(node.status, copy)}
            </span>
          </div>

          <div
            className="inline-flex items-center p-1 bg-[#080A0E] border border-[#1C222D] rounded-lg"
            role="group"
            aria-label={`${title} mode`}
          >
            <button
              type="button"
              onClick={() => switchMode('mc-bridge')}
              className={`h-7 px-3 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isBridge ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
              }`}
            >
              {copy.profiles.modeBridge}
            </button>
            <button
              type="button"
              onClick={() => switchMode('socks5')}
              className={`h-7 px-3 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                !isBridge ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
              }`}
            >
              {copy.profiles.modeSocks5}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <label className="block">
              <span className="block text-xs font-medium text-[#9CA3AF] mb-1">
                {copy.profiles.listenPort} ({bindHost})
              </span>
              <input
                type="number"
                min={1024}
                max={65535}
                value={config.listenPort}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  onChange({
                    ...config,
                    listenPort: Number.isNaN(parsed) ? 25565 : parsed,
                  });
                }}
                className="w-full h-9 px-3 rounded-lg bg-[#080A0E] border border-[#1C222D] text-sm font-mono tabular-nums text-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              />
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none h-9">
              <input
                type="checkbox"
                checked={config.useProxy}
                onChange={(e) => onChange({ ...config, useProxy: e.target.checked })}
                className="w-4 h-4 rounded border-[#2A3242] bg-[#080A0E] accent-[#3B82F6] cursor-pointer"
              />
              <span className="text-xs text-[#E6EDF3] whitespace-nowrap">{copy.profiles.useSocks5}</span>
            </label>
          </div>

          {config.useProxy && (
            <label className="block">
              <span className="block text-xs font-medium text-[#9CA3AF] mb-1">{copy.profiles.upstreamLabel}</span>
              <input
                type="text"
                value={config.upstream}
                placeholder="127.0.0.1:9050"
                onChange={(e) => onChange({ ...config, upstream: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#080A0E] border border-[#1C222D] text-sm font-mono text-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              />
            </label>
          )}
        </div>

        {node.lastError && <p className="text-xs text-[#F87171] font-mono">{node.lastError}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Dual-Client Control Handoff Console */}
      <section className="bg-[#0F1218] border border-[#1C222D] rounded-xl overflow-hidden">
        {/* Top Summary Bar */}
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#1C222D]">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-medium text-[#E6EDF3]">{copy.minimal.mcIpLabel}</span>
            <span className="text-[#4B5563]" aria-hidden="true">·</span>
            {state.localAgent.connected ? (
              state.nodeA.activeConnections > 0 || state.nodeB.activeConnections > 0 ? (
                <span className="text-[#4ADE80] font-medium">
                  {copy.minimal.localReady} ({state.localAgent.hostname})
                </span>
              ) : (
                <span className="text-[#C9D1D9]">
                  {copy.minimal.localWaitingMc} ({state.localAgent.hostname})
                </span>
              )
            ) : (
              <span className="text-[#9CA3AF]">{copy.minimal.localMissing}</span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-mono tabular-nums text-[#7D8590]">
              {busySync ? copy.minimal.syncing : `${copy.minimal.synced} · ${state.connectedPeers} ${copy.room.peers}`}
            </span>
            <button
              type="button"
              disabled={busySync}
              onClick={() => void onSyncConfig()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-xs font-medium text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${busySync ? 'animate-spin' : ''}`} />
              <span>{copy.actions.syncRoom}</span>
            </button>
          </div>
        </div>

        {/* Two Side-by-Side Synchronized Client Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#1C222D]">
          {renderClientColumn('CLIENT A', copy.focus.clientA, copy.minimal.clientASub, state.nodeA, configA, isClientA)}
          {renderClientColumn('CLIENT B', copy.focus.clientB, copy.minimal.clientBSub, state.nodeB, configB, !isClientA)}
        </div>

        {/* Control Lock, ReallyWorld Shared-Session Bypass & Instant F8 Handoff Bar */}
        <div className="px-6 py-4 bg-[#0B0E14] border-t border-[#1C222D] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sharedSession}
                  onChange={(e) => onChangeSharedSession(e.target.checked)}
                  className="w-4 h-4 rounded border-[#2A3242] bg-[#080A0E] accent-[#3B82F6] cursor-pointer"
                />
                <span className="text-sm font-medium text-[#F3F4F6]">{copy.minimal.sharedSessionLabel}</span>
              </label>
              <p className="text-xs text-[#7D8590] pl-6">{copy.minimal.sharedSessionHint}</p>
            </div>

            <div className="space-y-1">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={controlLock}
                  onChange={(e) => onChangeControlLock(e.target.checked)}
                  className="w-4 h-4 rounded border-[#2A3242] bg-[#080A0E] accent-[#3B82F6] cursor-pointer"
                />
                <span className="text-sm font-medium text-[#F3F4F6]">{copy.minimal.controlLockLabel}</span>
              </label>
              <p className="text-xs text-[#7D8590] pl-6">{copy.minimal.controlLockHint}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyFocus}
            onClick={() => onToggleFocus()}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span>{copy.minimal.transferBtn}</span>
          </button>
        </div>

        {/* 3-Column Server + Version + Nickname Strip */}
        <div className="p-6 border-t border-[#1C222D] grid grid-cols-1 md:grid-cols-12 gap-5 items-end">
          <div className="md:col-span-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="primary-target-server" className="text-xs font-medium text-[#9CA3AF]">
                {copy.minimal.targetLabel}
              </label>
              <div className="flex items-center gap-3 text-xs">
                {PRESET_SERVERS.map((preset) => {
                  const isSelected = activeConfig.targetServer.trim().toLowerCase() === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => handlePrimaryTargetChange(preset.value)}
                      className={`transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'text-[#60A5FA] font-medium underline underline-offset-4'
                          : 'text-[#7D8590] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="primary-target-server"
                type="text"
                value={activeConfig.targetServer}
                placeholder={copy.minimal.targetPlaceholder}
                onChange={(e) => handlePrimaryTargetChange(e.target.value)}
                className="flex-1 h-10 px-3.5 rounded-lg bg-[#080A0E] border border-[#1C222D] text-sm font-mono text-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              />
              <button
                type="button"
                onClick={() => void handleCopy('direct-ip', directServerIp)}
                className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-xs font-mono text-[#C9D1D9] whitespace-nowrap shrink-0 cursor-pointer"
                title={copy.minimal.directCopy}
              >
                {copiedKey === 'direct-ip' ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'direct-ip' ? copy.actions.copied : directServerIp}</span>
              </button>
            </div>
          </div>

          <div className="md:col-span-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="primary-mc-version" className="text-xs font-medium text-[#9CA3AF]">
                {copy.minimal.versionLabel}
              </label>
              <span className="text-xs font-mono tabular-nums text-[#7D8590]">{versionInfo.javaHint}</span>
            </div>

            <select
              id="primary-mc-version"
              value={activeConfig.mcVersion}
              onChange={(e) => handlePrimaryVersionChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#080A0E] border border-[#1C222D] text-sm font-mono text-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] cursor-pointer"
            >
              {MC_VERSIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="primary-player-nick" className="text-xs font-medium text-[#9CA3AF]">
                {copy.minimal.nicknameLabel} ({isClientA ? 'A' : 'B'})
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={activeConfig.overrideNickname}
                  onChange={(e) => handlePrimaryOverrideChange(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-[#2A3242] bg-[#080A0E] accent-[#3B82F6] cursor-pointer"
                />
                <span>{copy.minimal.overrideNicknameLabel}</span>
              </label>
            </div>

            <input
              id="primary-player-nick"
              type="text"
              maxLength={16}
              value={activeConfig.nickname}
              placeholder={copy.minimal.nicknamePlaceholder}
              onChange={(e) => handlePrimaryNicknameChange(e.target.value)}
              className="w-full h-10 px-3.5 rounded-lg bg-[#080A0E] border border-[#1C222D] text-sm font-mono text-[#F3F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            />
          </div>
        </div>
      </section>

      {/* Local Device Runner Card (MacBook / Windows) */}
      <section className="bg-[#0F1218] border border-[#1C222D] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">{copy.minimal.localRunTitle}</h2>
            <p className="text-xs text-[#7D8590]">
              {targetOs === 'mac' ? copy.minimal.macHint : copy.minimal.windowsHint}
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 bg-[#080A0E] border border-[#1C222D] rounded-lg shrink-0"
            role="group"
            aria-label="Operating System"
          >
            <button
              type="button"
              onClick={() => setTargetOs('mac')}
              className={`h-7 px-3 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                targetOs === 'mac' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
              }`}
            >
              {copy.minimal.macTab}
            </button>
            <button
              type="button"
              onClick={() => setTargetOs('windows')}
              className={`h-7 px-3 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                targetOs === 'windows' ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
              }`}
            >
              {copy.minimal.windowsTab}
            </button>
          </div>
        </div>

        {targetOs === 'mac' ? (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <code className="flex-1 h-10 px-3.5 flex items-center rounded-lg bg-[#080A0E] border border-[#1C222D] text-xs font-mono text-[#E6EDF3] overflow-x-auto whitespace-nowrap">
                {macTerminalCmd}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('mac-cmd', macTerminalCmd)}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'mac-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'mac-cmd' ? copy.actions.copied : copy.minimal.macCmdCopy}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadMacCommand}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-xs font-medium text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{copy.minimal.downloadMacCommand}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadNodeScript}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#080A0E] hover:bg-[#161B24] border border-[#1C222D] text-xs font-medium text-[#9CA3AF] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>duallink-node.mjs</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-[#080A0E] border border-[#1C222D] grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-7 space-y-1">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={singlePcOnly}
                    onChange={(e) => setSinglePcOnly(e.target.checked)}
                    className="w-4 h-4 rounded border-[#2A3242] bg-[#0F1218] accent-[#3B82F6] cursor-pointer"
                  />
                  <span className="text-xs font-medium text-[#F3F4F6]">{copy.minimal.singlePcLabel}</span>
                </label>
                <p className="text-xs text-[#7D8590] pl-6">{copy.minimal.singlePcHint}</p>
              </div>

              <label className="md:col-span-5 block">
                <span className="block text-xs font-medium text-[#9CA3AF] mb-1">{copy.minimal.hwidLabel}</span>
                <input
                  type="text"
                  value={lockedHwid}
                  onChange={(e) => setLockedHwid(e.target.value.toUpperCase())}
                  placeholder={copy.minimal.hwidPlaceholder}
                  className="w-full h-9 px-3 rounded-lg bg-[#0F1218] border border-[#1C222D] text-xs font-mono text-[#F3F4F6] placeholder:text-[#5C6675] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                />
              </label>
            </div>

            {exeError && (
              <p className="text-xs font-mono text-[#F87171]">{exeError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={buildingExe}
                onClick={() => void handleDownloadWindowsExe()}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {buildingExe ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{buildingExe ? copy.minimal.buildingExe : copy.minimal.downloadExe}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadWindowsBat}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#161B24] hover:bg-[#1E2532] border border-[#252C3A] text-xs font-medium text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{copy.minimal.downloadBat}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadNodeScript}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#080A0E] hover:bg-[#161B24] border border-[#1C222D] text-xs font-medium text-[#9CA3AF] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>duallink-node.mjs</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopy('win-cmd', windowsNodeCmd)}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-[#080A0E] hover:bg-[#161B24] border border-[#1C222D] text-xs font-medium text-[#9CA3AF] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'win-cmd' ? (
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'win-cmd' ? copy.actions.copied : copy.minimal.copyCmd}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Advanced Port & SOCKS5 Settings */}
      <section className="bg-[#0F1218] border border-[#1C222D] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#131720] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#E6EDF3]">
            {showAdvanced ? <ChevronDown className="w-4 h-4 text-[#7D8590]" /> : <ChevronRight className="w-4 h-4 text-[#7D8590]" />}
            <span>{copy.minimal.advancedToggle}</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#7D8590]">
            A:{configA.listenPort} · B:{configB.listenPort}
          </span>
        </button>

        {showAdvanced && (
          <div className="border-t border-[#1C222D] grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#1C222D]">
            {renderProfileSection('A', copy.profiles.profileA, state.nodeA, configA, onChangeA)}
            {renderProfileSection('B', copy.profiles.profileB, state.nodeB, configB, onChangeB)}
          </div>
        )}
      </section>

      {/* Collapsible Event Log */}
      <section className="bg-[#0F1218] border border-[#1C222D] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#131720] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#E6EDF3]">
            {showLogs ? <ChevronDown className="w-4 h-4 text-[#7D8590]" /> : <ChevronRight className="w-4 h-4 text-[#7D8590]" />}
            <span>{copy.minimal.logsToggle}</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#7D8590]">{state.logs.length}</span>
        </button>

        {showLogs && (
          <div className="border-t border-[#1C222D]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-[#0B0E14] border-b border-[#1C222D]">
              <div className="inline-flex items-center p-1 bg-[#080A0E] border border-[#1C222D] rounded-lg">
                {(
                  [
                    ['all', copy.logs.filters.all],
                    ['node-a', copy.logs.filters.a],
                    ['node-b', copy.logs.filters.b],
                    ['focus', copy.logs.filters.focus],
                    ['errors', copy.logs.filters.errors],
                  ] as Array<[LogFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLogFilter(key)}
                    className={`h-7 px-2.5 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      logFilter === key ? 'bg-[#1D2430] text-[#F3F4F6]' : 'text-[#7D8590] hover:text-[#E6EDF3]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onClearLogs}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#080A0E] border border-[#1C222D] text-xs font-medium text-[#9CA3AF] hover:text-[#F3F4F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>{copy.actions.clearLogs}</span>
              </button>
            </div>

            <div className="h-52 overflow-y-auto bg-[#080A0E] px-6 py-4 font-mono text-xs leading-relaxed duallink-scroll">
              {filteredLogs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[#5C6675]">{copy.logs.empty}</div>
              ) : (
                <div className="space-y-1.5">
                  {filteredLogs.map((entry) => {
                    const lineColor =
                      entry.level === 'error'
                        ? 'text-[#F87171]'
                        : entry.level === 'warn'
                        ? 'text-[#FBBF24]'
                        : entry.level === 'success'
                        ? 'text-[#4ADE80]'
                        : entry.source === 'focus'
                        ? 'text-[#60A5FA]'
                        : 'text-[#C9D1D9]';

                    return (
                      <div key={entry.id} className="flex items-start gap-3">
                        <span className="text-[#5C6675] tabular-nums shrink-0">{entry.timestamp}</span>
                        <span className={`${lineColor} break-all`}>{entry.message}</span>
                      </div>
                    );
                  })}
                  <div ref={logEndRef} />
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
