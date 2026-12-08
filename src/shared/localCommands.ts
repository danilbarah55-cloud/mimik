import { STANDALONE_NODE_SCRIPT } from './nodeScript';
import type { ProfileConfig } from './types';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

const NODE_SCRIPT_BASE64 = utf8ToBase64(STANDALONE_NODE_SCRIPT);

function sanitizeHostPort(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._:[\]-]/g, '');
  return cleaned || fallback;
}

function sanitizeNick(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16);
}

function sanitizeRoom(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'default';
}

function sanitizeVersion(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9._-]/g, '') || 'auto';
}

export function buildBridgeCliArgs(
  configA: ProfileConfig,
  configB: ProfileConfig,
  originUrl: string,
  room: string,
  controlLock = true,
  sharedSession = true
): string {
  const portA = Number.isInteger(configA.listenPort) ? configA.listenPort : 25565;
  const portB = Number.isInteger(configB.listenPort) ? configB.listenPort : 25566;
  const targetA = sanitizeHostPort(configA.targetServer, 'mc.reallyworld.ru:25565');
  const targetB = sanitizeHostPort(configB.targetServer, targetA);
  const mcVer = sanitizeVersion(configA.mcVersion);
  const nickA = sanitizeNick(configA.nickname);
  const nickB = sanitizeNick(configB.nickname);
  const safeRoom = sanitizeRoom(room);
  const safeOrigin = originUrl.replace(/["'`$\\]/g, '');

  const parts = [
    `--port-a ${portA}`,
    `--port-b ${portB}`,
    `--target "${targetA}"`,
    `--target-b "${targetB}"`,
    `--mc-version "${mcVer}"`,
  ];

  if (nickA) parts.push(`--nick "${nickA}"`);
  if (nickB) parts.push(`--nick-b "${nickB}"`);
  if (configA.overrideNickname || configB.overrideNickname) parts.push('--override-nick');
  if (!controlLock) parts.push('--no-lock');
  if (!sharedSession) parts.push('--no-shared');
  if (configA.useProxy && configA.upstream.trim()) {
    parts.push(`--proxy-a "${sanitizeHostPort(configA.upstream, '127.0.0.1:9050')}"`);
  }
  if (configB.useProxy && configB.upstream.trim()) {
    parts.push(`--proxy-b "${sanitizeHostPort(configB.upstream, '127.0.0.1:9050')}"`);
  }

  parts.push(`--sync "${safeOrigin}"`, `--room "${safeRoom}"`);
  return parts.join(' ');
}

export function buildMacTerminalCommand(
  configA: ProfileConfig,
  configB: ProfileConfig,
  originUrl: string,
  room: string,
  controlLock = true,
  sharedSession = true
): string {
  const cliArgs = buildBridgeCliArgs(configA, configB, originUrl, room, controlLock, sharedSession);
  return `node -e "import('node:fs').then(f=>f.writeFileSync('/tmp/duallink.mjs',Buffer.from('${NODE_SCRIPT_BASE64}','base64')))" && node /tmp/duallink.mjs ${cliArgs}`;
}

export async function buildCompactMacTerminalCommand(
  configA: ProfileConfig,
  configB: ProfileConfig,
  originUrl: string,
  room: string,
  controlLock = true,
  sharedSession = true
): Promise<string> {
  const cliArgs = buildBridgeCliArgs(configA, configB, originUrl, room, controlLock, sharedSession);
  if (typeof CompressionStream === 'undefined') {
    return buildMacTerminalCommand(configA, configB, originUrl, room, controlLock, sharedSession);
  }
  const stream = new Blob([STANDALONE_NODE_SCRIPT]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const gzBase64 = bytesToBase64(compressed);
  return `node -e "import('node:fs').then(async f=>{const z=await import('node:zlib');f.writeFileSync('/tmp/duallink.mjs',z.gunzipSync(Buffer.from('${gzBase64}','base64')))})" && node /tmp/duallink.mjs ${cliArgs}`;
}

export function buildMacCommandScript(
  configA: ProfileConfig,
  configB: ProfileConfig,
  originUrl: string,
  room: string,
  controlLock = true,
  sharedSession = true
): string {
  const cliArgs = buildBridgeCliArgs(configA, configB, originUrl, room, controlLock, sharedSession);
  return [
    '#!/bin/bash',
    'export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[!] Node.js 18+ не найден. Установите LTS с https://nodejs.org или: brew install node"',
    '  read -r -p "Нажмите Enter чтобы закрыть..."',
    '  exit 1',
    'fi',
    "cat <<'DUALLINK_EOF' > /tmp/duallink-node.mjs",
    STANDALONE_NODE_SCRIPT,
    'DUALLINK_EOF',
    `exec node /tmp/duallink-node.mjs ${cliArgs}`,
    '',
  ].join('\n');
}

export function buildWindowsBatScript(
  configA: ProfileConfig,
  configB: ProfileConfig,
  originUrl: string,
  room: string,
  controlLock = true,
  sharedSession = true
): string {
  const cliArgs = buildBridgeCliArgs(configA, configB, originUrl, room, controlLock, sharedSession);
  return [
    '@echo off',
    'chcp 65001 >nul',
    'title DualLink Bridge',
    'where node >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [!] Node.js 18+ not found. Download LTS from https://nodejs.org',
    '  pause',
    '  exit /b 1',
    ')',
    `powershell -NoProfile -Command "[IO.File]::WriteAllBytes(\\"$env:TEMP\\duallink-node.mjs\\", [Convert]::FromBase64String('${NODE_SCRIPT_BASE64}'))"`,
    'if errorlevel 1 (',
    '  echo [!] Failed to extract bridge script.',
    '  pause',
    '  exit /b 1',
    ')',
    `node "%TEMP%\\duallink-node.mjs" ${cliArgs}`,
    'pause',
    '',
  ].join('\r\n');
}
