export type ClientId = 'CLIENT A' | 'CLIENT B';

export type NodeMode = 'mc-bridge' | 'socks5';

export type NodeStatus = 'stopped' | 'running' | 'error';

export type LogSource = 'node-a' | 'node-b' | 'focus' | 'system' | 'diag';

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface ProfileConfig {
  mode: NodeMode;
  listenPort: number;
  targetServer: string;
  mcVersion: string;
  nickname: string;
  overrideNickname: boolean;
  useProxy: boolean;
  upstream: string;
}

export interface NodeRuntimeState {
  id: 'A' | 'B';
  label: string;
  mode: NodeMode;
  listenPort: number;
  targetServer: string;
  mcVersion: string;
  nickname: string;
  overrideNickname: boolean;
  useProxy: boolean;
  upstream: string;
  modeLabel: string;
  status: NodeStatus;
  activeConnections: number;
  totalConnections: number;
  bytesIn: number;
  bytesOut: number;
  lastError: string | null;
  startedAt: number | null;
}

export interface LocalAgentState {
  connected: boolean;
  hostname: string | null;
  lanIp: string | null;
  lastSeen: number | null;
  lastPlayer: string | null;
}

export interface LogEntry {
  id: number;
  timestamp: string;
  source: LogSource;
  level: LogLevel;
  message: string;
}

export interface DiagnosticResult {
  id: number;
  timestamp: string;
  profile: 'A' | 'B';
  kind: 'relay-echo' | 'upstream-probe';
  target: string;
  ok: boolean;
  latencyMs: number;
  frames: string[];
  detail: string;
}

export interface McPingResult {
  ok: boolean;
  host: string;
  port: number;
  latencyMs: number;
  version: string | null;
  playersOnline: number | null;
  playersMax: number | null;
  motd: string | null;
  error: string | null;
}

export interface DualLinkState {
  room: string;
  version: number;
  connectedPeers: number;
  activeClient: ClientId;
  controlLock: boolean;
  sharedSession: boolean;
  nodesRunning: boolean;
  localAgent: LocalAgentState;
  nodeA: NodeRuntimeState;
  nodeB: NodeRuntimeState;
  logs: LogEntry[];
  diagnostics: DiagnosticResult[];
}
