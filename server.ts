import express from 'express';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import { FIXED_PYTHON_SCRIPT } from './src/shared/pythonScript.ts';
import { STANDALONE_NODE_SCRIPT } from './src/shared/nodeScript.ts';
import { getMcProtocolNumber, MC_VERSIONS } from './src/shared/mcVersions.ts';
import {
  OAUTH_COOKIE,
  SESSION_COOKIE,
  TRIAL_DAYS,
  activateTrialForUser,
  buildGoogleAuthUrl,
  checkPassword,
  clearCookie,
  createAccount,
  createSessionToken,
  createYookassaPayment,
  fetchGoogleProfile,
  findUser,
  getPayment,
  googleConfigured,
  hasActiveAccess,
  hashPassword,
  lastPayment,
  makeSalt,
  parseCookies,
  paymentsMode,
  publicUser,
  refreshYookassaPayment,
  serializeCookie,
  sessionCookie,
  slugLogin,
  updateUser,
  userFromRequest,
  verifyLicenseAndHwid,
  yookassaConfigured,
} from './src/server/mimicService.ts';
import type {
  ClientId,
  DiagnosticResult,
  DualLinkState,
  LocalAgentState,
  LogEntry,
  LogLevel,
  LogSource,
  McPingResult,
  NodeMode,
  NodeRuntimeState,
  ProfileConfig,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

function nowTimestamp(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function isBlockedTargetHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.startsWith('fe80:')
  ) {
    return true;
  }
  return false;
}

function parseUpstream(raw: string): { host: string; port: number } {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Укажите прокси в формате host:port');
  }

  let host = '';
  let portStr = '';

  if (trimmed.startsWith('[')) {
    const endBracket = trimmed.indexOf(']:');
    if (endBracket === -1) {
      throw new Error('Некорректный формат IPv6 адреса (ожидается [host]:port)');
    }
    host = trimmed.slice(1, endBracket).trim();
    portStr = trimmed.slice(endBracket + 2).trim();
  } else {
    const lastColon = trimmed.lastIndexOf(':');
    if (lastColon === -1) {
      throw new Error('Укажите порт через двоеточие (host:port)');
    }
    host = trimmed.slice(0, lastColon).trim();
    portStr = trimmed.slice(lastColon + 1).trim();
  }

  if (!host || /[\s/\\]/.test(host) || host.length > 253) {
    throw new Error('Некорректное имя хоста или IP-адрес');
  }
  if (!/^\d{1,5}$/.test(portStr)) {
    throw new Error('Некорректный номер порта');
  }
  const port = Number.parseInt(portStr, 10);
  if (port < 1 || port > 65535) {
    throw new Error('Порт апстрима должен быть в диапазоне 1–65535');
  }
  if (isBlockedTargetHost(host)) {
    throw new Error('Указанный адрес заблокирован политикой безопасности');
  }
  return { host, port };
}

function validateListenPort(portValue: unknown): number {
  const port = typeof portValue === 'number' ? portValue : Number.parseInt(String(portValue), 10);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Локальный порт должен быть целым числом от 1024 до 65535');
  }
  if (port === PORT) {
    throw new Error(`Порт ${PORT} занят веб-сервером DualLink`);
  }
  return port;
}

class SocketByteReader {
  private socket: net.Socket;
  private buffer: Buffer = Buffer.alloc(0);
  private ended = false;
  private error: Error | null = null;
  private waiters: Array<() => void> = [];
  private onData: (chunk: Buffer) => void;
  private onEnd: () => void;
  private onError: (err: Error) => void;

  constructor(socket: net.Socket) {
    this.socket = socket;
    this.onData = (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.notify();
    };
    this.onEnd = () => {
      this.ended = true;
      this.notify();
    };
    this.onError = (err: Error) => {
      this.error = err;
      this.notify();
    };
    socket.on('data', this.onData);
    socket.on('end', this.onEnd);
    socket.on('close', this.onEnd);
    socket.on('error', this.onError);
  }

  private notify(): void {
    const pending = this.waiters;
    this.waiters = [];
    for (const wake of pending) {
      wake();
    }
  }

  async readExact(n: number, timeoutMs = 8000): Promise<Buffer> {
    const deadline = Date.now() + timeoutMs;
    while (this.buffer.length < n) {
      if (this.error) throw this.error;
      if (this.ended) throw new Error('EOF');
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Timed out waiting for SOCKS5 data');

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== onWake);
          reject(new Error('SOCKS5 socket read timeout'));
        }, remaining);
        const onWake = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiters.push(onWake);
      });
    }
    const out = this.buffer.subarray(0, n);
    this.buffer = this.buffer.subarray(n);
    return out;
  }

  takeRemaining(): Buffer {
    const out = this.buffer;
    this.buffer = Buffer.alloc(0);
    return out;
  }

  detach(): void {
    this.socket.off('data', this.onData);
    this.socket.off('end', this.onEnd);
    this.socket.off('close', this.onEnd);
    this.socket.off('error', this.onError);
    this.waiters = [];
  }
}

async function socks5UpstreamConnect(
  upHost: string,
  upPort: number,
  targetHost: string,
  targetPort: number
): Promise<{ socket: net.Socket; leftover: Buffer }> {
  if (isBlockedTargetHost(upHost) || isBlockedTargetHost(targetHost)) {
    throw new Error('Blocked destination address');
  }

  const up = await new Promise<net.Socket>((resolve, reject) => {
    const s = net.createConnection({ host: upHost, port: upPort });
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        s.destroy();
        reject(new Error(`Upstream timeout (${upHost}:${upPort})`));
      }
    }, 8000);
    s.once('connect', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(s);
      }
    });
    s.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      } else {
        s.destroy();
      }
    });
  });

  const reader = new SocketByteReader(up);
  try {
    up.write(Buffer.from([0x05, 0x01, 0x00]));
    const resp = await reader.readExact(2, 8000);
    if (resp[0] !== 0x05 || resp[1] !== 0x00) {
      throw new Error('SOCKS5 upstream handshake failed');
    }

    const hostBuf = Buffer.from(targetHost, 'utf-8');
    if (hostBuf.length > 255) {
      throw new Error('Target hostname exceeds 255 bytes');
    }
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    const req = Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]), hostBuf, portBuf]);
    up.write(req);

    const hdr = await reader.readExact(4, 8000);
    if (hdr[0] !== 0x05 || hdr[1] !== 0x00) {
      throw new Error(`SOCKS5 connect status ${hdr[1]}`);
    }

    const atyp = hdr[3];
    if (atyp === 1) {
      await reader.readExact(6, 8000);
    } else if (atyp === 3) {
      const ln = (await reader.readExact(1, 8000))[0];
      await reader.readExact(ln + 2, 8000);
    } else if (atyp === 4) {
      await reader.readExact(18, 8000);
    } else {
      throw new Error('Unsupported ATYP from upstream');
    }

    const leftover = reader.takeRemaining();
    reader.detach();
    return { socket: up, leftover };
  } catch (err) {
    reader.detach();
    up.destroy();
    throw err;
  }
}

function writeMcVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function readMcVarInt(buf: Buffer, offset: number): { value: number; nextOffset: number } | null {
  let numRead = 0;
  let result = 0;
  while (offset + numRead < buf.length) {
    const read = buf[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead += 1;
    if (numRead > 5) throw new Error('VarInt too big');
    if ((read & 0x80) === 0) {
      return { value: result, nextOffset: offset + numRead };
    }
  }
  return null;
}

const ALLOWED_MC_VERSIONS = new Set(MC_VERSIONS.map((v) => v.id));

function validateMcVersion(raw: unknown): string {
  const clean = String(raw ?? 'auto').trim();
  if (!clean) return 'auto';
  if (!ALLOWED_MC_VERSIONS.has(clean)) {
    throw new Error('Неподдерживаемая версия Minecraft');
  }
  return clean;
}

function validateNickname(raw: unknown): string {
  const nick = String(raw ?? '').trim();
  if (!nick) return '';
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(nick)) {
    throw new Error('Никнейм игрока: только латинские буквы, цифры и _ (до 16 символов)');
  }
  return nick;
}

