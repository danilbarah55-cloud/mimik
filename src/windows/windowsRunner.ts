#!/usr/bin/env bun
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { WINDOWS_EMBEDDED_GUI_HTML } from './windowsGuiHtml';

// 2048-byte Base64 config slot patched in-place into DualLink.exe by /api/windows-exe/download
const EMBEDDED_CONFIG_SLOT =
  '__DL_CFG_START___________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________________DL_CFG_END__';

interface EmbeddedConfig {
  buildId?: string;
  licenseKey?: string;
  planIsTrial?: boolean;
  planUntil?: number | null;
  portA?: number;
  portB?: number;
  controlPort?: number;
  targetServer?: string;
  targetServerB?: string;
  mcVersion?: string;
  nickname?: string;
  nicknameB?: string;
  overrideNickname?: boolean;
  controlLock?: boolean;
  sharedSession?: boolean;
  singlePcOnly?: boolean;
  lockedHwid?: string;
  proxyA?: string;
  proxyB?: string;
  syncUrl?: string;
  room?: string;
}

function readEmbeddedConfig(): EmbeddedConfig {
  try {
    const startIdx = EMBEDDED_CONFIG_SLOT.indexOf('__DL_CFG_START__');
    const endIdx = EMBEDDED_CONFIG_SLOT.indexOf('__DL_CFG_END__');
    if (startIdx === -1 || endIdx === -1) return {};
    const b64 = EMBEDDED_CONFIG_SLOT.slice(startIdx + '__DL_CFG_START__'.length, endIdx).replace(/_+$/, '').trim();
    if (!b64) return {};
    const raw = Buffer.from(b64, 'base64').toString('utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as EmbeddedConfig) : {};
  } catch {
    return {};
  }
}

const embedded = readEmbeddedConfig();
const args = process.argv.slice(2);
function getArg(name: string, fallback: string): string {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}
function hasFlag(name: string): boolean {
  return args.includes(name);
}

process.on('uncaughtException', (err) => {
  console.error('[!] Recovered error:', err?.message ?? err);
});
process.on('unhandledRejection', (err) => {
  console.error('[!] Recovered promise error:', err instanceof Error ? err.message : err);
});

const CONTROL_PORT = Number.parseInt(getArg('--control-port', String(embedded.controlPort || 25569)), 10);
const SYNC_URL = getArg('--sync', embedded.syncUrl || '');
const ROOM = getArg('--room', embedded.room || 'default');
const SINGLE_PC_ONLY = hasFlag('--no-single-pc') ? false : embedded.singlePcOnly !== false;
const LOCKED_HWID = getArg('--lock-hwid', embedded.lockedHwid || '').trim().toUpperCase();
const BUILD_ID = embedded.buildId || 'standalone-local';
const LICENSE_KEY = getArg('--key', embedded.licenseKey || '').trim().toUpperCase();
let runtimePlanIsTrial = Boolean(embedded.planIsTrial);
let runtimePlanUntil: number | null = typeof embedded.planUntil === 'number' ? embedded.planUntil : null;
const NO_BROWSER = hasFlag('--no-browser');
const PRINT_HWID_ONLY = hasFlag('--hwid');
const BIND_HOST = hasFlag('--localhost-only') ? '127.0.0.1' : '0.0.0.0';

function getAppDataDir(): string {
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir();
    return path.join(base, 'MIMIC');
  }
  return path.join(os.tmpdir(), 'mimic-win-state');
}

function getMachineHwid(): string {
  let rawMachineId = '';
  if (process.platform === 'win32') {
    try {
      const regOut = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf-8', timeout: 2500, windowsHide: true }
      );
      const match = regOut.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (match?.[1]) rawMachineId = match[1].trim();
    } catch {}
  } else {
    try {
      rawMachineId = fs.readFileSync('/etc/machine-id', 'utf-8').trim();
    } catch {}
  }

  const cpuModel = os.cpus()?.[0]?.model || 'cpu';
  const seed = [rawMachineId || os.hostname(), os.arch(), os.platform(), cpuModel].join('|');
  const hex = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  return `DL-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

const MACHINE_HWID = getMachineHwid();

if (PRINT_HWID_ONLY) {
  console.log(MACHINE_HWID);
  process.exit(0);
}

async function pauseBeforeExit(code: number): Promise<never> {
  if (process.stdin.isTTY && !hasFlag('--no-pause')) {
    console.log('\nНажмите Enter, чтобы закрыть окно...');
    await new Promise<void>((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.once('line', () => {
        rl.close();
        resolve();
      });
    });
  }
  process.exit(code);
}

function openBrowser(url: string): void {
  if (NO_BROWSER) return;
  try {
    if (process.platform === 'win32') {
      const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      const pf = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || '';
      const appCandidates = [
        path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'),
        path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe'),
        path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'),
        path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'),
        localApp ? path.join(localApp, 'Google\\Chrome\\Application\\chrome.exe') : '',
      ].filter(Boolean);

      for (const exePath of appCandidates) {
        if (fs.existsSync(exePath)) {
          const child = spawn(exePath, [`--app=${url}`, '--window-size=1040,780', '--disable-features=TranslateUI'], {
            windowsHide: false,
            detached: true,
            stdio: 'ignore',
          });
          child.unref();
          return;
        }
      }

      const child = spawn('cmd.exe', ['/c', 'start', '', url], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {}
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function enforceSinglePcAndSingleInstance(): Promise<void> {
  const stateDir = getAppDataDir();
  fs.mkdirSync(stateDir, { recursive: true });

  // 1. Pre-locked HWID verification (offline-proof 1-PC lock)
  if (LOCKED_HWID && LOCKED_HWID !== MACHINE_HWID) {
    console.error(`[!] Ошибка доступа: этот MIMIC.exe привязан к другому компьютеру (${LOCKED_HWID}).`);
    console.error(`[!] HWID этого ПК: ${MACHINE_HWID}`);
    await pauseBeforeExit(1);
  }

  // 2. Local machine.lock binding (detects copied/cloned disk state)
  const machineLockPath = path.join(stateDir, 'machine.lock');
  const lockSecret = 'MIMIC-Win32-SinglePC-Seal';
  const signHwid = (hwid: string) =>
    crypto.createHmac('sha256', lockSecret).update(`${hwid}:${os.platform()}`).digest('hex');

  if (fs.existsSync(machineLockPath)) {
    try {
      const saved = JSON.parse(fs.readFileSync(machineLockPath, 'utf-8')) as { hwid?: string; sig?: string };
      if (saved.hwid && saved.sig === signHwid(saved.hwid) && saved.hwid !== MACHINE_HWID) {
        console.error(`[!] Конфигурация MIMIC привязана к другому ПК (${saved.hwid}).`);
        console.error(`[!] Текущий HWID: ${MACHINE_HWID}`);
        await pauseBeforeExit(1);
      }
    } catch {}
  } else {
    try {
      fs.writeFileSync(
        machineLockPath,
        JSON.stringify({ hwid: MACHINE_HWID, sig: signHwid(MACHINE_HWID), createdAt: Date.now() }),
        'utf-8'
      );
    } catch {}
  }

  // 3. Online 1-PC license + HWID activation (checks server expiry + blocks running on a 2nd PC)
  let onlineVerified = false;
  if (SYNC_URL && BUILD_ID !== 'standalone-local') {
    try {
      const base = SYNC_URL.replace(/\/$/, '');
      const resp = await fetch(`${base}/api/windows/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        body: JSON.stringify({
          buildId: BUILD_ID,
          licenseKey: LICENSE_KEY,
          hwid: MACHINE_HWID,
          hostname: os.hostname(),
        }),
      });
      if (resp.status === 403) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        console.error(`[!] ${body.error || 'Доступ к MIMIC.exe отклонён (истёк срок или другой ПК).'}`);
        console.error(`[!] HWID этого ПК: ${MACHINE_HWID}`);
        await pauseBeforeExit(1);
      }
      if (resp.ok) {
        onlineVerified = true;
        const body = (await resp.json().catch(() => ({}))) as { planUntil?: number | null; planIsTrial?: boolean };
        if (typeof body.planUntil === 'number') runtimePlanUntil = body.planUntil;
        if (typeof body.planIsTrial === 'boolean') runtimePlanIsTrial = body.planIsTrial;
      }
    } catch {
      // Offline / private preview URL fallback below
    }
  }

  if (!onlineVerified && runtimePlanUntil && Date.now() > runtimePlanUntil) {
    console.error(`[!] Срок лицензии MIMIC (${runtimePlanIsTrial ? 'пробный период' : 'подписка'}) истёк.`);
    console.error('[!] Продлите доступ в личном кабинете на сайте и скачайте обновлённый файл.');
    await pauseBeforeExit(1);
  }

  // 4. Single-instance lock: check if MIMIC control server is already active on this PC
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 900);
    const existing = await fetch(`http://127.0.0.1:${CONTROL_PORT}/api/state`, { signal: controller.signal });
    clearTimeout(t);
    if (existing.ok) {
      console.log(`[i] MIMIC уже запущен на этом ПК (http://127.0.0.1:${CONTROL_PORT}). Открываю окно...`);
      openBrowser(`http://127.0.0.1:${CONTROL_PORT}/`);
      process.exit(0);
    }
  } catch {}

  const pidPath = path.join(stateDir, `duallink-${CONTROL_PORT}.pid`);
  if (fs.existsSync(pidPath)) {
    const oldPid = Number.parseInt(fs.readFileSync(pidPath, 'utf-8').trim(), 10);
    if (oldPid && oldPid !== process.pid && isProcessAlive(oldPid)) {
      console.error(`[!] Сервер DualLink уже запущен на этом ПК (PID ${oldPid}).`);
      openBrowser(`http://127.0.0.1:${CONTROL_PORT}/`);
      process.exit(0);
    }
  }

  fs.writeFileSync(pidPath, String(process.pid), 'utf-8');
  const cleanupPid = () => {
    try {
      if (fs.existsSync(pidPath) && fs.readFileSync(pidPath, 'utf-8').trim() === String(process.pid)) {
        fs.unlinkSync(pidPath);
      }
    } catch {}
  };
  process.on('exit', cleanupPid);
  process.on('SIGINT', () => {
    cleanupPid();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanupPid();
    process.exit(0);
  });
}

await enforceSinglePcAndSingleInstance();

let lastDetectedPlayer: string | null = null;

const MC_PROTOCOL_MAP: Record<string, number | null> = {
  auto: null,
  '1.21.11': 774,
  '1.21.8': 772,
  '1.21.5': 770,
  '1.21.4': 769,
  '1.21.1': 767,
  '1.20.4': 765,
  '1.20.1': 763,
  '1.19.4': 762,
  '1.18.2': 758,
  '1.16.5': 754,
  '1.12.2': 340,
  '1.8.9': 47,
};

interface ProtoSpec {
  hasConfig: boolean;
  cfgFinish?: number;
  cfgKeepAlive?: number;
  cfgPing?: number;
  newPos: boolean;
  unloadReversed: boolean;
  s2c: Record<string, number>;
  c2s: Record<string, number>;
}

const PROTO_SPECS: Record<number, ProtoSpec> = {
  47: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { keep_alive: 0, login: 1, chat: 2, update_health: 6, respawn: 7, position: 8, held_item_slot: 9, named_entity_spawn: 12, spawn_entity: 14, entity_destroy: 19, map_chunk: 33, set_slot: 47, window_items: 48, player_info: 56 },
    c2s: { keep_alive: 0, chat: 1, flying: 3, position: 4, look: 5, position_look: 6, held_item_slot: 9 },
  },
  340: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { spawn_entity: 0, named_entity_spawn: 5, chat: 15, window_items: 20, set_slot: 22, unload_chunk: 29, keep_alive: 31, map_chunk: 32, login: 35, player_info: 46, position: 47, entity_destroy: 50, respawn: 53, held_item_slot: 58, update_health: 65 },
    c2s: { teleport_confirm: 0, chat: 2, keep_alive: 11, flying: 12, position: 13, position_look: 14, look: 15, held_item_slot: 26 },
  },
  754: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { spawn_entity: 0, named_entity_spawn: 4, window_items: 19, set_slot: 21, unload_chunk: 28, keep_alive: 31, map_chunk: 32, login: 36, player_info: 50, position: 52, entity_destroy: 54, respawn: 57, held_item_slot: 63, update_health: 73 },
    c2s: { teleport_confirm: 0, keep_alive: 16, position: 18, position_look: 19, look: 20, flying: 21, held_item_slot: 37 },
  },
  758: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { spawn_entity: 0, named_entity_spawn: 4, chat: 15, window_items: 20, set_slot: 22, unload_chunk: 29, keep_alive: 33, map_chunk: 34, login: 38, ping: 48, player_info: 54, position: 56, entity_destroy: 58, respawn: 61, held_item_slot: 72, update_health: 82 },
    c2s: { teleport_confirm: 0, chat: 3, keep_alive: 15, position: 17, position_look: 18, look: 19, flying: 20, pong: 29, held_item_slot: 37 },
  },
  762: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { spawn_entity: 1, named_entity_spawn: 3, window_items: 18, set_slot: 20, unload_chunk: 30, keep_alive: 35, map_chunk: 36, login: 40, ping: 50, player_info: 58, position: 60, entity_destroy: 62, respawn: 65, held_item_slot: 77, update_health: 87, system_chat: 100 },
    c2s: { teleport_confirm: 0, chat_command: 4, chat_message: 5, keep_alive: 18, position: 20, position_look: 21, look: 22, flying: 23, pong: 32, held_item_slot: 40 },
  },
  763: {
    hasConfig: false, newPos: false, unloadReversed: false,
    s2c: { spawn_entity: 1, named_entity_spawn: 3, window_items: 18, set_slot: 20, unload_chunk: 30, keep_alive: 35, map_chunk: 36, login: 40, ping: 50, player_info: 58, position: 60, entity_destroy: 62, respawn: 65, held_item_slot: 77, update_health: 87, system_chat: 100 },
    c2s: { teleport_confirm: 0, chat_command: 4, chat_message: 5, keep_alive: 18, position: 20, position_look: 21, look: 22, flying: 23, pong: 32, held_item_slot: 40 },
  },
  764: {
    hasConfig: true, cfgFinish: 2, cfgKeepAlive: 3, cfgPing: 4, newPos: false, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 31, keep_alive: 36, map_chunk: 37, login: 41, ping: 51, player_info: 60, position: 62, entity_destroy: 64, respawn: 67, held_item_slot: 79, update_health: 89, start_configuration: 101, system_chat: 103 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 7, configuration_acknowledged: 11, keep_alive: 20, position: 22, position_look: 23, look: 24, flying: 25, pong: 35, held_item_slot: 43 },
  },
  765: {
    hasConfig: true, cfgFinish: 2, cfgKeepAlive: 3, cfgPing: 4, newPos: false, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 31, keep_alive: 36, map_chunk: 37, login: 41, ping: 51, player_info: 60, position: 62, entity_destroy: 64, respawn: 69, held_item_slot: 81, update_health: 91, start_configuration: 103, system_chat: 105 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 7, configuration_acknowledged: 11, keep_alive: 21, position: 23, position_look: 24, look: 25, flying: 26, pong: 36, held_item_slot: 44 },
  },
  766: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: false, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 33, keep_alive: 38, map_chunk: 39, login: 43, ping: 53, player_info: 62, position: 64, entity_destroy: 66, respawn: 71, held_item_slot: 83, update_health: 93, start_configuration: 105, system_chat: 108 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 8, configuration_acknowledged: 12, keep_alive: 24, position: 26, position_look: 27, look: 28, flying: 29, pong: 39, held_item_slot: 47 },
  },
  767: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: false, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 33, keep_alive: 38, map_chunk: 39, login: 43, ping: 53, player_info: 62, position: 64, entity_destroy: 66, respawn: 71, held_item_slot: 83, update_health: 93, start_configuration: 105, system_chat: 108 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 8, configuration_acknowledged: 12, keep_alive: 24, position: 26, position_look: 27, look: 28, flying: 29, pong: 39, held_item_slot: 47 },
  },
  768: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 34, keep_alive: 39, map_chunk: 40, login: 44, ping: 55, player_info: 64, position: 66, entity_destroy: 71, respawn: 76, update_health: 98, held_item_slot: 99, start_configuration: 112, system_chat: 115 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 9, configuration_acknowledged: 14, keep_alive: 26, position: 28, position_look: 29, look: 30, flying: 31, pong: 41, held_item_slot: 49 },
  },
  769: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 12, chunk_batch_start: 13, window_items: 19, set_slot: 21, unload_chunk: 34, keep_alive: 39, map_chunk: 40, login: 44, ping: 55, player_info: 64, position: 66, entity_destroy: 71, respawn: 76, update_health: 98, held_item_slot: 99, start_configuration: 112, system_chat: 115 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 9, configuration_acknowledged: 14, keep_alive: 26, position: 28, position_look: 29, look: 30, flying: 31, pong: 43, held_item_slot: 51 },
  },
  770: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 11, chunk_batch_start: 12, window_items: 18, set_slot: 20, unload_chunk: 33, keep_alive: 38, map_chunk: 39, login: 43, ping: 54, player_info: 63, position: 65, entity_destroy: 70, respawn: 75, update_health: 97, held_item_slot: 98, start_configuration: 111, system_chat: 114 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 9, configuration_acknowledged: 14, keep_alive: 26, position: 28, position_look: 29, look: 30, flying: 31, pong: 43, held_item_slot: 51 },
  },
  771: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 11, chunk_batch_start: 12, window_items: 18, set_slot: 20, unload_chunk: 33, keep_alive: 38, map_chunk: 39, login: 43, ping: 54, player_info: 63, position: 65, entity_destroy: 70, respawn: 75, update_health: 97, held_item_slot: 98, start_configuration: 111, system_chat: 114 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 10, configuration_acknowledged: 15, keep_alive: 27, position: 29, position_look: 30, look: 31, flying: 32, pong: 44, held_item_slot: 52 },
  },
  772: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 11, chunk_batch_start: 12, window_items: 18, set_slot: 20, unload_chunk: 33, keep_alive: 38, map_chunk: 39, login: 43, ping: 54, player_info: 63, position: 65, entity_destroy: 70, respawn: 75, update_health: 97, held_item_slot: 98, start_configuration: 111, system_chat: 114 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 10, configuration_acknowledged: 15, keep_alive: 27, position: 29, position_look: 30, look: 31, flying: 32, pong: 44, held_item_slot: 52 },
  },
  773: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 11, chunk_batch_start: 12, window_items: 18, set_slot: 20, unload_chunk: 37, keep_alive: 43, map_chunk: 44, login: 48, ping: 59, player_info: 68, position: 70, entity_destroy: 75, respawn: 80, update_health: 102, held_item_slot: 103, start_configuration: 116, system_chat: 119 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 10, configuration_acknowledged: 15, keep_alive: 27, position: 29, position_look: 30, look: 31, flying: 32, pong: 44, held_item_slot: 52 },
  },
  774: {
    hasConfig: true, cfgFinish: 3, cfgKeepAlive: 4, cfgPing: 5, newPos: true, unloadReversed: true,
    s2c: { spawn_entity: 1, chunk_batch_finished: 11, chunk_batch_start: 12, window_items: 18, set_slot: 20, unload_chunk: 37, keep_alive: 43, map_chunk: 44, login: 48, ping: 59, player_info: 68, position: 70, entity_destroy: 75, respawn: 80, update_health: 102, held_item_slot: 103, start_configuration: 116, system_chat: 119 },
    c2s: { teleport_confirm: 0, chunk_batch_received: 10, configuration_acknowledged: 15, keep_alive: 27, position: 29, position_look: 30, look: 31, flying: 32, pong: 44, held_item_slot: 52 },
  },
};

function getProtoSpec(proto: number | null): ProtoSpec {
  const n = Number(proto) || 765;
  if (PROTO_SPECS[n]) return PROTO_SPECS[n];
  const keys = Object.keys(PROTO_SPECS).map(Number).sort((a, b) => a - b);
  let chosen = keys[0];
  for (const k of keys) {
    if (k <= n) chosen = k;
  }
  return PROTO_SPECS[chosen];
}

const proxyA = getArg('--proxy-a', embedded.proxyA || '');
const proxyB = getArg('--proxy-b', embedded.proxyB || '');
const overrideNickFlag = hasFlag('--override-nick') || Boolean(embedded.overrideNickname);

const config = {
  activeClient: 'CLIENT A' as 'CLIENT A' | 'CLIENT B',
  controlLock: hasFlag('--no-lock') ? false : embedded.controlLock !== false,
  sharedSession: hasFlag('--no-shared') ? false : embedded.sharedSession !== false,
  nodeA: {
    listenPort: Number.parseInt(getArg('--port-a', String(embedded.portA || 25565)), 10),
    targetServer: getArg('--target', embedded.targetServer || 'mc.reallyworld.ru:25565'),
    mcVersion: getArg('--mc-version', embedded.mcVersion || 'auto'),
    nickname: getArg('--nick', embedded.nickname || ''),
    overrideNickname: overrideNickFlag,
    useProxy: Boolean(proxyA),
    upstream: proxyA || '127.0.0.1:9050',
  },
  nodeB: {
    listenPort: Number.parseInt(getArg('--port-b', String(embedded.portB || 25566)), 10),
    targetServer: getArg('--target-b', embedded.targetServerB || getArg('--target', embedded.targetServer || 'mc.reallyworld.ru:25565')),
    mcVersion: getArg('--mc-version', embedded.mcVersion || 'auto'),
    nickname: getArg('--nick-b', embedded.nicknameB || getArg('--nick', embedded.nickname || '')),
    overrideNickname: overrideNickFlag,
    useProxy: Boolean(proxyB),
    upstream: proxyB || '127.0.0.1:9050',
  },
};