function offlineMcUuid(nick: string): Buffer {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${nick}`, 'utf-8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash;
}

function rewriteMcHandshake(
  firstChunk: Buffer,
  targetHost: string,
  targetPort: number,
  overrideNick = '',
  overrideProtocol: number | null = null
): { buf: Buffer; playerName: string | null } {
  try {
    const pktLenInfo = readMcVarInt(firstChunk, 0);
    if (!pktLenInfo || firstChunk.length < pktLenInfo.nextOffset + pktLenInfo.value) {
      return { buf: firstChunk, playerName: null };
    }
    const pktEnd = pktLenInfo.nextOffset + pktLenInfo.value;
    const pktIdInfo = readMcVarInt(firstChunk, pktLenInfo.nextOffset);
    if (!pktIdInfo || pktIdInfo.value !== 0) return { buf: firstChunk, playerName: null };

    const protoInfo = readMcVarInt(firstChunk, pktIdInfo.nextOffset);
    if (!protoInfo) return { buf: firstChunk, playerName: null };

    const hostLenInfo = readMcVarInt(firstChunk, protoInfo.nextOffset);
    if (!hostLenInfo) return { buf: firstChunk, playerName: null };

    const afterOrigPort = hostLenInfo.nextOffset + hostLenInfo.value + 2;
    if (afterOrigPort > pktEnd) return { buf: firstChunk, playerName: null };

    const nextStateInfo = readMcVarInt(firstChunk, afterOrigPort);
    if (!nextStateInfo) return { buf: firstChunk, playerName: null };

    const origHost = firstChunk.subarray(hostLenInfo.nextOffset, hostLenInfo.nextOffset + hostLenInfo.value).toString('utf-8');
    const nulIdx = origHost.indexOf('\0');
    const hostSuffix = nulIdx !== -1 ? origHost.slice(nulIdx) : '';

    const effectiveProto = overrideProtocol !== null ? overrideProtocol : protoInfo.value;
    const hostBuf = Buffer.from(targetHost + hostSuffix, 'utf-8');
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);

    const body = Buffer.concat([
      writeMcVarInt(0),
      writeMcVarInt(effectiveProto),
      writeMcVarInt(hostBuf.length),
      hostBuf,
      portBuf,
      writeMcVarInt(nextStateInfo.value),
    ]);
    const rebuilt = Buffer.concat([writeMcVarInt(body.length), body]);

    let tail = firstChunk.subarray(pktEnd);
    let playerName: string | null = null;

    if (nextStateInfo.value === 2 && tail.length > 0) {
      try {
        const loginLen = readMcVarInt(tail, 0);
        if (loginLen && tail.length >= loginLen.nextOffset + loginLen.value) {
          const loginEnd = loginLen.nextOffset + loginLen.value;
          const loginId = readMcVarInt(tail, loginLen.nextOffset);
          if (loginId && loginId.value === 0) {
            const nameLen = readMcVarInt(tail, loginId.nextOffset);
            if (nameLen && nameLen.nextOffset + nameLen.value <= loginEnd) {
              playerName = tail.subarray(nameLen.nextOffset, nameLen.nextOffset + nameLen.value).toString('utf-8');
              const cleanNick = overrideNick.trim();
              if (cleanNick && /^[a-zA-Z0-9_]{1,16}$/.test(cleanNick)) {
                const nickBuf = Buffer.from(cleanNick, 'utf-8');
                const afterNameOffset = nameLen.nextOffset + nameLen.value;
                const remainingLogin = loginEnd - afterNameOffset;
                const extraAfterNick =
                  remainingLogin === 16 ? offlineMcUuid(cleanNick) : tail.subarray(afterNameOffset, loginEnd);
                const newLoginBody = Buffer.concat([
                  writeMcVarInt(0),
                  writeMcVarInt(nickBuf.length),
                  nickBuf,
                  extraAfterNick,
                ]);
                const newLoginPkt = Buffer.concat([writeMcVarInt(newLoginBody.length), newLoginBody]);
                tail = Buffer.concat([newLoginPkt, tail.subarray(loginEnd)]);
                playerName = cleanNick;
              }
            }
          }
        }
      } catch {
        // Ignore partial Login Start packet
      }
    }

    return { buf: Buffer.concat([rebuilt, tail]), playerName };
  } catch {
    return { buf: firstChunk, playerName: null };
  }
}

function isPrivateOrLocalIp(ip: string): boolean {
  const clean = ip.toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrLocalIp(clean.slice(7));
    }
    return false;
  }
  return true;
}

function parseMcTargetServer(raw: string): { host: string; port: number } {
  const trimmed = raw.trim();
  if (!trimmed || /[\s/\\]/.test(trimmed) || trimmed.length > 253) {
    throw new Error('Укажите целевой сервер Minecraft, например mc.reallyworld.ru:25565');
  }
  let host = trimmed;
  let port = 25565;
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon !== -1 && !trimmed.startsWith('[')) {
    host = trimmed.slice(0, lastColon).trim();
    const pStr = trimmed.slice(lastColon + 1).trim();
    if (!/^\d{1,5}$/.test(pStr)) throw new Error('Некорректный порт целевого сервера');
    port = Number.parseInt(pStr, 10);
    if (port < 1 || port > 65535) throw new Error('Порт сервера должен быть от 1 до 65535');
  }
  if (!host || host.toLowerCase() === 'localhost' || isBlockedTargetHost(host)) {
    throw new Error('Целевой сервер должен быть публичным адресом (например mc.reallyworld.ru)');
  }
  if (net.isIP(host) !== 0 && isPrivateOrLocalIp(host)) {
    throw new Error('Целевой сервер не может указывать на локальную сеть');
  }
  return { host, port };
}

class Socks5Node {
  public id: 'A' | 'B';
  public label: string;
  public mode: NodeMode;
  public listenPort: number;
  public targetServer: string;
  public mcVersion: string;
  public nickname: string;
  public overrideNickname: boolean;
  public useProxy: boolean;
  public upstream: string;
  public status: 'stopped' | 'running' | 'error' = 'stopped';
  public activeConnections = 0;
  public totalConnections = 0;
  public bytesIn = 0;
  public bytesOut = 0;
  public lastError: string | null = null;
  public startedAt: number | null = null;

  private server: net.Server | null = null;
  private activeSockets = new Set<net.Socket>();
  private logFn: (source: LogSource, level: LogLevel, message: string) => void;
  private onChange: () => void;

  constructor(
    id: 'A' | 'B',
    config: ProfileConfig,
    logFn: (source: LogSource, level: LogLevel, message: string) => void,
    onChange: () => void
  ) {
    this.id = id;
    this.label = id === 'A' ? 'Профиль A' : 'Профиль B';
    this.mode = config.mode;
    this.listenPort = config.listenPort;
    this.targetServer = config.targetServer;
    this.mcVersion = config.mcVersion || 'auto';
    this.nickname = config.nickname;
    this.overrideNickname = config.overrideNickname;
    this.useProxy = config.useProxy;
    this.upstream = config.upstream;
    this.logFn = logFn;
    this.onChange = onChange;
  }

  private get logSource(): LogSource {
    return this.id === 'A' ? 'node-a' : 'node-b';
  }

  getSnapshot(): NodeRuntimeState {
    const upLabel = this.useProxy ? this.upstream : 'DIRECT';
    const modeLabel =
      this.mode === 'mc-bridge' ? `MC -> ${this.targetServer} (${upLabel})` : upLabel;
    return {
      id: this.id,
      label: this.label,
      mode: this.mode,
      listenPort: this.listenPort,
      targetServer: this.targetServer,
      mcVersion: this.mcVersion,
      nickname: this.nickname,
      overrideNickname: this.overrideNickname,
      useProxy: this.useProxy,
      upstream: this.upstream,
      modeLabel,
      status: this.status,
      activeConnections: this.activeConnections,
      totalConnections: this.totalConnections,
      bytesIn: this.bytesIn,
      bytesOut: this.bytesOut,
      lastError: this.lastError,
      startedAt: this.startedAt,
    };
  }

  async start(config: ProfileConfig): Promise<void> {
    await this.stop(true);
    this.mode = config.mode;
    this.listenPort = config.listenPort;
    this.targetServer = config.targetServer;
    this.mcVersion = config.mcVersion || 'auto';
    this.nickname = config.nickname;
    this.overrideNickname = config.overrideNickname;
    this.useProxy = config.useProxy;
    this.upstream = config.upstream;
    this.lastError = null;

    let parsedUpstream: { host: string; port: number } | null = null;
    if (this.useProxy) {
      parsedUpstream = parseUpstream(this.upstream);
    }

    let parsedTarget: { host: string; port: number } | null = null;
    if (this.mode === 'mc-bridge') {
      parsedTarget = parseMcTargetServer(this.targetServer);
    }

    await new Promise<void>((resolve) => {
      const srv = net.createServer((client) => {
        if (this.mode === 'mc-bridge' && parsedTarget) {
          void this.handleMcBridge(client, parsedTarget, parsedUpstream);
        } else {
          void this.handleClient(client, parsedUpstream);
        }
      });

      srv.once('error', (err: Error) => {
        this.status = 'error';
        this.lastError = err.message;
        this.server = null;
        this.logFn(
          this.logSource,
          'error',
          `[!] Не удалось открыть 0.0.0.0:${this.listenPort}: ${err.message}`
        );
        this.onChange();
        resolve();
      });

      srv.listen(this.listenPort, '127.0.0.1', () => {
        this.server = srv;
        this.status = 'running';
        this.startedAt = Date.now();
        const upMode = parsedUpstream ? `${parsedUpstream.host}:${parsedUpstream.port}` : 'DIRECT';
        if (this.mode === 'mc-bridge' && parsedTarget) {
          this.logFn(
            this.logSource,
            'success',
            `[+] MC-мост 0.0.0.0:${this.listenPort} -> ${parsedTarget.host}:${parsedTarget.port} (${upMode})`
          );
        } else {
          this.logFn(this.logSource, 'success', `[+] SOCKS5 127.0.0.1:${this.listenPort} (${upMode})`);
        }
        this.onChange();
        resolve();
      });
    });
  }

  async stop(silent = false): Promise<void> {
    for (const sock of this.activeSockets) {
      sock.destroy();
    }
    this.activeSockets.clear();
    this.activeConnections = 0;

    if (this.server) {
      const srv = this.server;
      this.server = null;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
      });
      if (!silent) {
        const prefix = this.mode === 'mc-bridge' ? '0.0.0.0' : '127.0.0.1';
        this.logFn(this.logSource, 'info', `[-] Остановлен ${prefix}:${this.listenPort}`);
      }
    }
    this.status = 'stopped';
    this.startedAt = null;
    this.onChange();
  }

  private async handleMcBridge(
    client: net.Socket,
    target: { host: string; port: number },
    parsedUpstream: { host: string; port: number } | null
  ): Promise<void> {
    this.activeSockets.add(client);
    client.setNoDelay(true);
    let remote: net.Socket | null = null;
    let counted = false;
    let closed = false;
    const pendingChunks: Buffer[] = [];
    let pendingBytes = 0;
    let wakeWaiter: (() => void) | null = null;

    const cleanup = () => {
      this.activeSockets.delete(client);
      if (remote) this.activeSockets.delete(remote);
      if (counted) {
        this.activeConnections = Math.max(0, this.activeConnections - 1);
        counted = false;
        this.onChange();
      }
    };

    const onPendingData = (chunk: Buffer) => {
      pendingChunks.push(chunk);
      pendingBytes += chunk.length;
      if (wakeWaiter) {
        const w = wakeWaiter;
        wakeWaiter = null;
        w();
      }
    };

    const closeBoth = () => {
      closed = true;
      client.off('data', onPendingData);
      if (wakeWaiter) {
        const w = wakeWaiter;
        wakeWaiter = null;
        w();
      }
      if (!client.destroyed) client.destroy();
      if (remote && !remote.destroyed) remote.destroy();
      cleanup();
    };

    client.on('data', onPendingData);
    client.on('error', closeBoth);
    client.once('close', closeBoth);

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Client handshake timeout'));
        }, 8000);
        const check = () => {
          if (closed) {
            clearTimeout(timer);
            reject(new Error('EOF'));
            return;
          }
          if (pendingBytes > 0) {
            const combined = Buffer.concat(pendingChunks);
            try {
              const pktLen = readMcVarInt(combined, 0);
              if (pktLen && combined.length >= pktLen.nextOffset + pktLen.value) {
                clearTimeout(timer);
                resolve();
                return;
              }
            } catch {
              clearTimeout(timer);
              resolve();
              return;
            }
          }
          wakeWaiter = check;
        };
        check();
      });

      let connectHost = target.host;
      let connectPort = target.port;
      if (net.isIP(connectHost) === 0 && !parsedUpstream) {
        try {
          const srv = await dns.resolveSrv(`_minecraft._tcp.${connectHost}`);
          if (srv.length > 0 && srv[0].name) {
            connectHost = srv[0].name;
            connectPort = srv[0].port || 25565;
          }
        } catch {
          // No SRV record
        }
        const looked = await dns.lookup(connectHost, { family: 4 }).catch(() => dns.lookup(connectHost));
        if (isPrivateOrLocalIp(looked.address)) {
          throw new Error('Blocked private target IP');
        }
        connectHost = looked.address;
      }

      let remoteLeftover: Buffer = Buffer.alloc(0);
      if (!parsedUpstream) {
        remote = await new Promise<net.Socket>((resolve, reject) => {
          const s = net.createConnection({ host: connectHost, port: connectPort });
          s.setNoDelay(true);
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              s.destroy();
              reject(new Error(`Connect timeout ${target.host}:${connectPort}`));
            }
          }, 8000);
          s.once('connect', () => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(s);
            }
          });
          s.on('error', (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            } else {
              closeBoth();
            }
          });
        });
      } else {
        const res = await socks5UpstreamConnect(
          parsedUpstream.host,
          parsedUpstream.port,
          target.host,
          target.port
        );
        remote = res.socket;
        remote.setNoDelay(true);
        remote.on('error', closeBoth);
        remoteLeftover = res.leftover;
      }

      if (closed) {
        closeBoth();
        return;
      }

      client.off('data', onPendingData);
      const bufferedInput = Buffer.concat(pendingChunks);
      pendingChunks.length = 0;

      this.activeSockets.add(remote);
      this.totalConnections += 1;
      this.activeConnections += 1;
      counted = true;
      this.onChange();

      const patched = rewriteMcHandshake(
        bufferedInput,
        target.host,
        target.port,
        this.overrideNickname ? this.nickname : '',
        getMcProtocolNumber(this.mcVersion)
      );
      if (patched.playerName) {
        this.logFn(this.logSource, 'info', `[Port ${this.listenPort}] Игрок ${patched.playerName} -> ${target.host}`);
      }
      this.bytesOut += patched.buf.length;
      remote.write(patched.buf);

      if (remoteLeftover.length > 0) {
        this.bytesIn += remoteLeftover.length;
        client.write(remoteLeftover);
      }

      client.on('data', (chunk: Buffer) => {
        this.bytesOut += chunk.length;
      });
      remote.on('data', (chunk: Buffer) => {
        this.bytesIn += chunk.length;
      });

      client.pipe(remote);
      remote.pipe(client);

      remote.once('close', closeBoth);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message !== 'EOF') {
        this.logFn(this.logSource, 'warn', `[Port ${this.listenPort}] ${message}`);
      }
      closeBoth();
    }
  }

  private async handleClient(
    client: net.Socket,
    parsedUpstream: { host: string; port: number } | null
  ): Promise<void> {
    this.activeSockets.add(client);
    let remote: net.Socket | null = null;
    let counted = false;

    const cleanup = () => {
      this.activeSockets.delete(client);
      if (remote) this.activeSockets.delete(remote);
      if (counted) {
        this.activeConnections = Math.max(0, this.activeConnections - 1);
        counted = false;
        this.onChange();
      }
    };

    const closeBoth = () => {
      if (!client.destroyed) client.destroy();
      if (remote && !remote.destroyed) remote.destroy();
      cleanup();
    };

    client.on('error', closeBoth);
    const reader = new SocketByteReader(client);

    try {
      const hdr = await reader.readExact(2, 8000);
      if (hdr[0] !== 0x05) {
        reader.detach();
        closeBoth();
        return;
      }
      const nmethods = hdr[1];
      await reader.readExact(nmethods, 8000);
      client.write(Buffer.from([0x05, 0x00]));

      const req = await reader.readExact(4, 8000);
      const ver = req[0];
      const cmd = req[1];
      const atyp = req[3];

      if (ver !== 0x05 || cmd !== 0x01) {
        client.write(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        reader.detach();
        closeBoth();
        return;
      }

      let host = '';
      if (atyp === 1) {
        const ip = await reader.readExact(4, 8000);
        host = `${ip[0]}.${ip[1]}.${ip[2]}.${ip[3]}`;
      } else if (atyp === 3) {
        const ln = (await reader.readExact(1, 8000))[0];
        host = (await reader.readExact(ln, 8000)).toString('utf-8');
      } else if (atyp === 4) {
        const ip6 = await reader.readExact(16, 8000);
        const parts: string[] = [];
        for (let i = 0; i < 16; i += 2) {
          parts.push(ip6.readUInt16BE(i).toString(16));
        }
        host = parts.join(':');
      } else {
        client.write(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        reader.detach();
        closeBoth();
        return;
      }

      const portBuf = await reader.readExact(2, 8000);
      const port = portBuf.readUInt16BE(0);

      if (isBlockedTargetHost(host) || (host === '127.0.0.1' && port === PORT)) {
        client.write(Buffer.from([0x05, 0x02, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        reader.detach();
        closeBoth();
        this.logFn(this.logSource, 'warn', `[Port ${this.listenPort}] Отклонено подключение к ${host}:${port}`);
        return;
      }

      let remoteLeftover: Buffer = Buffer.alloc(0);
      if (!parsedUpstream) {
        remote = await new Promise<net.Socket>((resolve, reject) => {
          const s = net.createConnection({ host, port });
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              s.destroy();
              reject(new Error(`Connect timeout ${host}:${port}`));
            }
          }, 8000);
          s.once('connect', () => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(s);
            }
          });
          s.on('error', (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            } else {
              closeBoth();
            }
          });
        });
      } else {
        const res = await socks5UpstreamConnect(parsedUpstream.host, parsedUpstream.port, host, port);
        remote = res.socket;
        remote.on('error', closeBoth);
        remoteLeftover = res.leftover;
      }

      this.activeSockets.add(remote);
      const clientLeftover = reader.takeRemaining();
      reader.detach();

      client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));

      this.totalConnections += 1;
      this.activeConnections += 1;
      counted = true;
      this.onChange();

      if (clientLeftover.length > 0) {
        this.bytesOut += clientLeftover.length;
        remote.write(clientLeftover);
      }
      if (remoteLeftover.length > 0) {
        this.bytesIn += remoteLeftover.length;
        client.write(remoteLeftover);
      }

      client.on('data', (chunk: Buffer) => {
        this.bytesOut += chunk.length;
      });
      remote.on('data', (chunk: Buffer) => {
        this.bytesIn += chunk.length;
      });

      client.pipe(remote);
      remote.pipe(client);

      client.once('close', closeBoth);
      remote.once('close', closeBoth);
    } catch (err) {
      reader.detach();
      const message = err instanceof Error ? err.message : String(err);
      if (message !== 'EOF') {
        this.logFn(this.logSource, 'warn', `[Port ${this.listenPort}] ${message}`);
      }
      closeBoth();
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Internal ephemeral loopback echo server strictly for local SOCKS5 relay verification
  let echoPort = 0;
  const echoServer = net.createServer((sock) => {
    sock.on('error', () => {
      sock.destroy();
    });
    sock.on('data', (chunk) => {
      sock.write(chunk);
    });
  });
  await new Promise<void>((resolve) => {
    echoServer.listen(0, '127.0.0.1', () => {
      const addr = echoServer.address();
      if (addr && typeof addr === 'object') {
        echoPort = addr.port;
      }
      resolve();
    });
  });

  let activeClient: ClientId = 'CLIENT A';
  let defaultControlLock = true;
  let defaultSharedSession = true;
  let defaultVersion = 1;
  let nextLogId = 1;
  let nextDiagId = 1;
  const logs: LogEntry[] = [];
  const diagnostics: DiagnosticResult[] = [];
  const sseClients = new Map<Response, string>();

  const sanitizeRoom = (raw: unknown): string => {
    const cleaned = String(raw ?? 'default')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);
    return cleaned || 'default';
  };

  interface RoomMeta {
    version: number;
    activeClient: ClientId;
    controlLock: boolean;
    sharedSession: boolean;
    nodeAConfig: ProfileConfig;
    nodeBConfig: ProfileConfig;
  }

  const roomStates = new Map<string, RoomMeta>();
  const roomAgents = new Map<string, { hostname: string; lanIp: string; lastSeen: number; lastPlayer: string | null }>();

  let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
  const broadcastState = () => {
    if (broadcastTimer) return;
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      for (const [res, clientRoom] of sseClients.entries()) {
        if (res.writableEnded || res.destroyed) {
          sseClients.delete(res);
          continue;
        }
        try {
          res.write(`data: ${JSON.stringify(getState(clientRoom))}\n\n`);
        } catch {
          sseClients.delete(res);
        }
      }
    }, 35);
  };

  const pushLog = (source: LogSource, level: LogLevel, message: string) => {
    const entry: LogEntry = {
      id: nextLogId++,
      timestamp: nowTimestamp(),
      source,
      level,
      message,
    };
    logs.push(entry);
    if (logs.length > 250) {
      logs.splice(0, logs.length - 250);
    }
    broadcastState();
  };

  const nodeA = new Socks5Node(
    'A',
    {
      mode: 'mc-bridge',
      listenPort: 25565,
      targetServer: 'mc.reallyworld.ru:25565',
      mcVersion: 'auto',
      nickname: '',
      overrideNickname: false,
      useProxy: false,
      upstream: '127.0.0.1:9050',
    },
    pushLog,
    broadcastState
  );
  const nodeB = new Socks5Node(
    'B',
    {
      mode: 'mc-bridge',
      listenPort: 25566,
      targetServer: 'mc.reallyworld.ru:25565',
      mcVersion: 'auto',
      nickname: '',
      overrideNickname: false,
      useProxy: false,
      upstream: '127.0.0.1:9050',
    },
    pushLog,
    broadcastState
  );

  const getOrCreateRoom = (roomId: string): RoomMeta => {
    const id = sanitizeRoom(roomId);
    let meta = roomStates.get(id);
    if (!meta) {
      const snapA = nodeA.getSnapshot();
      const snapB = nodeB.getSnapshot();
      meta = {
        version: 1,
        activeClient,
        controlLock: true,
        sharedSession: true,
        nodeAConfig: {
          mode: snapA.mode,
          listenPort: snapA.listenPort,
          targetServer: snapA.targetServer,
          mcVersion: snapA.mcVersion,
          nickname: snapA.nickname,
          overrideNickname: snapA.overrideNickname,
          useProxy: snapA.useProxy,
          upstream: snapA.upstream,
        },
        nodeBConfig: {
          mode: snapB.mode,
          listenPort: snapB.listenPort,
          targetServer: snapB.targetServer,
          mcVersion: snapB.mcVersion,
          nickname: snapB.nickname,
          overrideNickname: snapB.overrideNickname,
          useProxy: snapB.useProxy,
          upstream: snapB.upstream,
        },
      };
      roomStates.set(id, meta);
    }
    return meta;
  };

  const getLocalAgentState = (room: string): LocalAgentState => {
    const rec = roomAgents.get(room);
    if (!rec) {
      return { connected: false, hostname: null, lanIp: null, lastSeen: null, lastPlayer: null };
    }
    const connected = Date.now() - rec.lastSeen < 10000;
    return {
      connected,
      hostname: rec.hostname,
      lanIp: rec.lanIp,
      lastSeen: rec.lastSeen,
      lastPlayer: rec.lastPlayer,
    };
  };

  pushLog('system', 'info', '[*] DualLink готов. Выберите сервер и версию Minecraft.');

  function getState(roomId = 'default'): DualLinkState {
    const room = sanitizeRoom(roomId);
    const snapA = nodeA.getSnapshot();
    const snapB = nodeB.getSnapshot();
    let peers = 0;
    for (const r of sseClients.values()) {
      if (r === room) peers += 1;
    }

    const localAgent = getLocalAgentState(room);

    if (room === 'default') {
      return {
        room,
        version: defaultVersion,
        connectedPeers: Math.max(1, peers),
        activeClient,
        controlLock: defaultControlLock,
        sharedSession: defaultSharedSession,
        nodesRunning: snapA.status === 'running' || snapB.status === 'running',
        localAgent,
        nodeA: snapA,
        nodeB: snapB,
        logs: logs.slice(-150),
        diagnostics: diagnostics.slice(0, 20),
      };
    }

    const meta = getOrCreateRoom(room);
    return {
      room,
      version: meta.version,
      connectedPeers: Math.max(1, peers),
      activeClient: meta.activeClient,
      controlLock: meta.controlLock,
      sharedSession: meta.sharedSession,
      nodesRunning: snapA.status === 'running' || snapB.status === 'running',
      localAgent,
      nodeA: {
        ...snapA,
        ...meta.nodeAConfig,
        modeLabel:
          meta.nodeAConfig.mode === 'mc-bridge'
            ? `MC -> ${meta.nodeAConfig.targetServer}`
            : meta.nodeAConfig.useProxy
            ? meta.nodeAConfig.upstream
            : 'DIRECT',
      },
      nodeB: {
        ...snapB,
        ...meta.nodeBConfig,
        modeLabel:
          meta.nodeBConfig.mode === 'mc-bridge'
            ? `MC -> ${meta.nodeBConfig.targetServer}`
            : meta.nodeBConfig.useProxy
            ? meta.nodeBConfig.upstream
            : 'DIRECT',
      },
      logs: logs.slice(-150),
      diagnostics: diagnostics.slice(0, 20),
    };
  }

  app.get('/api/state', (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room);
    res.json(getState(room));
  });

  app.post('/api/agent/heartbeat', (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room ?? req.body?.room);
    const hostname = String(req.body?.hostname ?? 'Local PC').trim().slice(0, 64) || 'Local PC';
    const lanIp = String(req.body?.lanIp ?? '127.0.0.1').trim().slice(0, 64) || '127.0.0.1';
    const lastPlayerRaw = req.body?.lastPlayer ? String(req.body.lastPlayer).trim().slice(0, 16) : null;
    const prev = roomAgents.get(room);
    const wasConnected = Boolean(prev && Date.now() - prev.lastSeen < 10000);
    roomAgents.set(room, {
      hostname,
      lanIp,
      lastSeen: Date.now(),
      lastPlayer: lastPlayerRaw || prev?.lastPlayer || null,
    });
    if (!wasConnected) {
      pushLog('system', 'success', `[ПК · ${room}] Подключён локальный мост: ${hostname} (${lanIp})`);
    } else if (lastPlayerRaw && lastPlayerRaw !== prev?.lastPlayer) {
      pushLog('system', 'info', `[ПК · ${room}] Игрок в игре: ${lastPlayerRaw}`);
    } else {
      broadcastState();
    }
    res.json({ ok: true });
  });

  app.get('/api/events', (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    sseClients.set(res, room);
    broadcastState();
    res.write(`data: ${JSON.stringify(getState(room))}\n\n`);

    const keepAlive = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
      broadcastState();
    });
  });

  app.post('/api/focus', (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room ?? req.body?.room);
    const requested = req.body?.client;
    const requestedLock = req.body?.controlLock;
    const requestedShared = req.body?.sharedSession;

    if (room === 'default') {
      const next: ClientId =
        requested === 'CLIENT A' || requested === 'CLIENT B'
          ? requested
          : activeClient === 'CLIENT A'
          ? 'CLIENT B'
          : 'CLIENT A';
      activeClient = next;
      if (typeof requestedLock === 'boolean') {
        defaultControlLock = requestedLock;
      }
      if (typeof requestedShared === 'boolean') {
        defaultSharedSession = requestedShared;
      }
      defaultVersion += 1;
      pushLog('focus', 'info', `[>] Управление передано: ${next}`);
      res.json(getState(room));
      return;
    }

    const meta = getOrCreateRoom(room);
    const next: ClientId =
      requested === 'CLIENT A' || requested === 'CLIENT B'
        ? requested
        : meta.activeClient === 'CLIENT A'
        ? 'CLIENT B'
        : 'CLIENT A';
    meta.activeClient = next;
    if (typeof requestedLock === 'boolean') {
      meta.controlLock = requestedLock;
    }
    if (typeof requestedShared === 'boolean') {
      meta.sharedSession = requestedShared;
    }
    meta.version += 1;
    pushLog('focus', 'info', `[Комната ${room}] Управление передано: ${next}`);
    res.json(getState(room));
  });

  app.post('/api/sync/config', (req: Request, res: Response) => {
    try {
      const room = sanitizeRoom(req.query.room ?? req.body?.room);
      const cfgA = req.body?.nodeA;
      const cfgB = req.body?.nodeB;
      if (!cfgA || !cfgB) {
        res.status(400).json({ error: 'Требуются параметры nodeA и nodeB' });
        return;
      }

      const portA = validateListenPort(cfgA.listenPort);
      const portB = validateListenPort(cfgB.listenPort);
      if (portA === portB) {
        res.status(400).json({ error: 'Локальные порты профилей A и B должны различаться' });
        return;
      }

      const modeA: NodeMode = cfgA.mode === 'socks5' ? 'socks5' : 'mc-bridge';
      const modeB: NodeMode = cfgB.mode === 'socks5' ? 'socks5' : 'mc-bridge';
      const targetA = String(cfgA.targetServer ?? 'mc.reallyworld.ru:25565').trim();
      const targetB = String(cfgB.targetServer ?? 'mc.reallyworld.ru:25565').trim();

      if (modeA === 'mc-bridge') parseMcTargetServer(targetA);
      if (modeB === 'mc-bridge') parseMcTargetServer(targetB);

      const mcVersionA = validateMcVersion(cfgA.mcVersion);
      const mcVersionB = validateMcVersion(cfgB.mcVersion);
      const nickA = validateNickname(cfgA.nickname);
      const nickB = validateNickname(cfgB.nickname);
      const overrideA = Boolean(cfgA.overrideNickname);
      const overrideB = Boolean(cfgB.overrideNickname);

      const useProxyA = Boolean(cfgA.useProxy);
      const useProxyB = Boolean(cfgB.useProxy);
      const upstreamA = String(cfgA.upstream ?? '').trim();
      const upstreamB = String(cfgB.upstream ?? '').trim();

      if (useProxyA) parseUpstream(upstreamA);
      if (useProxyB) parseUpstream(upstreamB);

      const nextA: ProfileConfig = {
        mode: modeA,
        listenPort: portA,
        targetServer: targetA,
        mcVersion: mcVersionA,
        nickname: nickA,
        overrideNickname: overrideA,
        useProxy: useProxyA,
        upstream: upstreamA,
      };
      const nextB: ProfileConfig = {
        mode: modeB,
        listenPort: portB,
        targetServer: targetB,
        mcVersion: mcVersionB,
        nickname: nickB,
        overrideNickname: overrideB,
        useProxy: useProxyB,
        upstream: upstreamB,
      };

      let targetChanged = false;
      if (room === 'default') {
        targetChanged =
          nodeA.targetServer !== nextA.targetServer ||
          nodeB.targetServer !== nextB.targetServer ||
          nodeA.mcVersion !== nextA.mcVersion ||
          nodeB.mcVersion !== nextB.mcVersion ||
          nodeA.nickname !== nextA.nickname;
        nodeA.mode = nextA.mode;
        nodeA.listenPort = nextA.listenPort;
        nodeA.targetServer = nextA.targetServer;
        nodeA.mcVersion = nextA.mcVersion;
        nodeA.nickname = nextA.nickname;
        nodeA.overrideNickname = nextA.overrideNickname;
        nodeA.useProxy = nextA.useProxy;
        nodeA.upstream = nextA.upstream;
        nodeB.mode = nextB.mode;
        nodeB.listenPort = nextB.listenPort;
        nodeB.targetServer = nextB.targetServer;
        nodeB.mcVersion = nextB.mcVersion;
        nodeB.nickname = nextB.nickname;
        nodeB.overrideNickname = nextB.overrideNickname;
        nodeB.useProxy = nextB.useProxy;
        nodeB.upstream = nextB.upstream;
        if (typeof req.body?.controlLock === 'boolean') {
          defaultControlLock = req.body.controlLock;
        }
        if (typeof req.body?.sharedSession === 'boolean') {
          defaultSharedSession = req.body.sharedSession;
        }
        defaultVersion += 1;
      } else {
        const meta = getOrCreateRoom(room);
        targetChanged =
          meta.nodeAConfig.targetServer !== nextA.targetServer ||
          meta.nodeBConfig.targetServer !== nextB.targetServer ||
          meta.nodeAConfig.mcVersion !== nextA.mcVersion ||
          meta.nodeBConfig.mcVersion !== nextB.mcVersion ||
          meta.nodeAConfig.nickname !== nextA.nickname;
        meta.nodeAConfig = nextA;
        meta.nodeBConfig = nextB;
        if (typeof req.body?.controlLock === 'boolean') {
          meta.controlLock = req.body.controlLock;
        }
        if (typeof req.body?.sharedSession === 'boolean') {
          meta.sharedSession = req.body.sharedSession;
        }
        meta.version += 1;
      }

      if (targetChanged) {
        const verSuffix = mcVersionA !== 'auto' ? ` (${mcVersionA})` : '';
        const nickSuffix = nickA ? ` · ник ${nickA}` : '';
        pushLog('system', 'info', `[Синхр. · ${room}] Сервер: ${targetA}${verSuffix}${nickSuffix}`);
      } else {
        broadcastState();
      }
      res.json(getState(room));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка синхронизации';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/nodes/start', async (req: Request, res: Response) => {
    try {
      const room = sanitizeRoom(req.query.room ?? req.body?.room);
      const cfgA = req.body?.nodeA;
      const cfgB = req.body?.nodeB;
      if (!cfgA || !cfgB) {
        res.status(400).json({ error: 'Требуются параметры nodeA и nodeB' });
        return;
      }

      const portA = validateListenPort(cfgA.listenPort);
      const portB = validateListenPort(cfgB.listenPort);
      if (portA === portB) {
        res.status(400).json({ error: 'Локальные порты профилей A и B должны различаться' });
        return;
      }

      const modeA: NodeMode = cfgA.mode === 'socks5' ? 'socks5' : 'mc-bridge';
      const modeB: NodeMode = cfgB.mode === 'socks5' ? 'socks5' : 'mc-bridge';
      const targetA = String(cfgA.targetServer ?? 'mc.reallyworld.ru:25565').trim();
      const targetB = String(cfgB.targetServer ?? 'mc.reallyworld.ru:25565').trim();

      if (modeA === 'mc-bridge') parseMcTargetServer(targetA);
      if (modeB === 'mc-bridge') parseMcTargetServer(targetB);

      const mcVersionA = validateMcVersion(cfgA.mcVersion);
      const mcVersionB = validateMcVersion(cfgB.mcVersion);
      const nickA = validateNickname(cfgA.nickname);
      const nickB = validateNickname(cfgB.nickname);
      const overrideA = Boolean(cfgA.overrideNickname);
      const overrideB = Boolean(cfgB.overrideNickname);

      const useProxyA = Boolean(cfgA.useProxy);
      const useProxyB = Boolean(cfgB.useProxy);
      const upstreamA = String(cfgA.upstream ?? '').trim();
      const upstreamB = String(cfgB.upstream ?? '').trim();

      if (useProxyA) parseUpstream(upstreamA);
      if (useProxyB) parseUpstream(upstreamB);

      const nextA: ProfileConfig = {
        mode: modeA,
        listenPort: portA,
        targetServer: targetA,
        mcVersion: mcVersionA,
        nickname: nickA,
        overrideNickname: overrideA,
        useProxy: useProxyA,
        upstream: upstreamA,
      };
      const nextB: ProfileConfig = {
        mode: modeB,
        listenPort: portB,
        targetServer: targetB,
        mcVersion: mcVersionB,
        nickname: nickB,
        overrideNickname: overrideB,
        useProxy: useProxyB,
        upstream: upstreamB,
      };

      if (room === 'default') {
        defaultVersion += 1;
      } else {
        const meta = getOrCreateRoom(room);
        meta.nodeAConfig = nextA;
        meta.nodeBConfig = nextB;
        meta.version += 1;
      }

      await nodeA.start(nextA);
      await nodeB.start(nextB);

      res.json(getState(room));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка запуска узлов';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/nodes/stop', async (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room ?? req.body?.room);
    if (room === 'default') {
      defaultVersion += 1;
    } else {
      getOrCreateRoom(room).version += 1;
    }
    await nodeA.stop();
    await nodeB.stop();
    res.json(getState(room));
  });

  app.post('/api/logs/clear', (req: Request, res: Response) => {
    const room = sanitizeRoom(req.query.room ?? req.body?.room);
    logs.length = 0;
    pushLog('system', 'info', '[*] Журнал очищен');
    res.json(getState(room));
  });

  app.post('/api/diagnostics/relay', async (req: Request, res: Response) => {
    const profile = req.body?.profile === 'B' ? 'B' : 'A';
    const node = profile === 'A' ? nodeA : nodeB;
    const snap = node.getSnapshot();
    const started = performance.now();
    const frames: string[] = [];

    if (snap.status !== 'running') {
      const result: DiagnosticResult = {
        id: nextDiagId++,
        timestamp: nowTimestamp(),
        profile,
        kind: 'relay-echo',
        target: `127.0.0.1:${snap.listenPort}`,
        ok: false,
        latencyMs: 0,
        frames: ['Node is stopped'],
        detail: `Узел ${profile} (127.0.0.1:${snap.listenPort}) остановлен. Запустите узлы перед проверкой.`,
      };
      diagnostics.unshift(result);
      if (diagnostics.length > 20) diagnostics.pop();
      broadcastState();
      res.json(result);
      return;
    }

    if (snap.mode === 'mc-bridge') {
      try {
        let infoSummary = '';
        await new Promise<void>((resolve, reject) => {
          const sock = net.createConnection({ host: '127.0.0.1', port: snap.listenPort });
          let rx = Buffer.alloc(0);
          let settled = false;
          const finish = (err?: unknown) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            sock.destroy();
            if (err) reject(err);
            else resolve();
          };
          const timer = setTimeout(() => {
            finish(new Error(`Таймаут MC-моста 127.0.0.1:${snap.listenPort}`));
          }, 5000);

          sock.on('error', (err) => {
            finish(err);
          });

          sock.once('connect', () => {
            frames.push(`TCP CONNECT 127.0.0.1:${snap.listenPort} -> OK`);
            if (snap.useProxy) {
              frames.push(`BRIDGE MODE: upstream SOCKS5 ${snap.upstream}`);
              infoSummary = `Локальный MC-мост 0.0.0.0:${snap.listenPort} готов перенаправлять на ${snap.targetServer} через ${snap.upstream}.`;
              finish();
              return;
            }
            const hostBuf = Buffer.from('0.0.0.0', 'utf-8');
            const portBuf = Buffer.alloc(2);
            portBuf.writeUInt16BE(snap.listenPort, 0);
            const handshakeBody = Buffer.concat([
              Buffer.from([0x00]),
              writeMcVarInt(getMcProtocolNumber(snap.mcVersion) ?? 769),
              writeMcVarInt(hostBuf.length),
              hostBuf,
              portBuf,
              writeMcVarInt(1),
            ]);
            const handshakePacket = Buffer.concat([writeMcVarInt(handshakeBody.length), handshakeBody]);
            sock.write(Buffer.concat([handshakePacket, Buffer.from([0x01, 0x00])]));
            frames.push(`TX MC Handshake (0.0.0.0:${snap.listenPort}) -> rewrite to ${snap.targetServer}`);
          });

          sock.on('data', (chunk: Buffer) => {
            rx = Buffer.concat([rx, chunk]);
            try {
              const pktLen = readMcVarInt(rx, 0);
              if (!pktLen || rx.length < pktLen.nextOffset + pktLen.value) return;
              const pktId = readMcVarInt(rx, pktLen.nextOffset);
              if (!pktId || pktId.value !== 0) throw new Error('Invalid MC status packet');
              const jsonLen = readMcVarInt(rx, pktId.nextOffset);
              if (!jsonLen || rx.length < jsonLen.nextOffset + jsonLen.value) return;
              const jsonStr = rx.subarray(jsonLen.nextOffset, jsonLen.nextOffset + jsonLen.value).toString('utf-8');
              const parsed = JSON.parse(jsonStr) as {
                version?: { name?: string };
                players?: { online?: number; max?: number };
              };
              frames.push(
                `RX MC Status: ${parsed.version?.name ?? 'MC'} (${parsed.players?.online ?? '?'}/${parsed.players?.max ?? '?'})`
              );
              infoSummary = `MC-мост 0.0.0.0:${snap.listenPort} -> ${snap.targetServer} работает (${parsed.players?.online ?? '?'}/${parsed.players?.max ?? '?'} онлайн).`;
              finish();
            } catch (e) {
              finish(e);
            }
          });
        });

        const latencyMs = Math.round(performance.now() - started);
        const result: DiagnosticResult = {
          id: nextDiagId++,
          timestamp: nowTimestamp(),
          profile,
          kind: 'relay-echo',
          target: `0.0.0.0:${snap.listenPort} -> ${snap.targetServer}`,
          ok: true,
          latencyMs,
          frames,
          detail: infoSummary,
        };
        diagnostics.unshift(result);
        if (diagnostics.length > 20) diagnostics.pop();
        pushLog('diag', 'success', `[MC-мост ${profile}] ${snap.targetServer} ответил через порт ${snap.listenPort} (${latencyMs} мс)`);
        res.json(result);
        return;
      } catch (err) {
        const latencyMs = Math.round(performance.now() - started);
        const msg = err instanceof Error ? err.message : String(err);
        const result: DiagnosticResult = {
          id: nextDiagId++,
          timestamp: nowTimestamp(),
          profile,
          kind: 'relay-echo',
          target: `0.0.0.0:${snap.listenPort} -> ${snap.targetServer}`,
          ok: false,
          latencyMs,
          frames,
          detail: msg,
        };
        diagnostics.unshift(result);
        if (diagnostics.length > 20) diagnostics.pop();
        pushLog('diag', 'error', `[MC-мост ${profile}] Ошибка: ${msg}`);
        res.json(result);
        return;
      }
    }

    if (snap.useProxy) {
      // Verify local SOCKS5 greeting only when upstream mode is active so we don't depend on external proxy availability
      try {
        await new Promise<void>((resolve, reject) => {
          const sock = net.createConnection({ host: '127.0.0.1', port: snap.listenPort });
          let settled = false;
          const finish = (err?: unknown) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reader.detach();
            sock.destroy();
            if (err) reject(err);
            else resolve();
          };
          sock.on('error', (err) => finish(err));
          const reader = new SocketByteReader(sock);
          const timer = setTimeout(() => {
            finish(new Error('Таймаут локального SOCKS5-приветствия'));
          }, 4000);
          sock.once('connect', async () => {
            try {
              frames.push(`TCP CONNECT 127.0.0.1:${snap.listenPort} -> OK`);
              sock.write(Buffer.from([0x05, 0x01, 0x00]));
              frames.push('TX Greeting: 05 01 00 (VER=5, NO_AUTH)');
              const greetingResp = await reader.readExact(2, 3000);
              frames.push(
                `RX Greeting: ${greetingResp[0].toString(16).padStart(2, '0')} ${greetingResp[1].toString(16).padStart(2, '0')}`
              );
              if (greetingResp[0] !== 0x05 || greetingResp[1] !== 0x00) {
                throw new Error('Некорректный ответ SOCKS5 greeting');
              }
              finish();
            } catch (e) {
              finish(e);
            }
          });
        });

        const latencyMs = Math.round(performance.now() - started);
        const result: DiagnosticResult = {
          id: nextDiagId++,
          timestamp: nowTimestamp(),
          profile,
          kind: 'relay-echo',
          target: `127.0.0.1:${snap.listenPort} -> ${snap.upstream}`,
          ok: true,
          latencyMs,
          frames,
          detail: `Локальный SOCKS5-приёмник 127.0.0.1:${snap.listenPort} ответил на рукопожатие (режим апстрима ${snap.upstream}).`,
        };
        diagnostics.unshift(result);
        if (diagnostics.length > 20) diagnostics.pop();
        pushLog('diag', 'success', `[Тест ${profile}] Локальный SOCKS5 greeting OK (${latencyMs} мс)`);
        res.json(result);
        return;
      } catch (err) {
        const latencyMs = Math.round(performance.now() - started);
        const msg = err instanceof Error ? err.message : String(err);
        const result: DiagnosticResult = {
          id: nextDiagId++,
          timestamp: nowTimestamp(),
          profile,
          kind: 'relay-echo',
          target: `127.0.0.1:${snap.listenPort}`,
          ok: false,
          latencyMs,
          frames,
          detail: msg,
        };
        diagnostics.unshift(result);
        if (diagnostics.length > 20) diagnostics.pop();
        pushLog('diag', 'error', `[Тест ${profile}] Ошибка: ${msg}`);
        res.json(result);
        return;
      }
    }

    // Full end-to-end SOCKS5 CONNECT + payload echo relay in DIRECT mode
    try {
      await new Promise<void>((resolve, reject) => {
        const sock = net.createConnection({ host: '127.0.0.1', port: snap.listenPort });
        let settled = false;
        const finish = (err?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reader.detach();
          sock.destroy();
          if (err) reject(err);
          else resolve();
        };
        sock.on('error', (err) => finish(err));
        const reader = new SocketByteReader(sock);
        const timer = setTimeout(() => {
          finish(new Error('Таймаут сквозного SOCKS5-теста'));
        }, 5000);

        sock.once('connect', async () => {
          try {
            frames.push(`TCP CONNECT 127.0.0.1:${snap.listenPort} -> OK`);
            sock.write(Buffer.from([0x05, 0x01, 0x00]));
            frames.push('TX Greeting: 05 01 00');

            const g = await reader.readExact(2, 3000);
            frames.push(`RX Greeting: ${g[0].toString(16).padStart(2, '0')} ${g[1].toString(16).padStart(2, '0')}`);
            if (g[0] !== 0x05 || g[1] !== 0x00) throw new Error('Invalid SOCKS5 greeting');

            const portBuf = Buffer.alloc(2);
            portBuf.writeUInt16BE(echoPort, 0);
            const connectReq = Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x01, 127, 0, 0, 1]), portBuf]);
            sock.write(connectReq);
            frames.push(`TX CONNECT: 127.0.0.1:${echoPort} (ATYP=0x01)`);

            const connResp = await reader.readExact(10, 3000);
            frames.push(`RX CONNECT: REP=0x${connResp[1].toString(16).padStart(2, '0')}`);
            if (connResp[0] !== 0x05 || connResp[1] !== 0x00) {
              throw new Error(`SOCKS5 CONNECT failed with code ${connResp[1]}`);
            }

            const payload = Buffer.from('DUALLINK_ECHO_1_21_11', 'utf-8');
            sock.write(payload);
            const echoed = await reader.readExact(payload.length, 3000);
            if (!echoed.equals(payload)) {
              throw new Error('Echo payload mismatch');
            }
            frames.push(`RELAY ECHO: ${payload.length} bytes verified`);
            finish();
          } catch (e) {
            finish(e);
          }
        });
      });

      const latencyMs = Math.round(performance.now() - started);
      const result: DiagnosticResult = {
        id: nextDiagId++,
        timestamp: nowTimestamp(),
        profile,
        kind: 'relay-echo',
        target: `127.0.0.1:${snap.listenPort} -> 127.0.0.1:${echoPort}`,
        ok: true,
        latencyMs,
        frames,
        detail: `Сквозной цикл SOCKS5 (CONNECT + релей ${21} байт) успешно пройден за ${latencyMs} мс.`,
      };
      diagnostics.unshift(result);
      if (diagnostics.length > 20) diagnostics.pop();
      pushLog('diag', 'success', `[Тест ${profile}] Сквозной SOCKS5-релей пройден (${latencyMs} мс)`);
      res.json(result);
    } catch (err) {
      const latencyMs = Math.round(performance.now() - started);
      const msg = err instanceof Error ? err.message : String(err);
      const result: DiagnosticResult = {
        id: nextDiagId++,
        timestamp: nowTimestamp(),
        profile,
        kind: 'relay-echo',
        target: `127.0.0.1:${snap.listenPort}`,
        ok: false,
        latencyMs,
        frames,
        detail: msg,
      };
      diagnostics.unshift(result);
      if (diagnostics.length > 20) diagnostics.pop();
      pushLog('diag', 'error', `[Тест ${profile}] Ошибка: ${msg}`);
      res.json(result);
    }
  });

  app.post('/api/diagnostics/upstream', async (req: Request, res: Response) => {
    const profile = req.body?.profile === 'B' ? 'B' : 'A';
    const rawUpstream = String(req.body?.upstream ?? '').trim();
    const started = performance.now();
    const frames: string[] = [];

    try {
      const { host, port } = parseUpstream(rawUpstream);
      await new Promise<void>((resolve, reject) => {
        const sock = net.createConnection({ host, port });
        let settled = false;
        const finish = (err?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reader.detach();
          sock.destroy();
          if (err) reject(err);
          else resolve();
        };
        sock.on('error', (err) => finish(err));
        const reader = new SocketByteReader(sock);
        const timer = setTimeout(() => {
          finish(new Error(`Таймаут подключения к ${host}:${port} (4000 мс)`));
        }, 4000);

        sock.once('connect', async () => {
          try {
            frames.push(`TCP CONNECT ${host}:${port} -> OK`);
            sock.write(Buffer.from([0x05, 0x01, 0x00]));
            frames.push('TX Greeting: 05 01 00');
            const g = await reader.readExact(2, 3000);
            frames.push(`RX Greeting: ${g[0].toString(16).padStart(2, '0')} ${g[1].toString(16).padStart(2, '0')}`);
            if (g[0] !== 0x05 || g[1] !== 0x00) {
              throw new Error(`Апстрим отклонил NO_AUTH (метод 0x${g[1].toString(16).padStart(2, '0')})`);
            }
            finish();
          } catch (e) {
            finish(e);
          }
        });
      });

      const latencyMs = Math.round(performance.now() - started);
      const result: DiagnosticResult = {
        id: nextDiagId++,
        timestamp: nowTimestamp(),
        profile,
        kind: 'upstream-probe',
        target: `${host}:${port}`,
        ok: true,
        latencyMs,
        frames,
        detail: `Внешний SOCKS5-сервер ${host}:${port} доступен и поддерживает NO_AUTH (${latencyMs} мс).`,
      };
      diagnostics.unshift(result);
      if (diagnostics.length > 20) diagnostics.pop();
      pushLog('diag', 'success', `[Апстрим ${profile}] ${host}:${port} доступен (${latencyMs} мс)`);
      res.json(result);
    } catch (err) {
      const latencyMs = Math.round(performance.now() - started);
      const msg = err instanceof Error ? err.message : String(err);
      const result: DiagnosticResult = {
        id: nextDiagId++,
        timestamp: nowTimestamp(),
        profile,
        kind: 'upstream-probe',
        target: rawUpstream || '—',
        ok: false,
        latencyMs,
        frames,
        detail: msg,
      };
      diagnostics.unshift(result);
      if (diagnostics.length > 20) diagnostics.pop();
      pushLog('diag', 'warn', `[Апстрим ${profile}] ${msg}`);
      res.json(result);
    }
  });

  app.post('/api/diagnostics/mc-ping', async (req: Request, res: Response) => {
    const rawAddress = String(req.body?.address ?? '').trim();
    const started = performance.now();

    const isPrivateIp = (ip: string): boolean => {
      const clean = ip.toLowerCase();
      if (net.isIPv4(clean)) {
        const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
        if (parts.length !== 4) return true;
        const [a, b] = parts;
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        if (a >= 224) return true;
        return false;
      }
      if (net.isIPv6(clean)) {
        if (clean === '::1' || clean === '::') return true;
        if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
        if (clean.startsWith('::ffff:')) {
          return isPrivateIp(clean.slice(7));
        }
        return false;
      }
      return true;
    };

    const writeVarInt = (value: number): Buffer => {
      const bytes: number[] = [];
      let v = value >>> 0;
      do {
        let temp = v & 0x7f;
        v >>>= 7;
        if (v !== 0) temp |= 0x80;
        bytes.push(temp);
      } while (v !== 0);
      return Buffer.from(bytes);
    };

    const readVarIntFromBuffer = (buf: Buffer, offset: number): { value: number; nextOffset: number } | null => {
      let numRead = 0;
      let result = 0;
      while (offset + numRead < buf.length) {
        const read = buf[offset + numRead];
        result |= (read & 0x7f) << (7 * numRead);
        numRead += 1;
        if (numRead > 5) throw new Error('VarInt too big');
        if ((read & 0x80) === 0) {
          return { value: result, nextOffset: offset + numRead };
        }
      }
      return null;
    };

    const extractMotdText = (desc: unknown): string | null => {
      if (typeof desc === 'string') return desc.replace(/§[0-9a-fk-or]/gi, '').trim();
      if (desc && typeof desc === 'object') {
        const obj = desc as { text?: unknown; extra?: unknown[] };
        let out = typeof obj.text === 'string' ? obj.text : '';
        if (Array.isArray(obj.extra)) {
          for (const part of obj.extra) {
            const sub = extractMotdText(part);
            if (sub) out += sub;
          }
        }
        return out.replace(/§[0-9a-fk-or]/gi, '').trim() || null;
      }
      return null;
    };

    try {
      if (!rawAddress || /[\s/\\]/.test(rawAddress) || rawAddress.length > 253) {
        throw new Error('Введите корректный адрес сервера, например mc.reallyworld.ru');
      }

      let host = rawAddress;
      let port = 25565;
      const lastColon = rawAddress.lastIndexOf(':');
      if (lastColon !== -1 && !rawAddress.startsWith('[')) {
        host = rawAddress.slice(0, lastColon).trim();
        const pStr = rawAddress.slice(lastColon + 1).trim();
        if (!/^\d{1,5}$/.test(pStr)) throw new Error('Некорректный порт сервера');
        port = Number.parseInt(pStr, 10);
        if (port < 1 || port > 65535) throw new Error('Порт должен быть в диапазоне 1–65535');
      }

      if (host.toLowerCase() === 'localhost' || isBlockedTargetHost(host)) {
        throw new Error('Укажите публичный IP или домен сервера Minecraft (не 127.0.0.1)');
      }

      let connectHost = host;
      let connectPort = port;

      if (lastColon === -1 && net.isIP(host) === 0) {
        try {
          const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
          if (srv.length > 0 && srv[0].name) {
            connectHost = srv[0].name;
            connectPort = srv[0].port || 25565;
          }
        } catch {
          // No SRV record; fall back to direct A/AAAA lookup
        }
      }

      let resolvedIp = connectHost;
      if (net.isIP(connectHost) === 0) {
        const looked = await dns.lookup(connectHost, { family: 4 }).catch(() => dns.lookup(connectHost));
        resolvedIp = looked.address;
      }

      if (isPrivateIp(resolvedIp)) {
        throw new Error('Указанный адрес указывает на локальную или приватную сеть');
      }

      const payloadResult = await new Promise<McPingResult>((resolve, reject) => {
        const sock = net.createConnection({ host: resolvedIp, port: connectPort });
        let rx = Buffer.alloc(0);
        let settled = false;
        const finish = (err?: unknown, result?: McPingResult) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          sock.destroy();
          if (err) reject(err);
          else if (result) resolve(result);
        };
        const timer = setTimeout(() => {
          finish(new Error(`Сервер ${host}:${connectPort} не ответил за 5000 мс`));
        }, 5000);

        sock.on('error', (err) => {
          finish(err);
        });

        sock.once('connect', () => {
          const hostBuf = Buffer.from(host, 'utf-8');
          const portBuf = Buffer.alloc(2);
          portBuf.writeUInt16BE(connectPort, 0);
          const pingProto = getMcProtocolNumber(String(req.body?.mcVersion ?? 'auto')) ?? 769;
          const handshakeBody = Buffer.concat([
            Buffer.from([0x00]),
            writeVarInt(pingProto),
            writeVarInt(hostBuf.length),
            hostBuf,
            portBuf,
            writeVarInt(1),
          ]);
          const handshakePacket = Buffer.concat([writeVarInt(handshakeBody.length), handshakeBody]);
          const statusReqPacket = Buffer.from([0x01, 0x00]);
          sock.write(Buffer.concat([handshakePacket, statusReqPacket]));
        });

        sock.on('data', (chunk: Buffer) => {
          rx = Buffer.concat([rx, chunk]);
          try {
            const pktLenInfo = readVarIntFromBuffer(rx, 0);
            if (!pktLenInfo) return;
            const totalNeeded = pktLenInfo.nextOffset + pktLenInfo.value;
            if (rx.length < totalNeeded) return;

            const pktIdInfo = readVarIntFromBuffer(rx, pktLenInfo.nextOffset);
            if (!pktIdInfo || pktIdInfo.value !== 0) {
              throw new Error('Неожиданный формат ответа сервера Minecraft');
            }
            const jsonLenInfo = readVarIntFromBuffer(rx, pktIdInfo.nextOffset);
            if (!jsonLenInfo) return;
            const jsonStart = jsonLenInfo.nextOffset;
            const jsonEnd = jsonStart + jsonLenInfo.value;
            if (rx.length < jsonEnd) return;

            const jsonStr = rx.subarray(jsonStart, jsonEnd).toString('utf-8');
            const parsed = JSON.parse(jsonStr) as {
              version?: { name?: string };
              players?: { online?: number; max?: number };
              description?: unknown;
            };

            finish(undefined, {
              ok: true,
              host,
              port: connectPort,
              latencyMs: Math.round(performance.now() - started),
              version: parsed.version?.name ?? null,
              playersOnline: typeof parsed.players?.online === 'number' ? parsed.players.online : null,
              playersMax: typeof parsed.players?.max === 'number' ? parsed.players.max : null,
              motd: extractMotdText(parsed.description),
              error: null,
            });
          } catch (err) {
            finish(err);
          }
        });
      });

      pushLog(
        'diag',
        'success',
        `[MC Ping] ${payloadResult.host}:${payloadResult.port} онлайн (${payloadResult.latencyMs} мс)`
      );
      res.json(payloadResult);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const latencyMs = Math.round(performance.now() - started);
      const failResult: McPingResult = {
        ok: false,
        host: rawAddress || '—',
        port: 25565,
        latencyMs,
        version: null,
        playersOnline: null,
        playersMax: null,
        motd: null,
        error: msg,
      };
      pushLog('diag', 'warn', `[MC Ping] ${msg}`);
      res.json(failResult);
    }
  });

  app.get('/api/script/download', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="duallink_1.21.11.py"');
    res.send(FIXED_PYTHON_SCRIPT);
  });

  app.get('/api/node-script/download', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mimic-node.mjs"');
    res.send(STANDALONE_NODE_SCRIPT);
  });

  // MIMIC Accounts, 3-Day Free Trial, Google OAuth & YooKassa Billing
  const authBuckets = new Map<string, { count: number; reset: number }>();

  const getBaseUrl = (req: Request): string => {
    if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = req.headers.host || `127.0.0.1:${PORT}`;
    return `${protoHeader}://${host}`;
  };

  const getClientIp = (req: Request): string => {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req.socket?.remoteAddress || 'unknown';
  };

  const checkRateLimit = (key: string, limit: number, windowMs: number) => {
    const now = Date.now();
    let bucket = authBuckets.get(key);
    if (!bucket || now > bucket.reset) {
      bucket = { count: 0, reset: now + windowMs };
      authBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (authBuckets.size > 4000) {
      for (const [k, v] of authBuckets.entries()) {
        if (v.reset < now) authBuckets.delete(k);
      }
    }
    return {
      ok: bucket.count <= limit,
      retry: Math.max(1, Math.ceil((bucket.reset - now) / 1000)),
    };
  };

  const isSameOrigin = (req: Request): boolean => {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  };

  const LOGIN_RE = /^[a-zA-Z0-9_.-]{3,24}$/;

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      google: googleConfigured(),
      yookassa: yookassaConfigured(),
      payments: paymentsMode(),
      trialDays: TRIAL_DAYS,
    });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'origin' });
      return;
    }
    const rl = checkRateLimit(`reg:${getClientIp(req)}`, 8, 60 * 60 * 1000);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retry));
      res.status(429).json({ error: 'rate', message: 'Слишком много попыток. Попробуйте чуть позже.' });
      return;
    }

    const login = String(req.body?.login ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!LOGIN_RE.test(login)) {
      res.status(400).json({
        error: 'login',
        message: 'Логин: 3–24 символа, латиница, цифры, точка, дефис или _',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'password', message: 'Пароль должен быть не короче 8 символов' });
      return;
    }
    if (findUser((u) => u.loginLower === login.toLowerCase())) {
      res.status(409).json({ error: 'login_taken', message: 'Такой логин уже занят' });
      return;
    }

    const salt = makeSalt();
    const user = createAccount({
      login,
      passHash: hashPassword(password, salt),
      passSalt: salt,
      via: 'password',
    });
    const token = createSessionToken(user.id);
    res.setHeader('Set-Cookie', sessionCookie(token, getBaseUrl(req)));
    res.json({ user: publicUser(user) });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'origin' });
      return;
    }
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`login-ip:${ip}`, 25, 10 * 60 * 1000);
    if (!ipLimit.ok) {
      res.setHeader('Retry-After', String(ipLimit.retry));
      res.status(429).json({ error: 'rate', message: 'Слишком много попыток входа. Попробуйте позже.' });
      return;
    }

    const login = String(req.body?.login ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const attempt = checkRateLimit(`login:${ip}:${login}`, 10, 15 * 60 * 1000);
    if (!attempt.ok) {
      res.setHeader('Retry-After', String(attempt.retry));
      res.status(429).json({ error: 'rate', message: 'Слишком много попыток входа. Попробуйте позже.' });
      return;
    }

    const user = findUser((u) => u.loginLower === login);
    if (!user || !checkPassword(password, user)) {
      res.status(401).json({ error: 'bad_login', message: 'Неверный логин или пароль' });
      return;
    }
    const token = createSessionToken(user.id);
    res.setHeader('Set-Cookie', sessionCookie(token, getBaseUrl(req)));
    res.json({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'origin' });
      return;
    }
    res.setHeader('Set-Cookie', clearCookie(SESSION_COOKIE));
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const user = userFromRequest(req);
    res.json({ user: publicUser(user) });
  });

  app.get('/api/auth/google', (req: Request, res: Response) => {
    if (!googleConfigured()) {
      res.redirect('/?auth=unconfigured');
      return;
    }
    const state = crypto.randomBytes(16).toString('hex');
    const base = getBaseUrl(req);
    res.setHeader(
      'Set-Cookie',
      serializeCookie(OAUTH_COOKIE, state, { maxAge: 600, secure: /^https:/i.test(base) })
    );
    res.redirect(buildGoogleAuthUrl(base, state));
  });

  app.get('/api/auth/google/callback', async (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    if (req.query.error) {
      res.redirect('/?auth=denied');
      return;
    }
    if (!googleConfigured()) {
      res.redirect('/?auth=unconfigured');
      return;
    }
    if (!req.query.state || String(req.query.state) !== cookies[OAUTH_COOKIE]) {
      res.redirect('/?auth=state');
      return;
    }
    if (!req.query.code) {
      res.redirect('/?auth=error');
      return;
    }

    try {
      const base = getBaseUrl(req);
      const profile = await fetchGoogleProfile(String(req.query.code), base);
      let user = findUser((u) => u.googleId === profile.sub);
      if (!user && profile.email) {
        user = findUser((u) => Boolean(u.email && u.email.toLowerCase() === profile.email!.toLowerCase()));
        if (user) {
          user = updateUser(user.id, {
            googleId: profile.sub || null,
            avatar: profile.picture || user.avatar,
          });
        }
      }
      if (!user) {
        const baseLogin = (profile.email || 'player').split('@')[0];
        user = createAccount({
          login: slugLogin(baseLogin),
          name: profile.name || baseLogin,
          email: profile.email || null,
          avatar: profile.picture || null,
          googleId: profile.sub || null,
          via: 'google',
        });
      }
      const token = createSessionToken(user.id);
      res.setHeader('Set-Cookie', [sessionCookie(token, base), clearCookie(OAUTH_COOKIE)]);
      res.redirect('/?auth=ok');
    } catch {
      res.redirect('/?auth=error');
    }
  });

  app.post('/api/trial/activate', (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'origin' });
      return;
    }
    const user = userFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'auth', message: 'Войдите в аккаунт для активации пробного периода' });
      return;
    }
    if (hasActiveAccess(user)) {
      res.status(409).json({ error: 'already_active', message: 'На аккаунте уже есть активный доступ' });
      return;
    }
    if (user.trialUsed) {
      res.status(409).json({ error: 'trial_used', message: 'Пробный период уже использован на этом аккаунте' });
      return;
    }
    const rl = checkRateLimit(`trial:${getClientIp(req)}`, 5, 24 * 60 * 60 * 1000);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retry));
      res.status(429).json({ error: 'rate', message: 'Лимит активаций пробного периода с этого IP исчерпан' });
      return;
    }
    const result = activateTrialForUser(user.id);
    if (!result.ok) {
      res.status(result.code).json({ error: result.error, message: result.message });
      return;
    }
    pushLog('system', 'success', `[Пробный период] Активирован на ${TRIAL_DAYS} дн. для @${result.user.login}`);
    res.json({ user: publicUser(result.user) });
  });

  app.post('/api/payments', async (req: Request, res: Response) => {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'origin' });
      return;
    }
    const user = userFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'auth', message: 'Нужно войти в аккаунт' });
      return;
    }
    const rl = checkRateLimit(`pay:${user.id}`, 6, 10 * 60 * 1000);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retry));
      res.status(429).json({ error: 'rate', message: 'Слишком много попыток оплаты. Подождите пару минут.' });
      return;
    }
    const payMethod = req.body?.method === 'card' ? 'card' : 'sbp';
    try {
      const payment = await createYookassaPayment(user, payMethod, getBaseUrl(req));
      res.json({
        payment: {
          id: payment.id,
          status: payment.status,
          method: payment.method,
          confirmation: payment.confirmation,
        },
      });
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'not_configured') {
        res.status(503).json({
          error: 'not_configured',
          message: 'Оплата ещё не подключена: магазин ЮKassa не настроен',
        });
        return;
      }
      res.status(502).json({
        error: 'provider',
        message: 'Платёжный сервис не ответил. Попробуйте ещё раз.',
      });
    }
  });

  app.get('/api/payments/latest', async (req: Request, res: Response) => {
    const user = userFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'auth', message: 'Нужно войти в аккаунт' });
      return;
    }
    const last = lastPayment(user.id);
    if (!last) {
      res.json({ payment: null, user: publicUser(user) });
      return;
    }
    const fresh = await refreshYookassaPayment(last);
    const owner = findUser((u) => u.id === user.id);
    res.json({
      payment: {
        id: fresh.id,
        status: fresh.status,
        method: fresh.method,
        confirmation: fresh.confirmation,
      },
      user: publicUser(owner),
    });
  });

  app.get('/api/payments/:id', async (req: Request, res: Response) => {
    const user = userFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'auth', message: 'Нужно войти в аккаунт' });
      return;
    }
    const paymentId = String(req.params.id || '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(paymentId)) {
      res.status(400).json({ error: 'bad_id' });
      return;
    }
    const payment = getPayment(paymentId);
    if (!payment || payment.userId !== user.id) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    const fresh = await refreshYookassaPayment(payment);
    const owner = findUser((u) => u.id === user.id);
    res.json({
      payment: {
        id: fresh.id,
        status: fresh.status,
        method: fresh.method,
      },
      user: publicUser(owner),
    });
  });

  app.post('/api/payments/webhook', async (req: Request, res: Response) => {
    const id = req.body?.object?.id;
    if (typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      const payment = getPayment(id);
      if (payment) await refreshYookassaPayment(payment);
    }
    res.json({ ok: true });
  });

  // 1-PC Windows .exe build registry and template cache
  const execFileAsync = promisify(execFile);
  const exeActivations = new Map<string, { hwid: string; hostname: string; activatedAt: number }>();
  const prebuiltCacheDir = path.resolve(__dirname, '.mimic-cache');
  const winCacheDir = path.join(os.tmpdir(), 'duallink-win-cache');
  let winTemplateBuildPromise: Promise<{ hash: string; buffer: Buffer }> | null = null;
  let winTemplateCached: { hash: string; buffer: Buffer } | null = null;

  async function getWindowsExeTemplate(): Promise<Buffer> {
    const runnerPath = path.resolve(__dirname, 'src/windows/windowsRunner.ts');
    const guiPath = path.resolve(__dirname, 'src/windows/windowsGuiHtml.ts');
    const [runnerSrc, guiSrc] = await Promise.all([
      fs.readFile(runnerPath, 'utf-8'),
      fs.readFile(guiPath, 'utf-8'),
    ]);
    const sourceHash = crypto
      .createHash('sha256')
      .update(runnerSrc)
      .update(guiSrc)
      .digest('hex')
      .slice(0, 16);

    if (winTemplateCached && winTemplateCached.hash === sourceHash) {
      return winTemplateCached.buffer;
    }

    if (winTemplateBuildPromise) {
      const built = await winTemplateBuildPromise;
      if (built.hash === sourceHash) return built.buffer;
    }

    winTemplateBuildPromise = (async () => {
      const fileName = `MIMIC-template-${sourceHash}.exe`;
      for (const candidateDir of [prebuiltCacheDir, winCacheDir]) {
        try {
          const existing = await fs.readFile(path.join(candidateDir, fileName));
          if (existing.length > 10_000_000) {
            winTemplateCached = { hash: sourceHash, buffer: existing };
            return winTemplateCached;
          }
        } catch {
          // Not built in this directory yet
        }
      }

      await fs.mkdir(winCacheDir, { recursive: true });
      const cachedExePath = path.join(winCacheDir, fileName);
      const tmpOutPath = path.join(winCacheDir, `MIMIC-tmp-${sourceHash}-${process.pid}.exe`);
      const bunBin = process.env.BUN_BIN || 'bun';
      await execFileAsync(
        bunBin,
        ['build', '--compile', '--target=bun-windows-x64', runnerPath, '--outfile', tmpOutPath],
        { timeout: 120000, maxBuffer: 8 * 1024 * 1024 }
      );
      await fs.rename(tmpOutPath, cachedExePath);
      const buffer = await fs.readFile(cachedExePath);
      winTemplateCached = { hash: sourceHash, buffer };
      return winTemplateCached;
    })().finally(() => {
      winTemplateBuildPromise = null;
    });

    const result = await winTemplateBuildPromise;
    return result.buffer;
  }

  function patchWindowsExeConfig(templateBuf: Buffer, configPayload: Record<string, unknown>): Buffer {
    const startMarker = Buffer.from('__DL_CFG_START__', 'utf-8');
    const endMarker = Buffer.from('__DL_CFG_END__', 'utf-8');
    const b64 = Buffer.from(JSON.stringify(configPayload), 'utf-8').toString('base64');

    const out = Buffer.from(templateBuf);
    let searchFrom = 0;
    let patchedCount = 0;

    while (searchFrom < out.length) {
      const startIdx = out.indexOf(startMarker, searchFrom);
      if (startIdx === -1) break;
      const payloadStart = startIdx + startMarker.length;
      const endIdx = out.indexOf(endMarker, payloadStart);
      if (endIdx === -1 || endIdx - payloadStart < 256 || endIdx - payloadStart > 8192) {
        searchFrom = payloadStart;
        continue;
      }
      const slotLen = endIdx - payloadStart;
      if (b64.length > slotLen) {
        throw new Error('Конфигурация превышает размер встроенного слота MIMIC.exe');
      }
      const padded = b64.padEnd(slotLen, '_');
      out.write(padded, payloadStart, slotLen, 'utf-8');
      patchedCount += 1;
      searchFrom = endIdx + endMarker.length;
    }

    if (patchedCount === 0) {
      throw new Error('В шаблоне MIMIC.exe не найден слот конфигурации');
    }
    return out;
  }

  app.post('/api/windows/activate', (req: Request, res: Response) => {
    const buildId = String(req.body?.buildId ?? '').trim();
    const licenseKey = String(req.body?.licenseKey ?? '').trim().toUpperCase();
    const hwid = String(req.body?.hwid ?? '').trim().toUpperCase();
    const hostname = String(req.body?.hostname ?? 'Windows-PC').trim().slice(0, 64) || 'Windows-PC';

    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(buildId)) {
      res.status(400).json({ error: 'Некорректный идентификатор сборки MIMIC.exe' });
      return;
    }
    if (!/^DL-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(hwid)) {
      res.status(400).json({ error: 'Некорректный HWID устройства' });
      return;
    }

    if (licenseKey && licenseKey !== 'MIMIC-FREE' && licenseKey !== 'DEMO-LOCAL') {
      const licCheck = verifyLicenseAndHwid({ licenseKey, hwid, hostname });
      if (!licCheck.ok) {
        pushLog('system', 'warn', `[MIMIC EXE] Отказано в активации (${hostname}, ${hwid}): ${licCheck.error}`);
        res.status(licCheck.code).json({ error: licCheck.error });
        return;
      }
      pushLog('system', 'success', `[MIMIC EXE] Лицензия ${licenseKey} подтверждена для ${hostname} (${hwid})`);
      res.json({
        ok: true,
        hwid,
        licenseKey: licCheck.user.key,
        planUntil: licCheck.user.plan.until,
        planIsTrial: licCheck.user.plan.isTrial,
      });
      return;
    }

    const existing = exeActivations.get(buildId);
    if (existing) {
      const sameHwid =
        existing.hwid.length === hwid.length &&
        crypto.timingSafeEqual(Buffer.from(existing.hwid, 'utf-8'), Buffer.from(hwid, 'utf-8'));
      if (!sameHwid) {
        pushLog('system', 'warn', `[Windows EXE] Заблокирован запуск копии сборки на втором ПК (${hostname}, ${hwid})`);
        res.status(403).json({
          error: `Этот файл MIMIC.exe уже активирован на другом ПК (${existing.hostname}, ${existing.hwid}).`,
        });
        return;
      }
      res.json({ ok: true, hwid: existing.hwid, activatedAt: existing.activatedAt });
      return;
    }

    if (exeActivations.size >= 2000) {
      const oldestKey = exeActivations.keys().next().value;
      if (oldestKey) exeActivations.delete(oldestKey);
    }
    const record = { hwid, hostname, activatedAt: Date.now() };
    exeActivations.set(buildId, record);
    pushLog('system', 'success', `[Windows EXE] Привязка 1 ПК выполнена: ${hostname} (${hwid})`);
    res.json({ ok: true, hwid: record.hwid, activatedAt: record.activatedAt });
  });

  app.get('/api/windows-exe/download', async (req: Request, res: Response) => {
    try {
      const user = userFromRequest(req);

      const target = String(req.query.target ?? 'mc.reallyworld.ru:25565').trim();
      const targetB = String(req.query.targetB ?? target).trim();
      parseMcTargetServer(target);
      parseMcTargetServer(targetB);

      const mcVersion = validateMcVersion(req.query.mcVersion ?? 'auto');
      const nickname = validateNickname(req.query.nick ?? '');
      const nicknameB = validateNickname(req.query.nickB ?? '');
      const overrideNickname = req.query.overrideNick === '1' || req.query.overrideNick === 'true';

      const portA = validateListenPort(req.query.portA ?? 25565);
      const portB = validateListenPort(req.query.portB ?? 25566);
      if (portA === portB || portA === 25569 || portB === 25569) {
        res.status(400).json({ error: 'Локальные порты A и B должны различаться и не совпадать с 25569' });
        return;
      }

      const controlLock = req.query.controlLock !== '0' && req.query.controlLock !== 'false';
      const sharedSession = req.query.sharedSession !== '0' && req.query.sharedSession !== 'false';
      const singlePcOnly = req.query.singlePcOnly !== '0' && req.query.singlePcOnly !== 'false';

      const lockedHwidRaw = String(req.query.lockedHwid ?? user?.boundHwid ?? '').trim().toUpperCase();
      if (lockedHwidRaw && !/^DL-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(lockedHwidRaw)) {
        res.status(400).json({ error: 'HWID должен быть в формате DL-XXXX-XXXX-XXXX' });
        return;
      }

      const proxyA = String(req.query.proxyA ?? '').trim();
      const proxyB = String(req.query.proxyB ?? '').trim();
      if (proxyA) parseUpstream(proxyA);
      if (proxyB) parseUpstream(proxyB);

      const room = sanitizeRoom(req.query.room ?? 'default');
      const syncRaw = String(req.query.syncUrl ?? '').trim();
      let syncUrl = getBaseUrl(req);
      if (syncRaw) {
        const parsedSync = new URL(syncRaw);
        if (parsedSync.protocol !== 'http:' && parsedSync.protocol !== 'https:') {
          res.status(400).json({ error: 'Недопустимый протокол адреса синхронизации' });
          return;
        }
        syncUrl = parsedSync.origin;
      }

      const buildId = crypto.randomUUID();
      const templateBuf = await getWindowsExeTemplate();
      const exeBuf = patchWindowsExeConfig(templateBuf, {
        buildId,
        licenseKey: user?.key || 'MIMIC-FREE',
        planIsTrial: Boolean(user?.plan?.isTrial),
        planUntil: user?.plan?.until ?? null,
        portA,
        portB,
        controlPort: 25569,
        targetServer: target,
        targetServerB: targetB,
        mcVersion,
        nickname,
        nicknameB,
        overrideNickname,
        controlLock,
        sharedSession,
        singlePcOnly,
        lockedHwid: lockedHwidRaw,
        proxyA,
        proxyB,
        syncUrl,
        room,
      });

      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader('Content-Disposition', 'attachment; filename="MIMIC.exe"');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-DualLink-Build-Id', buildId);
      res.send(exeBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: msg });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DualLink 1.21.11 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DualLink server:', err);
  process.exit(1);
});