interface StatBlock {
  activeConnections: number;
  totalConnections: number;
  bytesIn: number;
  bytesOut: number;
  lastError: string | null;
  startedAt: number;
}

const runtimeStats: Record<'A' | 'B', StatBlock> = {
  A: { activeConnections: 0, totalConnections: 0, bytesIn: 0, bytesOut: 0, lastError: null, startedAt: Date.now() },
  B: { activeConnections: 0, totalConnections: 0, bytesIn: 0, bytesOut: 0, lastError: null, startedAt: Date.now() },
};

const localLogs: Array<{ id: number; timestamp: string; source: string; level: string; message: string }> = [];
let nextLocalLogId = 1;
const sseClients = new Set<http.ServerResponse>();
let stateVersion = 1;
function detectNetworkIps(): { primary: string; all: Array<{ name: string; ip: string }> } {
  if (BIND_HOST === '127.0.0.1') {
    return { primary: '127.0.0.1', all: [] };
  }
  const nets = os.networkInterfaces();
  const candidates: Array<{ name: string; ip: string; score: number }> = [];
  for (const name of Object.keys(nets)) {
    const low = name.toLowerCase();
    for (const info of nets[name] ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      if (ip.startsWith('169.254.')) continue; // APIPA link-local
      let score = 50;
      if (low.includes('radmin') || ip.startsWith('26.')) score = 100;
      else if (low.includes('zerotier') || low.includes('tailscale') || ip.startsWith('100.')) score = 95;
      else if (ip.startsWith('192.168.')) score = 90;
      else if (ip.startsWith('10.')) score = 85;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score = 70;

      if (
        low.includes('vethernet') ||
        low.includes('wsl') ||
        low.includes('hyper-v') ||
        low.includes('docker') ||
        low.includes('vmware') ||
        low.includes('virtualbox')
      ) {
        score -= 60;
      }
      candidates.push({ name, ip, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const unique: Array<{ name: string; ip: string }> = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.ip)) continue;
    seen.add(c.ip);
    unique.push({ name: c.name, ip: c.ip });
  }
  return { primary: unique[0]?.ip || '127.0.0.1', all: unique };
}

const detectedNets = detectNetworkIps();
const lanIp = detectedNets.primary;

function getLocalSnapshot() {
  return {
    room: ROOM,
    version: stateVersion,
    connectedPeers: Math.max(1, sseClients.size),
    activeClient: config.activeClient,
    controlLock: config.controlLock,
    sharedSession: config.sharedSession,
    singlePcOnly: SINGLE_PC_ONLY,
    hwid: MACHINE_HWID,
    licenseKey: LICENSE_KEY || 'DEMO-LOCAL',
    planIsTrial: runtimePlanIsTrial,
    planUntil: runtimePlanUntil,
    nodesRunning: true,
    localAgent: {
      connected: true,
      hostname: os.hostname(),
      lanIp,
      lanIps: detectedNets.all,
      lastSeen: Date.now(),
      lastPlayer: lastDetectedPlayer,
    },
    nodeA: {
      id: 'A',
      label: 'Профиль A',
      mode: 'mc-bridge',
      ...config.nodeA,
      modeLabel: `MC -> ${config.nodeA.targetServer}`,
      status: 'running',
      ...runtimeStats.A,
    },
    nodeB: {
      id: 'B',
      label: 'Профиль B',
      mode: 'mc-bridge',
      ...config.nodeB,
      modeLabel: `MC -> ${config.nodeB.targetServer}`,
      status: 'running',
      ...runtimeStats.B,
    },
    logs: localLogs.slice(-80),
    diagnostics: [],
  };
}

let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
function broadcastLocal() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const payload = `data: ${JSON.stringify(getLocalSnapshot())}\n\n`;
    for (const res of sseClients) {
      if (res.writableEnded || res.destroyed) {
        sseClients.delete(res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }, 30);
}

function logEvent(source: string, level: string, message: string) {
  console.log(message);
  const d = new Date();
  const ts = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  localLogs.push({ id: nextLocalLogId++, timestamp: ts, source, level, message });
  if (localLogs.length > 150) localLogs.shift();
  broadcastLocal();
}

function parseHostPort(raw: string, defaultPort = 25565) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) throw new Error('Empty address');
  const idx = cleaned.lastIndexOf(':');
  if (idx !== -1 && !cleaned.startsWith('[')) {
    const host = cleaned.slice(0, idx).trim();
    const port = Number.parseInt(cleaned.slice(idx + 1).trim(), 10);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid host:port: ${cleaned}`);
    }
    return { host, port };
  }
  return { host: cleaned, port: defaultPort };
}

function writeVarInt(value: number): Buffer {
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

function readVarInt(buf: Buffer, offset: number): { value: number; nextOffset: number } | null {
  let numRead = 0;
  let result = 0;
  while (offset + numRead < buf.length) {
    const read = buf[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead += 1;
    if (numRead > 5) throw new Error('VarInt too big');
    if ((read & 0x80) === 0) return { value: result, nextOffset: offset + numRead };
  }
  return null;
}

function encodeMcFrame(id: number, payload: Buffer, threshold: number): Buffer {
  const raw = Buffer.concat([writeVarInt(id), payload]);
  if (threshold < 0) {
    return Buffer.concat([writeVarInt(raw.length), raw]);
  }
  if (raw.length < threshold) {
    const body = Buffer.concat([writeVarInt(0), raw]);
    return Buffer.concat([writeVarInt(body.length), body]);
  }
  const compressed = zlib.deflateSync(raw);
  const body = Buffer.concat([writeVarInt(raw.length), compressed]);
  return Buffer.concat([writeVarInt(body.length), body]);
}

function decodeMcFrame(body: Buffer, threshold: number): { id: number; payload: Buffer } | null {
  let raw = body;
  if (threshold >= 0) {
    const dataLenInfo = readVarInt(body, 0);
    if (!dataLenInfo) return null;
    const part = body.subarray(dataLenInfo.nextOffset);
    raw = dataLenInfo.value === 0 ? part : zlib.inflateSync(part);
  }
  const idInfo = readVarInt(raw, 0);
  if (!idInfo) return null;
  return { id: idInfo.value, payload: raw.subarray(idInfo.nextOffset) };
}

function buildLoginDisconnectPacket(text: string, threshold: number): Buffer {
  const json = JSON.stringify({ text });
  const strBuf = Buffer.from(json, 'utf-8');
  const payload = Buffer.concat([writeVarInt(strBuf.length), strBuf]);
  return encodeMcFrame(0x00, payload, threshold);
}

function buildPositionFrame(
  proto: number | null,
  posPacketId: number,
  pos: { x: number; y: number; z: number; yaw: number; pitch: number },
  teleportId: number,
  threshold: number
): Buffer {
  const spec = getProtoSpec(proto);
  if (spec.newPos) {
    const b = Buffer.alloc(60);
    b.writeDoubleBE(pos.x, 0);
    b.writeDoubleBE(pos.y, 8);
    b.writeDoubleBE(pos.z, 16);
    b.writeDoubleBE(0, 24);
    b.writeDoubleBE(0, 32);
    b.writeDoubleBE(0, 40);
    b.writeFloatBE(pos.yaw, 48);
    b.writeFloatBE(pos.pitch, 52);
    b.writeUInt32BE(0, 56);
    return encodeMcFrame(posPacketId, Buffer.concat([writeVarInt(teleportId), b]), threshold);
  }
  if (Number(proto) <= 47) {
    const b = Buffer.alloc(33);
    b.writeDoubleBE(pos.x, 0);
    b.writeDoubleBE(pos.y, 8);
    b.writeDoubleBE(pos.z, 16);
    b.writeFloatBE(pos.yaw, 24);
    b.writeFloatBE(pos.pitch, 28);
    b.writeInt8(0, 32);
    return encodeMcFrame(posPacketId, b, threshold);
  }
  const b = Buffer.alloc(33);
  b.writeDoubleBE(pos.x, 0);
  b.writeDoubleBE(pos.y, 8);
  b.writeDoubleBE(pos.z, 16);
  b.writeFloatBE(pos.yaw, 24);
  b.writeFloatBE(pos.pitch, 28);
  b.writeInt8(0, 32);
  return encodeMcFrame(posPacketId, Buffer.concat([b, writeVarInt(teleportId)]), threshold);
}

function offlineUuid(nick: string): Buffer {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${nick}`, 'utf-8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash;
}

function rewriteMcHandshakeAndLogin(
  firstChunk: Buffer,
  targetHost: string,
  targetPort: number,
  overrideNick: string,
  overrideProtocol: number | null
) {
  try {
    const pktLen = readVarInt(firstChunk, 0);
    if (!pktLen || firstChunk.length < pktLen.nextOffset + pktLen.value) {
      return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
    }
    const pktEnd = pktLen.nextOffset + pktLen.value;
    const pktId = readVarInt(firstChunk, pktLen.nextOffset);
    if (!pktId || pktId.value !== 0) {
      return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
    }
    const proto = readVarInt(firstChunk, pktId.nextOffset);
    if (!proto) return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
    const hostLen = readVarInt(firstChunk, proto.nextOffset);
    if (!hostLen) return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
    const afterPort = hostLen.nextOffset + hostLen.value + 2;
    if (afterPort > pktEnd) return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
    const nextState = readVarInt(firstChunk, afterPort);
    if (!nextState) return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };

    const origHost = firstChunk.subarray(hostLen.nextOffset, hostLen.nextOffset + hostLen.value).toString('utf-8');
    const nulIdx = origHost.indexOf('\0');
    const hostSuffix = nulIdx !== -1 ? origHost.slice(nulIdx) : '';

    const effectiveProto = proto.value > 0 ? proto.value : overrideProtocol ?? proto.value;
    const hostBuf = Buffer.from(targetHost + hostSuffix, 'utf-8');
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    const handshakeBody = Buffer.concat([
      writeVarInt(0),
      writeVarInt(effectiveProto),
      writeVarInt(hostBuf.length),
      hostBuf,
      portBuf,
      writeVarInt(nextState.value),
    ]);
    const handshakePacket = Buffer.concat([writeVarInt(handshakeBody.length), handshakeBody]);

    let tail = firstChunk.subarray(pktEnd);
    let playerName: string | null = null;

    if (nextState.value === 2 && tail.length > 0) {
      try {
        const loginLen = readVarInt(tail, 0);
        if (loginLen && tail.length >= loginLen.nextOffset + loginLen.value) {
          const loginEnd = loginLen.nextOffset + loginLen.value;
          const loginId = readVarInt(tail, loginLen.nextOffset);
          if (loginId && loginId.value === 0) {
            const nameLen = readVarInt(tail, loginId.nextOffset);
            if (nameLen && nameLen.nextOffset + nameLen.value <= loginEnd) {
              playerName = tail.subarray(nameLen.nextOffset, nameLen.nextOffset + nameLen.value).toString('utf-8');
              const cleanNick = String(overrideNick || '').trim();
              if (cleanNick && /^[a-zA-Z0-9_]{1,16}$/.test(cleanNick)) {
                const nickBuf = Buffer.from(cleanNick, 'utf-8');
                const afterNameOffset = nameLen.nextOffset + nameLen.value;
                const remainingLogin = loginEnd - afterNameOffset;
                const extraAfterNick =
                  remainingLogin === 16 ? offlineUuid(cleanNick) : tail.subarray(afterNameOffset, loginEnd);
                const newLoginBody = Buffer.concat([
                  writeVarInt(0),
                  writeVarInt(nickBuf.length),
                  nickBuf,
                  extraAfterNick,
                ]);
                const newLoginPkt = Buffer.concat([writeVarInt(newLoginBody.length), newLoginBody]);
                tail = Buffer.concat([newLoginPkt, tail.subarray(loginEnd)]);
                playerName = cleanNick;
              }
            }
          }
        }
      } catch {}
    }

    return {
      buf: Buffer.concat([handshakePacket, tail]),
      playerName,
      nextState: nextState.value,
      proto: effectiveProto,
      tail,
    };
  } catch {
    return { buf: firstChunk, playerName: null, nextState: null, proto: null, tail: Buffer.alloc(0) };
  }
}

class SocketReader {
  private sock: net.Socket;
  private buf = Buffer.alloc(0);
  private ended = false;
  private err: Error | null = null;
  private waiters: Array<() => void> = [];
  private onData: (c: Buffer) => void;
  private onEnd: () => void;
  private onErr: (e: Error) => void;

  constructor(sock: net.Socket) {
    this.sock = sock;
    this.onData = (c: Buffer) => {
      this.buf = Buffer.concat([this.buf, c]);
      this.wake();
    };
    this.onEnd = () => {
      this.ended = true;
      this.wake();
    };
    this.onErr = (e: Error) => {
      this.err = e;
      this.wake();
    };
    sock.on('data', this.onData);
    sock.on('end', this.onEnd);
    sock.on('close', this.onEnd);
    sock.on('error', this.onErr);
  }
  wake() {
    const w = this.waiters;
    this.waiters = [];
    for (const fn of w) fn();
  }
  async readExact(n: number, timeoutMs = 8000): Promise<Buffer> {
    const deadline = Date.now() + timeoutMs;
    while (this.buf.length < n) {
      if (this.err) throw this.err;
      if (this.ended) throw new Error('EOF');
      const rem = deadline - Date.now();
      if (rem <= 0) throw new Error('Timeout');
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => {
          this.waiters = this.waiters.filter((x) => x !== onWake);
          reject(new Error('Read timeout'));
        }, rem);
        const onWake = () => {
          clearTimeout(t);
          resolve();
        };
        this.waiters.push(onWake);
      });
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }
  takeRemaining(): Buffer {
    const out = this.buf;
    this.buf = Buffer.alloc(0);
    return out;
  }
  detach() {
    this.sock.off('data', this.onData);
    this.sock.off('end', this.onEnd);
    this.sock.off('close', this.onEnd);
    this.sock.off('error', this.onErr);
    this.waiters = [];
  }
}

async function socks5Connect(upHost: string, upPort: number, targetHost: string, targetPort: number) {
  const up = await new Promise<net.Socket>((resolve, reject) => {
    const s = net.createConnection({ host: upHost, port: upPort });
    let settled = false;
    const t = setTimeout(() => {
      if (!settled) {
        settled = true;
        s.destroy();
        reject(new Error(`Upstream timeout ${upHost}:${upPort}`));
      }
    }, 8000);
    s.once('connect', () => {
      if (!settled) {
        settled = true;
        clearTimeout(t);
        resolve(s);
      }
    });
    s.on('error', (e) => {
      if (!settled) {
        settled = true;
        clearTimeout(t);
        reject(e);
      }
    });
  });

  const reader = new SocketReader(up);
  try {
    up.write(Buffer.from([0x05, 0x01, 0x00]));
    const resp = await reader.readExact(2);
    if (resp[0] !== 5 || resp[1] !== 0) throw new Error('SOCKS5 handshake failed');
    const hostBuf = Buffer.from(targetHost, 'utf-8');
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    up.write(Buffer.concat([Buffer.from([5, 1, 0, 3, hostBuf.length]), hostBuf, portBuf]));
    const hdr = await reader.readExact(4);
    if (hdr[0] !== 5 || hdr[1] !== 0) throw new Error(`SOCKS5 connect status ${hdr[1]}`);
    const atyp = hdr[3];
    if (atyp === 1) await reader.readExact(6);
    else if (atyp === 3) await reader.readExact((await reader.readExact(1))[0] + 2);
    else if (atyp === 4) await reader.readExact(18);
    else throw new Error('Unsupported ATYP');
    const leftover = reader.takeRemaining();
    reader.detach();
    return { socket: up, leftover };
  } catch (e) {
    reader.detach();
    up.destroy();
    throw e;
  }
}

async function openUpstreamSocket(
  target: { host: string; port: number },
  upstream: { host: string; port: number } | null
) {
  let connectHost = target.host;
  let connectPort = target.port;
  if (!upstream && net.isIP(connectHost) === 0) {
    try {
      const srvRec = await dns.resolveSrv(`_minecraft._tcp.${connectHost}`);
      if (srvRec.length > 0 && srvRec[0].name) {
        connectHost = srvRec[0].name;
        connectPort = srvRec[0].port || 25565;
      }
    } catch {}
  }

  if (!upstream) {
    const sock = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.createConnection({ host: connectHost, port: connectPort });
      s.setNoDelay(true);
      let settled = false;
      const t = setTimeout(() => {
        if (!settled) {
          settled = true;
          s.destroy();
          reject(new Error(`Connect timeout ${target.host}:${connectPort}`));
        }
      }, 8000);
      s.once('connect', () => {
        if (!settled) {
          settled = true;
          clearTimeout(t);
          resolve(s);
        }
      });
      s.on('error', (e) => {
        if (!settled) {
          settled = true;
          clearTimeout(t);
          reject(e);
        }
      });
    });
    return { socket: sock, leftover: Buffer.alloc(0) };
  }
  const res = await socks5Connect(upstream.host, upstream.port, target.host, target.port);
  res.socket.setNoDelay(true);
  return res;
}

function createPacketFilterSession(proto: number | null) {
  let state: 'login' | 'config' | 'play' = 'login';
  let compressionThreshold = -1;
  let encrypted = false;
  let s2cBuf = Buffer.alloc(0);
  let c2sBuf = Buffer.alloc(0);
  const spec = getProtoSpec(proto);
  const keepAliveTokens: string[] = [];
  const pingTokens: string[] = [];

  const pushToken = (arr: string[], hex: string) => {
    arr.push(hex);
    if (arr.length > 24) arr.shift();
  };

  const inspectServerChunk = (chunk: Buffer) => {
    if (encrypted) return;
    s2cBuf = Buffer.concat([s2cBuf, chunk]);
    while (s2cBuf.length > 0) {
      let pktLen;
      try {
        pktLen = readVarInt(s2cBuf, 0);
      } catch {
        encrypted = true;
        s2cBuf = Buffer.alloc(0);
        return;
      }
      if (!pktLen || s2cBuf.length < pktLen.nextOffset + pktLen.value) break;
      const frameEnd = pktLen.nextOffset + pktLen.value;
      const body = s2cBuf.subarray(pktLen.nextOffset, frameEnd);
      s2cBuf = s2cBuf.subarray(frameEnd);

      try {
        const pkt = decodeMcFrame(body, compressionThreshold);
        if (!pkt) continue;
        if (state === 'login') {
          if (pkt.id === 0x01) {
            encrypted = true;
            s2cBuf = Buffer.alloc(0);
            return;
          } else if (pkt.id === 0x03) {
            const thresh = readVarInt(pkt.payload, 0);
            if (thresh) compressionThreshold = thresh.value;
          } else if (pkt.id === 0x02 && !spec.hasConfig) {
            state = 'play';
          }
        } else if (state === 'play') {
          if (pkt.payload.length === 8) pushToken(keepAliveTokens, pkt.payload.toString('hex'));
          else if (pkt.payload.length === 4) pushToken(pingTokens, pkt.payload.toString('hex'));
        }
      } catch {}
    }
  };

  const filterClientChunk = (chunk: Buffer, isControllerFn: () => boolean): Buffer | null => {
    if (encrypted) return chunk;
    c2sBuf = Buffer.concat([c2sBuf, chunk]);
    const out: Buffer[] = [];

    while (c2sBuf.length > 0) {
      let pktLen;
      try {
        pktLen = readVarInt(c2sBuf, 0);
      } catch {
        const rest = c2sBuf;
        c2sBuf = Buffer.alloc(0);
        out.push(rest);
        break;
      }
      if (!pktLen || c2sBuf.length < pktLen.nextOffset + pktLen.value) break;
      const frameEnd = pktLen.nextOffset + pktLen.value;
      const rawPacket = c2sBuf.subarray(0, frameEnd);
      const body = c2sBuf.subarray(pktLen.nextOffset, frameEnd);
      c2sBuf = c2sBuf.subarray(frameEnd);

      let allow = true;
      try {
        const pkt = decodeMcFrame(body, compressionThreshold);
        if (pkt) {
          if (state === 'login') {
            if (pkt.id === 0x03 && spec.hasConfig) state = 'config';
          } else if (state === 'config') {
            if (pkt.id === spec.cfgFinish && pkt.payload.length === 0) state = 'play';
          } else if (state === 'play') {
            if (pkt.id === spec.c2s.configuration_acknowledged) {
              state = 'config';
            } else if (config.controlLock && !isControllerFn()) {
              const pHex = pkt.payload.toString('hex');
              const isKeepAlive = pkt.payload.length === 8 && keepAliveTokens.includes(pHex);
              const isPong = pkt.payload.length === 4 && pingTokens.includes(pHex);
              const isTeleportConfirm = pkt.id === spec.c2s.teleport_confirm && pkt.payload.length <= 5;
              const isTickEnd = pkt.payload.length === 0 && pkt.id >= 0x05;
              allow = isKeepAlive || isPong || isTeleportConfirm || isTickEnd;
            }
          }
        }
      } catch {}

      if (allow) out.push(rawPacket);
    }

    return out.length > 0 ? Buffer.concat(out) : null;
  };

  return { inspectServerChunk, filterClientChunk };
}

interface ClientEntry {
  socket: net.Socket;
  clientId: 'CLIENT A' | 'CLIENT B';
  label: string;
  stat: StatBlock;
  phase: 'login' | 'config' | 'play';
  awaitingConfigAck: boolean;
  pendingSyntheticBatches: number;
  c2sBuf: Buffer;
  waiters: Array<() => void>;
  pendingConfigFrames: Buffer[];
  pendingPlayFrames: Buffer[];
}

let activeSharedSession: SharedUpstreamSession | null = null;
let pendingSharedSessionInit: { key: string; promise: Promise<SharedUpstreamSession> } | null = null;

class SharedUpstreamSession {
  targetKey: string;
  targetServer: string;
  proto: number | null;
  spec: ProtoSpec;
  remote: net.Socket;
  closed = false;
  encrypted = false;
  phase: 'login' | 'config' | 'play' = 'login';
  compressionThreshold = -1;
  loginSuccessPayload: Buffer | null = null;
  configPackets: Buffer[] = [];
  configFinishPacket: Buffer | null = null;
  configDone: boolean;
  joinPacket: Buffer | null = null;
  setupPackets: Buffer[] = [];
  respawnPacket: Buffer | null = null;
  playerInfoPackets: Buffer[] = [];
  inventoryPackets: Buffer[] = [];
  healthPacket: Buffer | null = null;
  heldItemPacket: Buffer | null = null;
  recentChatPackets: Buffer[] = [];
  chunks = new Map<string, Buffer>();
  entities = new Map<number, Buffer>();
  lastPos = { x: 0, y: 64, z: 0, yaw: 0, pitch: 0 };
  lastMirrorTime = 0;
  syntheticTpId = 900000;
  answeredKeepAlives = new Set<string>();
  answeredPings = new Set<string>();
  s2cBuf = Buffer.alloc(0);
  clients = new Set<ClientEntry>();
  playWaiters: Array<() => void> = [];
  sentConfigAck = false;
  sentPlayFinish = false;
  pendingServerChunkBatches = 0;

  constructor(targetKey: string, targetServer: string, proto: number | null, remote: net.Socket, remoteLeftover: Buffer) {
    this.targetKey = targetKey;
    this.targetServer = targetServer;
    this.proto = proto;
    this.spec = getProtoSpec(proto);
    this.remote = remote;
    this.configDone = !this.spec.hasConfig;

    remote.on('data', (chunk: Buffer) => this.handleServerChunk(chunk));
    remote.on('close', () => this.destroy());
    remote.on('error', (err: Error) => {
      logEvent('system', 'warn', `[Соединение с сервером] ${err.message}`);
      this.destroy();
    });

    if (remoteLeftover && remoteLeftover.length > 0) {
      this.handleServerChunk(remoteLeftover);
    }
  }

  wakePlayWaiters() {
    const w = this.playWaiters;
    this.playWaiters = [];
    for (const fn of w) fn();
  }

  async waitForPlayReady(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (!this.closed && !this.encrypted && !(this.phase === 'play' && this.joinPacket)) {
      const rem = deadline - Date.now();
      if (rem <= 0) throw new Error('Shared session wait timeout');
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, Math.min(rem, 250));
        this.playWaiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    if (this.closed) throw new Error('Shared session closed');
  }

  resetWorldCaches() {
    this.configPackets = [];
    this.configFinishPacket = null;
    this.configDone = false;
    this.joinPacket = null;
    this.setupPackets = [];
    this.respawnPacket = null;
    this.playerInfoPackets = [];
    this.inventoryPackets = [];
    this.healthPacket = null;
    this.heldItemPacket = null;
    this.chunks.clear();
    this.entities.clear();
    this.pendingServerChunkBatches = 0;
  }

  writeClient(entry: ClientEntry, rawFrame: Buffer) {
    if (!entry.socket.destroyed && !entry.socket.writableEnded) {
      entry.stat.bytesIn += rawFrame.length;
      entry.socket.write(rawFrame);
    }
  }

  flushPending(list: Buffer[], entry: ClientEntry) {
    while (list.length > 0 && !entry.socket.destroyed) {
      const frame = list.shift();
      if (frame) this.writeClient(entry, frame);
    }
  }

  deliverServerFrame(rawFrame: Buffer, targetPhase: 'login' | 'config' | 'play') {
    for (const entry of this.clients) {
      if (targetPhase === 'login') {
        if (entry.phase === 'login') this.writeClient(entry, rawFrame);
      } else if (targetPhase === 'config') {
        if (entry.phase === 'config') this.writeClient(entry, rawFrame);
        else entry.pendingConfigFrames.push(Buffer.from(rawFrame));
      } else if (targetPhase === 'play') {
        if (entry.phase === 'play' && !entry.awaitingConfigAck) {
          this.writeClient(entry, rawFrame);
        } else if (entry.phase === 'config' || entry.awaitingConfigAck) {
          entry.pendingPlayFrames.push(Buffer.from(rawFrame));
        }
      }
    }
  }

  handleServerChunk(chunk: Buffer) {
    if (this.encrypted) {
      const first = this.clients.values().next().value;
      if (first) this.writeClient(first, chunk);
      return;
    }

    this.s2cBuf = Buffer.concat([this.s2cBuf, chunk]);
    while (this.s2cBuf.length > 0) {
      let pktLen;
      try {
        pktLen = readVarInt(this.s2cBuf, 0);
      } catch {
        this.encrypted = true;
        this.wakePlayWaiters();
        const first = this.clients.values().next().value;
        if (first) this.writeClient(first, this.s2cBuf);
        this.s2cBuf = Buffer.alloc(0);
        return;
      }
      if (!pktLen || this.s2cBuf.length < pktLen.nextOffset + pktLen.value) break;
      const frameEnd = pktLen.nextOffset + pktLen.value;
      const rawPacket = this.s2cBuf.subarray(0, frameEnd);
      const body = this.s2cBuf.subarray(pktLen.nextOffset, frameEnd);
      this.s2cBuf = this.s2cBuf.subarray(frameEnd);

      let pkt: { id: number; payload: Buffer } | null = null;
      try {
        pkt = decodeMcFrame(body, this.compressionThreshold);
      } catch {}

      const currentPhase = this.phase;
      if (pkt) {
        if (currentPhase === 'login') {
          if (pkt.id === 0x01) {
            this.encrypted = true;
            this.wakePlayWaiters();
            this.deliverServerFrame(rawPacket, 'login');
            if (this.s2cBuf.length > 0) {
              const first = this.clients.values().next().value;
              if (first) this.writeClient(first, this.s2cBuf);
              this.s2cBuf = Buffer.alloc(0);
            }
            return;
          } else if (pkt.id === 0x03) {
            const thresh = readVarInt(pkt.payload, 0);
            this.deliverServerFrame(rawPacket, 'login');
            if (thresh) this.compressionThreshold = thresh.value;
            continue;
          } else if (pkt.id === 0x02) {
            this.loginSuccessPayload = Buffer.from(pkt.payload);
            this.deliverServerFrame(rawPacket, 'login');
            if (this.spec.hasConfig) {
              this.phase = 'config';
              this.sentPlayFinish = false;
            } else {
              this.phase = 'play';
              for (const entry of this.clients) {
                if (entry.phase === 'login') entry.phase = 'play';
              }
            }
            continue;
          }
        } else if (currentPhase === 'config') {
          const isKeepOrPing = pkt.id === this.spec.cfgKeepAlive || pkt.id === this.spec.cfgPing;
          this.deliverServerFrame(rawPacket, 'config');
          if (pkt.id === this.spec.cfgFinish) {
            this.configFinishPacket = Buffer.from(rawPacket);
            this.configDone = true;
            this.phase = 'play';
          } else if (!isKeepOrPing) {
            this.configPackets.push(Buffer.from(rawPacket));
          }
          continue;
        } else if (currentPhase === 'play') {
          const s2c = this.spec.s2c;
          if (pkt.id === s2c.start_configuration) {
            this.resetWorldCaches();
            this.phase = 'config';
            this.sentConfigAck = false;
            this.sentPlayFinish = false;
            this.deliverServerFrame(rawPacket, 'play');
            for (const entry of this.clients) {
              if (entry.phase === 'play') entry.awaitingConfigAck = true;
            }
            continue;
          } else if (pkt.id === s2c.login) {
            this.joinPacket = Buffer.from(rawPacket);
            this.setupPackets = [];
            this.respawnPacket = null;
            this.chunks.clear();
            this.entities.clear();
            this.pendingServerChunkBatches = 0;
            this.wakePlayWaiters();
          } else if (pkt.id === s2c.respawn) {
            this.respawnPacket = Buffer.from(rawPacket);
            this.setupPackets = [];
            this.chunks.clear();
            this.entities.clear();
            this.pendingServerChunkBatches = 0;
          } else if (pkt.id === s2c.chunk_batch_finished) {
            this.pendingServerChunkBatches = Math.min(32, this.pendingServerChunkBatches + 1);
          } else if (pkt.id === s2c.map_chunk && pkt.payload.length >= 8) {
            const cx = pkt.payload.readInt32BE(0);
            const cz = pkt.payload.readInt32BE(4);
            const key = `${cx},${cz}`;
            if (this.chunks.has(key)) this.chunks.delete(key);
            this.chunks.set(key, Buffer.from(rawPacket));
            if (this.chunks.size > 700) {
              const oldest = this.chunks.keys().next().value;
              if (oldest !== undefined) this.chunks.delete(oldest);
            }
          } else if (pkt.id === s2c.unload_chunk && pkt.payload.length >= 8) {
            const a = pkt.payload.readInt32BE(0);
            const b = pkt.payload.readInt32BE(4);
            const key = this.spec.unloadReversed ? `${b},${a}` : `${a},${b}`;
            this.chunks.delete(key);
          } else if (pkt.id === s2c.position) {
            this.updatePosFromS2C(pkt.payload);
          } else if (pkt.id === s2c.held_item_slot) {
            this.heldItemPacket = Buffer.from(rawPacket);
          } else if (pkt.id === s2c.update_health) {
            this.healthPacket = Buffer.from(rawPacket);
          } else if (pkt.id === s2c.window_items || pkt.id === s2c.set_slot) {
            if (pkt.payload.length > 0 && pkt.payload[0] === 0) {
              if (pkt.id === s2c.window_items) this.inventoryPackets = [Buffer.from(rawPacket)];
              else {
                this.inventoryPackets.push(Buffer.from(rawPacket));
                if (this.inventoryPackets.length > 96) this.inventoryPackets.shift();
              }
            }
          } else if (pkt.id === s2c.player_info) {
            this.playerInfoPackets.push(Buffer.from(rawPacket));
            if (this.playerInfoPackets.length > 250) this.playerInfoPackets.shift();
          } else if (pkt.id === s2c.spawn_entity || pkt.id === s2c.named_entity_spawn) {
            try {
              const eid = readVarInt(pkt.payload, 0);
              if (eid) {
                this.entities.set(eid.value, Buffer.from(rawPacket));
                if (this.entities.size > 400) {
                  const oldest = this.entities.keys().next().value;
                  if (oldest !== undefined) this.entities.delete(oldest);
                }
              }
            } catch {}
          } else if (pkt.id === s2c.entity_destroy) {
            try {
              const cnt = readVarInt(pkt.payload, 0);
              if (cnt) {
                let off = cnt.nextOffset;
                for (let i = 0; i < cnt.value && off < pkt.payload.length; i++) {
                  const eid = readVarInt(pkt.payload, off);
                  if (!eid) break;
                  this.entities.delete(eid.value);
                  off = eid.nextOffset;
                }
              }
            } catch {}
          } else if (pkt.id === s2c.system_chat || pkt.id === s2c.chat) {
            this.recentChatPackets.push(Buffer.from(rawPacket));
            if (this.recentChatPackets.length > 25) this.recentChatPackets.shift();
          } else if (
            pkt.id !== s2c.keep_alive &&
            pkt.id !== s2c.ping &&
            pkt.id !== s2c.chunk_batch_start &&
            pkt.id !== s2c.chunk_batch_finished &&
            !((this.proto ?? 0) >= 762 && pkt.id === 0) &&
            this.setupPackets.length < 80
          ) {
            this.setupPackets.push(Buffer.from(rawPacket));
          }
        }
      }

      this.deliverServerFrame(rawPacket, currentPhase);
    }
  }

  updatePosFromS2C(payload: Buffer) {
    try {
      if (this.spec.newPos && payload.length >= 57) {
        const tp = readVarInt(payload, 0);
        if (!tp) return;
        const off = tp.nextOffset;
        if (payload.length < off + 60) return;
        const x = payload.readDoubleBE(off);
        const y = payload.readDoubleBE(off + 8);
        const z = payload.readDoubleBE(off + 16);
        const yaw = payload.readFloatBE(off + 48);
        const pitch = payload.readFloatBE(off + 52);
        const flags = payload.readUInt32BE(off + 56);
        this.lastPos = {
          x: (flags & 1) ? this.lastPos.x + x : x,
          y: (flags & 2) ? this.lastPos.y + y : y,
          z: (flags & 4) ? this.lastPos.z + z : z,
          yaw: (flags & 8) ? this.lastPos.yaw + yaw : yaw,
          pitch: (flags & 16) ? this.lastPos.pitch + pitch : pitch,
        };
      } else if (payload.length >= 33) {
        const x = payload.readDoubleBE(0);
        const y = payload.readDoubleBE(8);
        const z = payload.readDoubleBE(16);
        const yaw = payload.readFloatBE(24);
        const pitch = payload.readFloatBE(28);
        const flags = payload.readUInt8(32);
        this.lastPos = {
          x: (flags & 1) ? this.lastPos.x + x : x,
          y: (flags & 2) ? this.lastPos.y + y : y,
          z: (flags & 4) ? this.lastPos.z + z : z,
          yaw: (flags & 8) ? this.lastPos.yaw + yaw : yaw,
          pitch: (flags & 16) ? this.lastPos.pitch + pitch : pitch,
        };
      }
    } catch {}
  }

  mirrorMoveToViewers(sourceEntry: ClientEntry, id: number, payload: Buffer) {
    const c2s = this.spec.c2s;
    let moved = false;
    if (id === c2s.position && payload.length >= 25) {
      this.lastPos.x = payload.readDoubleBE(0);
      this.lastPos.y = payload.readDoubleBE(8);
      this.lastPos.z = payload.readDoubleBE(16);
      moved = true;
    } else if (id === c2s.position_look && payload.length >= 33) {
      this.lastPos.x = payload.readDoubleBE(0);
      this.lastPos.y = payload.readDoubleBE(8);
      this.lastPos.z = payload.readDoubleBE(16);
      this.lastPos.yaw = payload.readFloatBE(24);
      this.lastPos.pitch = payload.readFloatBE(28);
      moved = true;
    } else if (id === c2s.look && payload.length >= 9) {
      this.lastPos.yaw = payload.readFloatBE(0);
      this.lastPos.pitch = payload.readFloatBE(4);
      moved = true;
    }

    if (moved) {
      const now = Date.now();
      if (now - this.lastMirrorTime >= 50) {
        this.lastMirrorTime = now;
        const posFrame = buildPositionFrame(
          this.proto,
          this.spec.s2c.position,
          this.lastPos,
          ++this.syntheticTpId,
          this.compressionThreshold
        );
        for (const entry of this.clients) {
          if (entry !== sourceEntry && entry.phase === 'play') {
            this.writeClient(entry, posFrame);
          }
        }
      }
    } else if (id === c2s.held_item_slot && payload.length >= 2) {
      const slot = payload.readInt16BE(0);
      const slotFrame = encodeMcFrame(this.spec.s2c.held_item_slot, writeVarInt(slot), this.compressionThreshold);
      this.heldItemPacket = slotFrame;
      for (const entry of this.clients) {
        if (entry !== sourceEntry && entry.phase === 'play') {
          this.writeClient(entry, slotFrame);
        }
      }
    }
  }

  dedupeKeepAliveOrPing(id: number, payload: Buffer, isConfig: boolean) {
    const c2sKaId = isConfig ? this.spec.cfgKeepAlive : this.spec.c2s.keep_alive;
    const c2sPingId = isConfig ? this.spec.cfgPing : this.spec.c2s.pong;

    if (id === c2sKaId && payload.length === 8) {
      const key = payload.toString('hex');
      if (this.answeredKeepAlives.has(key)) return { handled: true, forward: false };
      this.answeredKeepAlives.add(key);
      if (this.answeredKeepAlives.size > 32) {
        const first = this.answeredKeepAlives.values().next().value;
        if (first) this.answeredKeepAlives.delete(first);
      }
      return { handled: true, forward: true };
    }
    if (c2sPingId !== undefined && id === c2sPingId && payload.length === 4) {
      const key = payload.toString('hex');
      if (this.answeredPings.has(key)) return { handled: true, forward: false };
      this.answeredPings.add(key);
      if (this.answeredPings.size > 64) {
        const first = this.answeredPings.values().next().value;
        if (first) this.answeredPings.delete(first);
      }
      return { handled: true, forward: true };
    }
    return { handled: false, forward: false };
  }

  attachPrimaryClient(
    socket: net.Socket,
    clientId: 'CLIENT A' | 'CLIENT B',
    label: string,
    stat: StatBlock,
    bufferedOutbound: Buffer
  ) {
    const entry: ClientEntry = {
      socket,
      clientId,
      label,
      stat,
      phase: 'login',
      awaitingConfigAck: false,
      pendingSyntheticBatches: 0,
      c2sBuf: Buffer.alloc(0),
      waiters: [],
      pendingConfigFrames: [],
      pendingPlayFrames: [],
    };
    this.clients.add(entry);

    const onData = (chunk: Buffer) => {
      if (this.encrypted) {
        if (!this.remote.destroyed) {
          stat.bytesOut += chunk.length;
          this.remote.write(chunk);
        }
        return;
      }
      this.handleClientData(entry, chunk);
    };

    const onClose = () => {
      socket.off('data', onData);
      this.detachClient(entry);
    };

    socket.on('data', onData);
    socket.on('close', onClose);
    socket.on('error', onClose);

    stat.bytesOut += bufferedOutbound.length;
    this.remote.write(bufferedOutbound);
    return entry;
  }

  async attachSecondaryClient(
    socket: net.Socket,
    clientId: 'CLIENT A' | 'CLIENT B',
    label: string,
    stat: StatBlock,
    initialTail: Buffer
  ) {
    const entry: ClientEntry = {
      socket,
      clientId,
      label,
      stat,
      phase: 'login',
      awaitingConfigAck: false,
      pendingSyntheticBatches: 0,
      c2sBuf: Buffer.from(initialTail),
      waiters: [],
      pendingConfigFrames: [],
      pendingPlayFrames: [],
    };

    const wake = () => {
      const w = entry.waiters;
      entry.waiters = [];
      for (const fn of w) fn();
    };

    let attachedInSession = false;
    const onData = (chunk: Buffer) => {
      if (!attachedInSession) {
        entry.c2sBuf = Buffer.concat([entry.c2sBuf, chunk]);
        wake();
      } else {
        this.handleClientData(entry, chunk);
      }
    };

    const onClose = () => {
      socket.off('data', onData);
      wake();
      if (attachedInSession) this.detachClient(entry);
    };

    socket.on('data', onData);
    socket.on('close', onClose);
    socket.on('error', onClose);

    const readNextFrame = async (timeoutMs = 8000, thresh = this.compressionThreshold) => {
      const deadline = Date.now() + timeoutMs;
      while (!socket.destroyed) {
        if (entry.c2sBuf.length > 0) {
          const l = readVarInt(entry.c2sBuf, 0);
          if (l && entry.c2sBuf.length >= l.nextOffset + l.value) {
            const end = l.nextOffset + l.value;
            const body = entry.c2sBuf.subarray(l.nextOffset, end);
            entry.c2sBuf = entry.c2sBuf.subarray(end);
            return decodeMcFrame(body, thresh);
          }
        }
        const rem = deadline - Date.now();
        if (rem <= 0) throw new Error('Secondary client handshake timeout');
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, Math.min(rem, 200));
          entry.waiters.push(() => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      throw new Error('EOF');
    };

    const loginStart = await readNextFrame(5000, -1);
    if (!loginStart) throw new Error('EOF');

    // Wait until the single upstream connection has completed config & entered play
    // BEFORE replaying Login Success / Config packets to Client B.
    if (this.phase !== 'play' || !this.joinPacket) {
      await this.waitForPlayReady(15000);
    }
    if (socket.destroyed || this.closed) throw new Error('EOF');
    if (this.encrypted) {
      throw new Error('Server enabled online-mode encryption; cannot share session');
    }

    if (this.compressionThreshold >= 0) {
      this.writeClient(entry, encodeMcFrame(0x03, writeVarInt(this.compressionThreshold), -1));
    }
    if (this.loginSuccessPayload) {
      this.writeClient(entry, encodeMcFrame(0x02, this.loginSuccessPayload, this.compressionThreshold));
    }

    if (this.spec.hasConfig) {
      while (!socket.destroyed) {
        const pkt = await readNextFrame(8000, this.compressionThreshold);
        if (pkt && pkt.id === 0x03) break;
      }
      entry.phase = 'config';
      for (const cfgFrame of this.configPackets) {
        this.writeClient(entry, cfgFrame);
      }
      const finishFrame =
        this.configFinishPacket ||
        encodeMcFrame(this.spec.cfgFinish ?? 3, Buffer.alloc(0), this.compressionThreshold);
      this.writeClient(entry, finishFrame);

      while (!socket.destroyed) {
        const pkt = await readNextFrame(12000, this.compressionThreshold);
        if (pkt && pkt.id === this.spec.cfgFinish && pkt.payload.length === 0) break;
      }
    }

    if (socket.destroyed || this.closed) throw new Error('EOF');
    if (this.phase !== 'play' || !this.joinPacket) {
      await this.waitForPlayReady(15000);
    }
    if (socket.destroyed || this.closed) throw new Error('EOF');

    entry.phase = 'play';
    if (this.joinPacket) this.writeClient(entry, this.joinPacket);
    if (this.respawnPacket) this.writeClient(entry, this.respawnPacket);
    for (const sp of this.setupPackets) this.writeClient(entry, sp);
    for (const pi of this.playerInfoPackets) this.writeClient(entry, pi);
    for (const inv of this.inventoryPackets) this.writeClient(entry, inv);
    if (this.healthPacket) this.writeClient(entry, this.healthPacket);
    if (this.heldItemPacket) this.writeClient(entry, this.heldItemPacket);

    const hasChunkBatch =
      this.spec.s2c.chunk_batch_start !== undefined &&
      this.spec.s2c.chunk_batch_finished !== undefined &&
      this.chunks.size > 0;
    if (hasChunkBatch) {
      entry.pendingSyntheticBatches += 1;
      this.writeClient(
        entry,
        encodeMcFrame(this.spec.s2c.chunk_batch_start!, Buffer.alloc(0), this.compressionThreshold)
      );
    }
    for (const ch of this.chunks.values()) this.writeClient(entry, ch);
    if (hasChunkBatch) {
      this.writeClient(
        entry,
        encodeMcFrame(
          this.spec.s2c.chunk_batch_finished!,
          writeVarInt(this.chunks.size),
          this.compressionThreshold
        )
      );
    }

    for (const ent of this.entities.values()) this.writeClient(entry, ent);
    for (const msg of this.recentChatPackets) this.writeClient(entry, msg);

    const posFrame = buildPositionFrame(
      this.proto,
      this.spec.s2c.position,
      this.lastPos,
      ++this.syntheticTpId,
      this.compressionThreshold
    );
    this.writeClient(entry, posFrame);

    attachedInSession = true;
    this.clients.add(entry);
    logEvent('focus', 'success', `[${label} · ОБЩАЯ СЕССИЯ] Вошёл в мир (${this.chunks.size} чанков, 1 сокет на сервере)`);

    if (entry.c2sBuf.length > 0) {
      const rest = entry.c2sBuf;
      entry.c2sBuf = Buffer.alloc(0);
      this.handleClientData(entry, rest);
    }
    return entry;
  }

  handleClientData(entry: ClientEntry, chunk: Buffer) {
    entry.c2sBuf = Buffer.concat([entry.c2sBuf, chunk]);
    while (entry.c2sBuf.length > 0) {
      let pktLen;
      try {
        pktLen = readVarInt(entry.c2sBuf, 0);
      } catch {
        return;
      }
      if (!pktLen || entry.c2sBuf.length < pktLen.nextOffset + pktLen.value) break;
      const frameEnd = pktLen.nextOffset + pktLen.value;
      const rawPacket = entry.c2sBuf.subarray(0, frameEnd);
      const body = entry.c2sBuf.subarray(pktLen.nextOffset, frameEnd);
      entry.c2sBuf = entry.c2sBuf.subarray(frameEnd);

      let pkt: { id: number; payload: Buffer } | null = null;
      try {
        pkt = decodeMcFrame(body, this.compressionThreshold);
      } catch {}

      if (!pkt) continue;
      const isController = entry.clientId === config.activeClient || this.clients.size === 1;
      const isActive = !config.controlLock || isController;

      if (entry.phase === 'login') {
        if (pkt.id === 0x03 && this.spec.hasConfig) {
          entry.phase = 'config';
          if (isController && !this.remote.destroyed) {
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
          this.flushPending(entry.pendingConfigFrames, entry);
          continue;
        }
        if (isController && this.phase === 'login' && !this.remote.destroyed) {
          entry.stat.bytesOut += rawPacket.length;
          this.remote.write(rawPacket);
        }
      } else if (entry.phase === 'config') {
        if (pkt.id === this.spec.cfgFinish && pkt.payload.length === 0) {
          entry.phase = 'play';
          if (!this.sentPlayFinish && !this.remote.destroyed) {
            this.sentPlayFinish = true;
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
          this.flushPending(entry.pendingPlayFrames, entry);
          continue;
        }
        const dedupe = this.dedupeKeepAliveOrPing(pkt.id, pkt.payload, true);
        if (dedupe.handled) {
          if (dedupe.forward && !this.remote.destroyed) {
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
        } else if (isActive && (this.phase === 'config' || !this.sentPlayFinish) && !this.remote.destroyed) {
          entry.stat.bytesOut += rawPacket.length;
          this.remote.write(rawPacket);
        }
      } else if (entry.phase === 'play') {
        if (pkt.id === this.spec.c2s.configuration_acknowledged) {
          entry.awaitingConfigAck = false;
          entry.phase = 'config';
          if (!this.sentConfigAck && !this.remote.destroyed) {
            this.sentConfigAck = true;
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
          this.flushPending(entry.pendingConfigFrames, entry);
          continue;
        }

        // Never forward synthetic teleport confirmations (>= 900000) to the Minecraft server
        if (pkt.id === this.spec.c2s.teleport_confirm) {
          try {
            const tpInfo = readVarInt(pkt.payload, 0);
            if (tpInfo && tpInfo.value >= 900000) continue;
          } catch {}
        }

        // Never forward synthetic or duplicate Chunk Batch Received acks to the server
        if (
          this.spec.c2s.chunk_batch_received !== undefined &&
          pkt.id === this.spec.c2s.chunk_batch_received
        ) {
          if (entry.pendingSyntheticBatches > 0) {
            entry.pendingSyntheticBatches -= 1;
            continue;
          }
          if (!isController || this.pendingServerChunkBatches <= 0) continue;
          this.pendingServerChunkBatches -= 1;
        }

        const dedupe = this.dedupeKeepAliveOrPing(pkt.id, pkt.payload, false);
        if (dedupe.handled) {
          if (dedupe.forward && !this.remote.destroyed) {
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
          continue;
        }

        if (isActive) {
          this.mirrorMoveToViewers(entry, pkt.id, pkt.payload);
          if (!this.remote.destroyed) {
            entry.stat.bytesOut += rawPacket.length;
            this.remote.write(rawPacket);
          }
        }
      }
    }
  }

  detachClient(entry: ClientEntry) {
    this.clients.delete(entry);
    if (this.clients.size === 0) {
      this.destroy();
      return;
    }
    const survivor = this.clients.values().next().value;
    if (survivor && config.activeClient !== survivor.clientId) {
      config.activeClient = survivor.clientId;
      stateVersion += 1;
      logEvent('focus', 'info', `[>] ${entry.label} отключился — управление передано ${survivor.clientId}`);
    }
  }

  destroy() {
    if (this.closed) return;
    this.closed = true;
    this.wakePlayWaiters();
    if (activeSharedSession === this) activeSharedSession = null;
    if (this.remote && !this.remote.destroyed) this.remote.destroy();
    for (const entry of this.clients) {
      if (!entry.socket.destroyed) entry.socket.destroy();
    }
    this.clients.clear();
  }
}

function startBridge(
  clientId: 'CLIENT A' | 'CLIENT B',
  label: string,
  statKey: 'A' | 'B',
  getProfile: () => typeof config.nodeA
) {
  const prof = getProfile();
  const stat = runtimeStats[statKey];
  const srv = net.createServer(async (client) => {
    let remote: net.Socket | null = null;
    client.setNoDelay(true);
    const pendingChunks: Buffer[] = [];
    let pendingBytes = 0;
    let closed = false;
    let counted = false;
    let firstFrameWake: (() => void) | null = null;

    const onPendingData = (chunk: Buffer) => {
      pendingChunks.push(chunk);
      pendingBytes += chunk.length;
      if (firstFrameWake) {
        const wake = firstFrameWake;
        firstFrameWake = null;
        wake();
      }
    };

    const closeClientOnly = () => {
      closed = true;
      client.off('data', onPendingData);
      if (firstFrameWake) {
        const wake = firstFrameWake;
        firstFrameWake = null;
        wake();
      }
      if (counted) {
        stat.activeConnections = Math.max(0, stat.activeConnections - 1);
        counted = false;
        broadcastLocal();
      }
      if (!client.destroyed) client.destroy();
    };

    const closeBoth = () => {
      closeClientOnly();
      if (remote && !remote.destroyed) remote.destroy();
    };

    client.on('data', onPendingData);
    client.on('error', closeBoth);
    client.on('close', closeBoth);

    const current = getProfile();
    try {
      const target = parseHostPort(current.targetServer, 25565);
      const upstream = current.useProxy ? parseHostPort(current.upstream, 1080) : null;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let waitMoreTimer: ReturnType<typeof setTimeout> | null = null;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (waitMoreTimer) clearTimeout(waitMoreTimer);
          if (err) reject(err);
          else resolve();
        };
        const timer = setTimeout(() => {
          finish(new Error('Client handshake timeout'));
        }, 8000);
        const check = () => {
          if (settled) return;
          if (closed) {
            finish(new Error('EOF'));
            return;
          }
          if (pendingBytes > 0) {
            const combined = Buffer.concat(pendingChunks);
            try {
              const pktLen = readVarInt(combined, 0);
              if (pktLen && combined.length >= pktLen.nextOffset + pktLen.value) {
                const pktEnd = pktLen.nextOffset + pktLen.value;
                const pktId = readVarInt(combined, pktLen.nextOffset);
                let isLogin = false;
                if (pktId && pktId.value === 0) {
                  const proto = readVarInt(combined, pktId.nextOffset);
                  const hLen = proto ? readVarInt(combined, proto.nextOffset) : null;
                  const nsOff = hLen ? hLen.nextOffset + hLen.value + 2 : 0;
                  const ns = nsOff > 0 && nsOff < pktEnd ? readVarInt(combined, nsOff) : null;
                  if (ns && ns.value === 2) isLogin = true;
                }
                if (!isLogin || combined.length > pktEnd) {
                  finish();
                  return;
                }
                if (!waitMoreTimer) waitMoreTimer = setTimeout(() => finish(), 250);
                firstFrameWake = check;
                return;
              }
            } catch {
              finish();
              return;
            }
          }
          firstFrameWake = check;
        };
        check();
      });

      const nickToUse = current.overrideNickname ? current.nickname : '';
      const protoToUse = MC_PROTOCOL_MAP[current.mcVersion] ?? null;
      const prePeek = rewriteMcHandshakeAndLogin(Buffer.concat(pendingChunks), target.host, target.port, nickToUse, protoToUse);
      const targetKey = `${target.host.toLowerCase()}:${target.port}`;

      if (prePeek.nextState === 2 && config.sharedSession) {
        if (pendingSharedSessionInit && pendingSharedSessionInit.key === targetKey) {
          try {
            await pendingSharedSessionInit.promise;
          } catch {}
        }

        if (
          activeSharedSession &&
          !activeSharedSession.closed &&
          activeSharedSession.targetKey === targetKey
        ) {
          const existing = activeSharedSession;
          stat.totalConnections += 1;
          stat.activeConnections += 1;
          counted = true;
          broadcastLocal();

          await existing.waitForPlayReady(15000);
          if (closed) {
            closeClientOnly();
            return;
          }
          if (existing.encrypted) {
            throw new Error('Сервер использует лицензионное шифрование (online-mode); общая сессия невозможна');
          }
          if (prePeek.proto && existing.proto && prePeek.proto !== existing.proto) {
            const msg = `MIMIC: выберите одинаковую версию Minecraft на обоих клиентах (${prePeek.proto} != ${existing.proto})`;
            client.write(buildLoginDisconnectPacket(msg, -1));
            closeClientOnly();
            return;
          }
          client.off('data', onPendingData);
          const finalBuf = Buffer.concat(pendingChunks);
          pendingChunks.length = 0;
          const patched = rewriteMcHandshakeAndLogin(finalBuf, target.host, target.port, nickToUse, protoToUse);
          if (patched.playerName) lastDetectedPlayer = patched.playerName;

          client.off('close', closeBoth);
          client.off('error', closeBoth);
          client.on('close', closeClientOnly);
          client.on('error', closeClientOnly);
          await existing.attachSecondaryClient(client, clientId, label, stat, patched.tail);
          return;
        }

        let resolvePendingInit!: (s: SharedUpstreamSession) => void;
        let rejectPendingInit!: (e: unknown) => void;
        const initPromise = new Promise<SharedUpstreamSession>((res, rej) => {
          resolvePendingInit = res;
          rejectPendingInit = rej;
        });
        pendingSharedSessionInit = { key: targetKey, promise: initPromise };

        try {
          const opened = await openUpstreamSocket(target, upstream);
          if (closed) {
            opened.socket.destroy();
            throw new Error('EOF');
          }

          client.off('data', onPendingData);
          const finalBuf = Buffer.concat(pendingChunks);
          pendingChunks.length = 0;
          const patched = rewriteMcHandshakeAndLogin(finalBuf, target.host, target.port, nickToUse, protoToUse);
          if (patched.playerName) lastDetectedPlayer = patched.playerName;

          stat.totalConnections += 1;
          stat.activeConnections += 1;
          counted = true;
          broadcastLocal();

          const session = new SharedUpstreamSession(
            targetKey,
            current.targetServer,
            patched.proto,
            opened.socket,
            opened.leftover
          );
          activeSharedSession = session;
          resolvePendingInit(session);

          client.off('close', closeBoth);
          client.off('error', closeBoth);
          client.on('close', closeClientOnly);
          client.on('error', closeClientOnly);

          const role = config.activeClient === clientId ? 'ACTIVE' : 'VIEWER';
          logEvent(
            statKey === 'A' ? 'node-a' : 'node-b',
            'success',
            `[${label} · ${role} · SHARED] ${patched.playerName || 'Player'} -> ${target.host}:${target.port}`
          );
          session.attachPrimaryClient(client, clientId, label, stat, patched.buf);
          return;
        } catch (err) {
          rejectPendingInit(err);
          throw err;
        } finally {
          if (pendingSharedSessionInit?.promise === initPromise) {
            pendingSharedSessionInit = null;
          }
        }
      }

      const opened = await openUpstreamSocket(target, upstream);
      remote = opened.socket;
      const remoteLeftover = opened.leftover;
      if (closed) {
        closeBoth();
        return;
      }
      remote.on('error', closeBoth);
      remote.on('close', closeBoth);

      client.off('data', onPendingData);
      const bufferedInput = Buffer.concat(pendingChunks);
      pendingChunks.length = 0;
      const patched = rewriteMcHandshakeAndLogin(bufferedInput, target.host, target.port, nickToUse, protoToUse);

      stat.totalConnections += 1;
      stat.activeConnections += 1;
      counted = true;
      broadcastLocal();

      if (patched.nextState === 2) {
        if (patched.playerName) lastDetectedPlayer = patched.playerName;
        const role = config.activeClient === clientId ? 'ACTIVE' : 'VIEWER';
        logEvent(
          statKey === 'A' ? 'node-a' : 'node-b',
          'success',
          `[${label} · ${role}] ${patched.playerName || 'Player'} -> ${target.host}:${target.port}`
        );
        const session = createPacketFilterSession(patched.proto);
        const isControllerFn = () => config.activeClient === clientId;
        stat.bytesOut += patched.buf.length;
        remote.write(patched.buf);
        if (remoteLeftover.length > 0) {
          session.inspectServerChunk(remoteLeftover);
          stat.bytesIn += remoteLeftover.length;
          client.write(remoteLeftover);
        }
        client.on('data', (chunk: Buffer) => {
          const forward = session.filterClientChunk(chunk, isControllerFn);
          if (forward && forward.length > 0 && remote && !remote.destroyed) {
            stat.bytesOut += forward.length;
            remote.write(forward);
          }
        });
        remote.on('data', (chunk: Buffer) => {
          session.inspectServerChunk(chunk);
          if (!client.destroyed) {
            stat.bytesIn += chunk.length;
            client.write(chunk);
          }
        });
      } else {
        stat.bytesOut += patched.buf.length;
        remote.write(patched.buf);
        if (remoteLeftover.length > 0) {
          stat.bytesIn += remoteLeftover.length;
          client.write(remoteLeftover);
        }
        client.on('data', (chunk: Buffer) => {
          stat.bytesOut += chunk.length;
        });
        remote.on('data', (chunk: Buffer) => {
          stat.bytesIn += chunk.length;
        });
        client.pipe(remote);
        remote.pipe(client);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'EOF') {
        stat.lastError = msg;
        logEvent(statKey === 'A' ? 'node-a' : 'node-b', 'warn', `[${label}] ${stat.lastError}`);
      }
      closeBoth();
    }
  });

  srv.on('error', (err: NodeJS.ErrnoException) => {
    stat.lastError = err.message;
    if (err.code === 'EADDRINUSE') {
      console.error(`[${label}] Порт ${prof.listenPort} уже занят! Закройте другое окно DualLink.`);
    } else {
      console.error(`[${label}] Cannot bind ${BIND_HOST}:${prof.listenPort}: ${err.message}`);
    }
  });

  srv.listen(prof.listenPort, BIND_HOST, () => {
    console.log(`[+] ${label}: ${BIND_HOST}:${prof.listenPort} -> ${prof.targetServer}`);
  });

  return srv;
}

function switchActiveClient(nextClient?: 'CLIENT A' | 'CLIENT B') {
  const next =
    nextClient === 'CLIENT A' || nextClient === 'CLIENT B'
      ? nextClient
      : config.activeClient === 'CLIENT A'
      ? 'CLIENT B'
      : 'CLIENT A';
  config.activeClient = next;
  stateVersion += 1;

  if (activeSharedSession && !activeSharedSession.closed && activeSharedSession.phase === 'play') {
    const posFrame = buildPositionFrame(
      activeSharedSession.proto,
      activeSharedSession.spec.s2c.position,
      activeSharedSession.lastPos,
      ++activeSharedSession.syntheticTpId,
      activeSharedSession.compressionThreshold
    );
    for (const entry of activeSharedSession.clients) {
      if (entry.clientId === next && entry.phase === 'play') {
        activeSharedSession.writeClient(entry, posFrame);
      }
    }
  }

  logEvent('focus', 'info', `[>] Управление -> ${config.activeClient}`);
}

function startControlServer() {
  const srv = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://127.0.0.1:${CONTROL_PORT}`);

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(WINDOWS_EMBEDDED_GUI_HTML);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(getLocalSnapshot()));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      sseClients.add(res);
      res.write(`data: ${JSON.stringify(getLocalSnapshot())}\n\n`);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (req.method === 'POST' && (url.pathname === '/api/focus' || url.pathname === '/api/sync/config')) {
      let body = '';
      req.on('data', (c) => {
        body += c;
        if (body.length > 65536) req.destroy();
      });
      req.on('end', () => {
        try {
          const data = body ? JSON.parse(body) : {};
          if (url.pathname === '/api/focus') {
            if (typeof data.controlLock === 'boolean') config.controlLock = data.controlLock;
            if (typeof data.sharedSession === 'boolean') config.sharedSession = data.sharedSession;
            switchActiveClient(data.client);
          } else {
            if (data.nodeA) Object.assign(config.nodeA, data.nodeA);
            if (data.nodeB) Object.assign(config.nodeB, data.nodeB);
            if (typeof data.controlLock === 'boolean') config.controlLock = data.controlLock;
            if (typeof data.sharedSession === 'boolean') config.sharedSession = data.sharedSession;
            stateVersion += 1;
            broadcastLocal();
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(getLocalSnapshot()));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Bad request' }));
        }
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/logs/clear') {
      localLogs.length = 0;
      stateVersion += 1;
      broadcastLocal();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(getLocalSnapshot()));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  srv.on('error', () => {});
  srv.listen(CONTROL_PORT, '127.0.0.1', () => {
    console.log(`[*] Веб-панель и GUI: http://127.0.0.1:${CONTROL_PORT}`);
    openBrowser(`http://127.0.0.1:${CONTROL_PORT}/`);
  });
}

function startWindowsGlobalHotkeyWatcher() {
  if (process.platform !== 'win32') return;
  try {
    const psCmd = [
      "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class DLKey{[DllImport(\"user32.dll\")]public static extern short GetAsyncKeyState(int v);}'",
      '$was=$false',
      'while($true){',
      '  $d=([DLKey]::GetAsyncKeyState(0x77) -band 0x8000) -ne 0',
      '  if($d -and -not $was){[Console]::Out.WriteLine("F8");[Console]::Out.Flush()}',
      '  $was=$d',
      '  Start-Sleep -Milliseconds 60',
      '}',
    ].join('; ');
    const ps = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psCmd], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    ps.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString('utf-8').includes('F8')) {
        switchActiveClient();
      }
    });
    ps.on('error', () => {});
    process.on('exit', () => {
      try {
        ps.kill();
      } catch {}
    });
  } catch {}
}

console.log('====================================================');
console.log(' MIMIC v4.3 · Windows Edition (.exe)');
console.log(` Запуск .exe   : ТОЛЬКО на этом ПК (управляющий, HWID: ${MACHINE_HWID})`);
console.log(` Client A (Вы) : 127.0.0.1:${config.nodeA.listenPort}`);
console.log(` Client B (2ПК): ${lanIp}:${config.nodeB.listenPort} (без .exe на 2-м ПК; 1 ПК: 127.0.0.1:${config.nodeB.listenPort})`);
console.log(` Сервер MC     : ${config.nodeA.targetServer} (ReallyWorld bypass: ${config.sharedSession})`);
console.log(` Управление    : F8 (работает даже в игре) или Enter`);
console.log('====================================================');

startBridge('CLIENT A', 'Client A', 'A', () => config.nodeA);
startBridge('CLIENT B', 'Client B', 'B', () => config.nodeB);
startControlServer();
startWindowsGlobalHotkeyWatcher();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on('line', () => {
  switchActiveClient();
});
