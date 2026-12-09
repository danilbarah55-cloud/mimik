export const STANDALONE_NODE_SCRIPT = `#!/usr/bin/env node
// DualLink Local Node.js Bridge (Zero dependencies, Node 18+)
// Supports Shared-Session 1-to-2 Multiplexing (ReallyWorld anti-kick bypass)
// Opens ports 25565 (Client A), 25566 (Client B), and 25569 (Local Live Control API)

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import readline from 'node:readline';
import zlib from 'node:zlib';

process.on('uncaughtException', (err) => {
  console.error('[!] Recovered error:', err?.message ?? err);
});
process.on('unhandledRejection', (err) => {
  console.error('[!] Recovered promise error:', err?.message ?? err);
});

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}
function hasFlag(name) {
  return args.includes(name);
}

const SYNC_URL = getArg('--sync', '');
const ROOM = getArg('--room', 'default');
const CONTROL_PORT = Number.parseInt(getArg('--control-port', '25569'), 10);
let lastDetectedPlayer = null;

const MC_PROTOCOL_MAP = {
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

// Verified S2C / C2S Play & Config packet IDs across Java Edition 1.8.9 - 1.21.11
const PROTO_SPECS = {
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

function getProtoSpec(proto) {
  const n = Number(proto) || 765;
  if (PROTO_SPECS[n]) return PROTO_SPECS[n];
  const keys = Object.keys(PROTO_SPECS).map(Number).sort((a, b) => a - b);
  let chosen = keys[0];
  for (const k of keys) {
    if (k <= n) chosen = k;
  }
  return PROTO_SPECS[chosen];
}

const proxyA = getArg('--proxy-a', '');
const proxyB = getArg('--proxy-b', '');
const overrideNickFlag = hasFlag('--override-nick');

const config = {
  activeClient: 'CLIENT A',
  controlLock: !hasFlag('--no-lock'),
  sharedSession: !hasFlag('--no-shared'),
  nodeA: {
    listenPort: Number.parseInt(getArg('--port-a', '25565'), 10),
    targetServer: getArg('--target', 'mc.reallyworld.ru:25565'),
    mcVersion: getArg('--mc-version', 'auto'),
    nickname: getArg('--nick', ''),
    overrideNickname: overrideNickFlag,
    useProxy: Boolean(proxyA),
    upstream: proxyA || '127.0.0.1:9050',
  },
  nodeB: {
    listenPort: Number.parseInt(getArg('--port-b', '25566'), 10),
    targetServer: getArg('--target-b', getArg('--target', 'mc.reallyworld.ru:25565')),
    mcVersion: getArg('--mc-version', 'auto'),
    nickname: getArg('--nick-b', getArg('--nick', '')),
    overrideNickname: overrideNickFlag,
    useProxy: Boolean(proxyB),
    upstream: proxyB || '127.0.0.1:9050',
  },
};

const runtimeStats = {
  A: { activeConnections: 0, totalConnections: 0, bytesIn: 0, bytesOut: 0, lastError: null, startedAt: Date.now() },
  B: { activeConnections: 0, totalConnections: 0, bytesIn: 0, bytesOut: 0, lastError: null, startedAt: Date.now() },
};

const localLogs = [];
let nextLocalLogId = 1;
const sseClients = new Set();
let stateVersion = 1;

function detectNetworkIps() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    const low = name.toLowerCase();
    for (const info of nets[name] ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      if (ip.startsWith('169.254.')) continue;
      let score = 50;
      if (low.includes('radmin') || ip.startsWith('26.')) score = 100;
      else if (low.includes('zerotier') || low.includes('tailscale') || ip.startsWith('100.')) score = 95;
      else if (ip.startsWith('192.168.')) score = 90;
      else if (ip.startsWith('10.')) score = 85;
      else if (/^172\\.(1[6-9]|2\\d|3[01])\\./.test(ip)) score = 70;
      if (low.includes('vethernet') || low.includes('wsl') || low.includes('hyper-v') || low.includes('docker') || low.includes('vmware') || low.includes('virtualbox')) {
        score -= 60;
      }
      candidates.push({ name, ip, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const unique = [];
  const seen = new Set();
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
      modeLabel: 'MC -> ' + config.nodeA.targetServer,
      status: 'running',
      ...runtimeStats.A,
    },
    nodeB: {
      id: 'B',
      label: 'Профиль B',
      mode: 'mc-bridge',
      ...config.nodeB,
      modeLabel: 'MC -> ' + config.nodeB.targetServer,
      status: 'running',
      ...runtimeStats.B,
    },
    logs: localLogs.slice(-80),
    diagnostics: [],
  };
}

let broadcastTimer = null;
function broadcastLocal() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const payload = \`data: \${JSON.stringify(getLocalSnapshot())}\\n\\n\`;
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

function logEvent(source, level, message) {
  console.log(message);
  const d = new Date();
  const ts = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  localLogs.push({ id: nextLocalLogId++, timestamp: ts, source, level, message });
  if (localLogs.length > 150) localLogs.shift();
  broadcastLocal();
}

function parseHostPort(raw, defaultPort = 25565) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) throw new Error('Empty address');
  const idx = cleaned.lastIndexOf(':');
  if (idx !== -1 && !cleaned.startsWith('[')) {
    const host = cleaned.slice(0, idx).trim();
    const port = Number.parseInt(cleaned.slice(idx + 1).trim(), 10);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(\`Invalid host:port: \${cleaned}\`);
    }
    return { host, port };
  }
  return { host: cleaned, port: defaultPort };
}

function writeVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buf, offset) {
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

function encodeMcFrame(id, payload, threshold) {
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

function decodeMcFrame(body, threshold) {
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

function buildLoginDisconnectPacket(text, threshold) {
  const json = JSON.stringify({ text });
  const strBuf = Buffer.from(json, 'utf-8');
  const payload = Buffer.concat([writeVarInt(strBuf.length), strBuf]);
  return encodeMcFrame(0x00, payload, threshold);
}

function buildPositionFrame(proto, posPacketId, pos, teleportId, threshold) {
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

function offlineUuid(nick) {
  const hash = crypto.createHash('md5').update(\`OfflinePlayer:\${nick}\`, 'utf-8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash;
}

function rewriteMcHandshakeAndLogin(firstChunk, targetHost, targetPort, overrideNick, overrideProtocol) {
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
    const nulIdx = origHost.indexOf('\\0');
    const hostSuffix = nulIdx !== -1 ? origHost.slice(nulIdx) : '';

    const effectiveProto = proto.value > 0 ? proto.value : (Number.isInteger(overrideProtocol) ? overrideProtocol : proto.value);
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
    let playerName = null;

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

function createPacketFilterSession(proto) {
  let state = 'login';
  let compressionThreshold = -1;
  let encrypted = false;
  let s2cBuf = Buffer.alloc(0);
  let c2sBuf = Buffer.alloc(0);
  const spec = getProtoSpec(proto);
  const keepAliveTokens = [];
  const pingTokens = [];

  const pushToken = (arr, hex) => {
    arr.push(hex);
    if (arr.length > 24) arr.shift();
  };

  const inspectServerChunk = (chunk) => {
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
          } else if (pkt.id === 0x02) {
            if (!spec.hasConfig) state = 'play';
          }
        } else if (state === 'play') {
          if (pkt.id === spec.s2c.start_configuration) {
            // Wait for client configuration_acknowledged
          } else if (pkt.payload.length === 8) {
            pushToken(keepAliveTokens, pkt.payload.toString('hex'));
          } else if (pkt.payload.length === 4) {
            pushToken(pingTokens, pkt.payload.toString('hex'));
          }
        }
      } catch {}
    }
  };

  const filterClientChunk = (chunk, isControllerFn) => {
    if (encrypted) return chunk;
    c2sBuf = Buffer.concat([c2sBuf, chunk]);
    const out = [];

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
            if (pkt.id === 0x03 && spec.hasConfig) {
              state = 'config';
            }
          } else if (state === 'config') {
            if (pkt.id === spec.cfgFinish && pkt.payload.length === 0) {
              state = 'play';
            }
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

      if (allow) {
        out.push(rawPacket);
      }
    }

    return out.length > 0 ? Buffer.concat(out) : null;
  };

  return { inspectServerChunk, filterClientChunk };
}

class SocketReader {
  constructor(sock) {
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.ended = false;
    this.err = null;
    this.waiters = [];
    this.onData = (c) => {
      this.buf = Buffer.concat([this.buf, c]);
      this.wake();
    };
    this.onEnd = () => {
      this.ended = true;
      this.wake();
    };
    this.onErr = (e) => {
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
  async readExact(n, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (this.buf.length < n) {
      if (this.err) throw this.err;
      if (this.ended) throw new Error('EOF');
      const rem = deadline - Date.now();
      if (rem <= 0) throw new Error('Timeout');
      await new Promise((resolve, reject) => {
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
  takeRemaining() {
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

async function socks5Connect(upHost, upPort, targetHost, targetPort) {
  const up = await new Promise((resolve, reject) => {
    const s = net.createConnection({ host: upHost, port: upPort });
    let settled = false;
    const t = setTimeout(() => {
      if (!settled) {
        settled = true;
        s.destroy();
        reject(new Error(\`Upstream timeout \${upHost}:\${upPort}\`));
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
    if (hdr[0] !== 5 || hdr[1] !== 0) throw new Error(\`SOCKS5 connect status \${hdr[1]}\`);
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

async function openUpstreamSocket(target, upstream) {
  let connectHost = target.host;
  let connectPort = target.port;
  if (!upstream && net.isIP(connectHost) === 0) {
    try {
      const srvRec = await dns.resolveSrv(\`_minecraft._tcp.\${connectHost}\`);
      if (srvRec.length > 0 && srvRec[0].name) {
        connectHost = srvRec[0].name;
        connectPort = srvRec[0].port || 25565;
      }
    } catch {}
  }

  if (!upstream) {
    const sock = await new Promise((resolve, reject) => {
      const s = net.createConnection({ host: connectHost, port: connectPort });
      s.setNoDelay(true);
      let settled = false;
      const t = setTimeout(() => {
        if (!settled) {
          settled = true;
          s.destroy();
          reject(new Error(\`Connect timeout \${target.host}:\${connectPort}\`));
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

// =========================================================================
// Shared-Session Multiplexer (1 Upstream Login -> 2 Synchronized Clients)
// Allows Client A and Client B to share a single player login on ReallyWorld
// =========================================================================
let activeSharedSession = null;
let pendingSharedSessionInit = null;

class SharedUpstreamSession {
  constructor(targetKey, targetServer, proto, remote, remoteLeftover) {
    this.targetKey = targetKey;
    this.targetServer = targetServer;
    this.proto = proto;
    this.spec = getProtoSpec(proto);
    this.remote = remote;
    this.closed = false;
    this.encrypted = false;
    this.phase = 'login';
    this.compressionThreshold = -1;
    this.loginSuccessPayload = null;
    this.configPackets = [];
    this.configFinishPacket = null;
    this.configDone = !this.spec.hasConfig;
    this.joinPacket = null;
    this.setupPackets = [];
    this.respawnPacket = null;
    this.playerInfoPackets = [];
    this.inventoryPackets = [];
    this.healthPacket = null;
    this.heldItemPacket = null;
    this.recentChatPackets = [];
    this.chunks = new Map();
    this.entities = new Map();
    this.lastPos = { x: 0, y: 64, z: 0, yaw: 0, pitch: 0 };
    this.lastMirrorTime = 0;
    this.syntheticTpId = 900000;
    this.answeredKeepAlives = new Set();
    this.answeredPings = new Set();
    this.s2cBuf = Buffer.alloc(0);
    this.clients = new Set();
    this.playWaiters = [];
    this.sentConfigAck = false;
    this.sentPlayFinish = false;
    this.pendingServerChunkBatches = 0;

    remote.on('data', (chunk) => this.handleServerChunk(chunk));
    remote.on('close', () => this.destroy());
    remote.on('error', () => this.destroy());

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
      await new Promise((resolve) => {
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

  writeClient(entry, rawFrame) {
    if (!entry.socket.destroyed && !entry.socket.writableEnded) {
      entry.stat.bytesIn += rawFrame.length;
      entry.socket.write(rawFrame);
    }
  }

  flushPending(list, entry) {
    while (list.length > 0 && !entry.socket.destroyed) {
      const frame = list.shift();
      if (frame) this.writeClient(entry, frame);
    }
  }

  deliverServerFrame(rawFrame, targetPhase) {
    for (const entry of this.clients) {
      if (targetPhase === 'login') {
        if (entry.phase === 'login') {
          this.writeClient(entry, rawFrame);
        }
      } else if (targetPhase === 'config') {
        if (entry.phase === 'config') {
          this.writeClient(entry, rawFrame);
        } else {
          entry.pendingConfigFrames.push(Buffer.from(rawFrame));
        }
      } else if (targetPhase === 'play') {
        if (entry.phase === 'play' && !entry.awaitingConfigAck) {
          this.writeClient(entry, rawFrame);
        } else if (entry.phase === 'config' || entry.awaitingConfigAck) {
          entry.pendingPlayFrames.push(Buffer.from(rawFrame));
        }
      }
    }
  }

  handleServerChunk(chunk) {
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

      let pkt = null;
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
            const key = \`\${cx},\${cz}\`;
            if (this.chunks.has(key)) this.chunks.delete(key);
            this.chunks.set(key, Buffer.from(rawPacket));
            if (this.chunks.size > 700) {
              const oldest = this.chunks.keys().next().value;
              if (oldest !== undefined) this.chunks.delete(oldest);
            }
          } else if (pkt.id === s2c.unload_chunk && pkt.payload.length >= 8) {
            const a = pkt.payload.readInt32BE(0);
            const b = pkt.payload.readInt32BE(4);
            const key = this.spec.unloadReversed ? \`\${b},\${a}\` : \`\${a},\${b}\`;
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
            !(this.proto >= 762 && pkt.id === 0) &&
            this.setupPackets.length < 80
          ) {
            this.setupPackets.push(Buffer.from(rawPacket));
          }
        }
      }

      this.deliverServerFrame(rawPacket, currentPhase);
    }
  }

  updatePosFromS2C(payload) {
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

  mirrorMoveToViewers(sourceEntry, id, payload) {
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

  dedupeKeepAliveOrPing(id, payload, isConfig) {
    const kaId = isConfig ? this.spec.cfgKeepAlive : this.spec.s2c.keep_alive;
    const pingId = isConfig ? this.spec.cfgPing : this.spec.s2c.ping;
    const c2sKaId = isConfig ? this.spec.cfgKeepAlive : this.spec.c2s.keep_alive;
    const c2sPingId = isConfig ? this.spec.cfgPing : this.spec.c2s.pong;

    if (id === c2sKaId && payload.length === 8) {
      const key = payload.toString('hex');
      if (this.answeredKeepAlives.has(key)) return { handled: true, forward: false };
      this.answeredKeepAlives.add(key);
      if (this.answeredKeepAlives.size > 32) {
        this.answeredKeepAlives.delete(this.answeredKeepAlives.values().next().value);
      }
      return { handled: true, forward: true };
    }
    if (c2sPingId !== undefined && id === c2sPingId && payload.length === 4) {
      const key = payload.toString('hex');
      if (this.answeredPings.has(key)) return { handled: true, forward: false };
      this.answeredPings.add(key);
      if (this.answeredPings.size > 64) {
        this.answeredPings.delete(this.answeredPings.values().next().value);
      }
      return { handled: true, forward: true };
    }
    void kaId;
    void pingId;
    return { handled: false, forward: false };
  }

  attachPrimaryClient(socket, clientId, label, stat, bufferedOutbound) {
    const entry = {
      socket,
      clientId,
      label,
      stat,
      phase: 'login',
      awaitingConfigAck: false,
      pendingSyntheticBatches: 0,
      c2sBuf: Buffer.alloc(0),
      pendingConfigFrames: [],
      pendingPlayFrames: [],
    };
    this.clients.add(entry);

    const onData = (chunk) => {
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

  async attachSecondaryClient(socket, clientId, label, stat, initialTail) {
    const entry = {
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
    const onData = (chunk) => {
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
        await new Promise((resolve) => {
          const t = setTimeout(resolve, Math.min(rem, 200));
          entry.waiters.push(() => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      throw new Error('EOF');
    };

    // Wait for Login Start frame BEFORE Set Compression is sent to Client B
    const loginStart = await readNextFrame(5000, -1);
    if (!loginStart) throw new Error('EOF');

    // Wait until the single upstream connection has completed config & entered play
    if (this.phase !== 'play' || !this.joinPacket) {
      await this.waitForPlayReady(15000);
    }
    if (socket.destroyed || this.closed) throw new Error('EOF');
    if (this.encrypted) {
      throw new Error('Server enabled online-mode encryption; cannot share session');
    }

    // Step 1: Set Compression (uncompressed) + Login Success
    if (this.compressionThreshold >= 0) {
      this.writeClient(entry, encodeMcFrame(0x03, writeVarInt(this.compressionThreshold), -1));
    }
    if (this.loginSuccessPayload) {
      this.writeClient(entry, encodeMcFrame(0x02, this.loginSuccessPayload, this.compressionThreshold));
    }

    // Step 2: Configuration state (1.20.2+)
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

    // Step 3: Replay Play world snapshot into Client B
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
        encodeMcFrame(this.spec.s2c.chunk_batch_start, Buffer.alloc(0), this.compressionThreshold)
      );
    }
    for (const ch of this.chunks.values()) this.writeClient(entry, ch);
    if (hasChunkBatch) {
      this.writeClient(
        entry,
        encodeMcFrame(
          this.spec.s2c.chunk_batch_finished,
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
    logEvent('focus', 'success', \`[\${label} · ОБЩАЯ СЕССИЯ] Вошёл в мир (\${this.chunks.size} чанков, 1 сокет на сервере)\`);

    if (entry.c2sBuf.length > 0) {
      const rest = entry.c2sBuf;
      entry.c2sBuf = Buffer.alloc(0);
      this.handleClientData(entry, rest);
    }
    return entry;
  }

  handleClientData(entry, chunk) {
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

      let pkt = null;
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

        if (pkt.id === this.spec.c2s.teleport_confirm) {
          try {
            const tpInfo = readVarInt(pkt.payload, 0);
            if (tpInfo && tpInfo.value >= 900000) continue;
          } catch {}
        }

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

  detachClient(entry) {
    this.clients.delete(entry);
    if (this.clients.size === 0) {
      this.destroy();
      return;
    }
    const survivor = this.clients.values().next().value;
    if (survivor && config.activeClient !== survivor.clientId) {
      config.activeClient = survivor.clientId;
      stateVersion += 1;
      logEvent('focus', 'info', \`[>] \${entry.label} отключился — управление передано \${survivor.clientId}\`);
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

function startBridge(clientId, label, statKey, getProfile) {
  const prof = getProfile();
  const stat = runtimeStats[statKey];
  const srv = net.createServer(async (client) => {
    let remote = null;
    client.setNoDelay(true);
    const pendingChunks = [];
    let pendingBytes = 0;
    let closed = false;
    let counted = false;
    let firstFrameWake = null;

    const onPendingData = (chunk) => {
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

      await new Promise((resolve, reject) => {
        let settled = false;
        let waitMoreTimer = null;
        const finish = (err) => {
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
                if (!waitMoreTimer) {
                  waitMoreTimer = setTimeout(() => finish(), 250);
                }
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

      // Peek nextState before opening upstream (while onPendingData continues buffering any trailing Login Start!)
      const prePeek = rewriteMcHandshakeAndLogin(Buffer.concat(pendingChunks), target.host, target.port, nickToUse, protoToUse);
      const targetKey = \`\${target.host.toLowerCase()}:\${target.port}\`;

      // Shared-Session Multiplexer Mode (bypasses ReallyWorld 2-client / same-player block)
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
            throw new Error('Server enabled online-mode encryption; cannot share session');
          }
          if (prePeek.proto && existing.proto && prePeek.proto !== existing.proto) {
            const msg = \`MIMIC: выберите одинаковую версию Minecraft на обоих клиентах (\${prePeek.proto} != \${existing.proto})\`;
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

        let resolvePendingInit;
        let rejectPendingInit;
        const initPromise = new Promise((res, rej) => {
          resolvePendingInit = res;
          rejectPendingInit = rej;
        });
        pendingSharedSessionInit = { key: targetKey, promise: initPromise };

        try {
          // Open the single shared upstream connection WHILE onPendingData keeps buffering client packets!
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

          const session = new SharedUpstreamSession(targetKey, current.targetServer, patched.proto, opened.socket, opened.leftover);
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
            \`[\${label} · \${role} · SHARED] \${patched.playerName || 'Player'} -> \${target.host}:\${target.port}\`
          );
          session.attachPrimaryClient(client, clientId, label, stat, patched.buf);
          return;
        } catch (err) {
          rejectPendingInit(err);
          throw err;
        } finally {
          if (pendingSharedSessionInit && pendingSharedSessionInit.promise === initPromise) {
            pendingSharedSessionInit = null;
          }
        }
      }

      // Standard direct / Status ping / non-shared proxy mode (keep onPendingData attached during openUpstreamSocket!)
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
          \`[\${label} · \${role}] \${patched.playerName || 'Player'} -> \${target.host}:\${target.port}\`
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
        client.on('data', (chunk) => {
          const forward = session.filterClientChunk(chunk, isControllerFn);
          if (forward && forward.length > 0 && remote && !remote.destroyed) {
            stat.bytesOut += forward.length;
            remote.write(forward);
          }
        });
        remote.on('data', (chunk) => {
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
        client.on('data', (chunk) => {
          stat.bytesOut += chunk.length;
        });
        remote.on('data', (chunk) => {
          stat.bytesIn += chunk.length;
        });
        client.pipe(remote);
        remote.pipe(client);
      }
    } catch (err) {
      if (err?.message !== 'EOF') {
        stat.lastError = err?.message ?? String(err);
        logEvent(statKey === 'A' ? 'node-a' : 'node-b', 'warn', \`[\${label}] \${stat.lastError}\`);
      }
      closeBoth();
    }
  });

  srv.on('error', (err) => {
    if (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL') {
      srv.listen(prof.listenPort, '0.0.0.0', () => {
        console.log(\`[+] \${label}: 0.0.0.0:\${prof.listenPort} -> \${prof.targetServer}\`);
      });
      return;
    }
    stat.lastError = err.message;
    if (err.code === 'EADDRINUSE') {
      console.error(\`[\${label}] Порт \${prof.listenPort} уже занят другим процессом DualLink! Закройте старое окно Терминала или выполните: killall node\`);
    } else {
      console.error(\`[\${label}] Cannot bind port \${prof.listenPort}: \${err.message}\`);
    }
  });

  srv.listen({ port: prof.listenPort, ipv6Only: false }, () => {
    console.log(\`[+] \${label}: 0.0.0.0:\${prof.listenPort} -> \${prof.targetServer}\`);
  });

  return srv;
}

// Local control + sync HTTP/SSE server for instant browser <-> MacBook/PC synchronization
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

    const url = new URL(req.url || '/', \`http://127.0.0.1:\${CONTROL_PORT}\`);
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
      res.write(\`data: \${JSON.stringify(getLocalSnapshot())}\\n\\n\`);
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
            const next =
              data.client === 'CLIENT A' || data.client === 'CLIENT B'
                ? data.client
                : config.activeClient === 'CLIENT A'
                ? 'CLIENT B'
                : 'CLIENT A';
            config.activeClient = next;
            if (typeof data.controlLock === 'boolean') config.controlLock = data.controlLock;
            if (typeof data.sharedSession === 'boolean') config.sharedSession = data.sharedSession;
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
            logEvent('focus', 'info', \`[>] Control -> \${config.activeClient}\`);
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
          res.end(JSON.stringify({ error: err?.message || 'Bad request' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  srv.on('error', () => {});
  srv.listen(CONTROL_PORT, '0.0.0.0', () => {
    console.log(\`[*] Local sync API: http://127.0.0.1:\${CONTROL_PORT} (LAN: http://\${lanIp}:\${CONTROL_PORT})\`);
  });
}

console.log('MIMIC Node.js Bridge (запуск только на ПК управляющего)');
console.log(\`Client A (этот ПК) : 127.0.0.1:\${config.nodeA.listenPort}\`);
console.log(\`Client B (2-й ПК)   : \${lanIp}:\${config.nodeB.listenPort} (без запуска скрипта на 2-м ПК; для 1 ПК: 127.0.0.1:\${config.nodeB.listenPort})\`);
console.log(\`Target Server       : \${config.nodeA.targetServer} (shared-session: \${config.sharedSession})\`);
console.log(\`Active Client       : \${config.activeClient} (Press Enter in Terminal to switch)\`);

startBridge('CLIENT A', 'Client A', 'A', () => config.nodeA);
startBridge('CLIENT B', 'Client B', 'B', () => config.nodeB);
startControlServer();

if (SYNC_URL) {
  const base = SYNC_URL.replace(/\\/$/, '');
  let lastTarget = config.nodeA.targetServer;
  let syncPaused = false;

  const poll = async () => {
    if (syncPaused) return;
    try {
      const res = await fetch(\`\${base}/api/state?room=\${encodeURIComponent(ROOM)}\`, { redirect: 'manual' });
      const ct = res.headers.get('content-type') || '';
      if (
        res.status === 401 ||
        res.status === 403 ||
        (res.status >= 300 && res.status < 400) ||
        (res.ok && !ct.includes('application/json'))
      ) {
        syncPaused = true;
        console.log('[*] Cloud URL requires browser login; using direct local sync on 127.0.0.1:' + CONTROL_PORT);
        return;
      }
      if (res.ok) {
        const remote = await res.json();
        config.activeClient = remote.activeClient;
        if (typeof remote.controlLock === 'boolean') config.controlLock = remote.controlLock;
        if (typeof remote.sharedSession === 'boolean') config.sharedSession = remote.sharedSession;
        config.nodeA.targetServer = remote.nodeA.targetServer;
        config.nodeA.mcVersion = remote.nodeA.mcVersion || 'auto';
        config.nodeA.nickname = remote.nodeA.nickname || '';
        config.nodeA.overrideNickname = Boolean(remote.nodeA.overrideNickname);
        config.nodeA.useProxy = remote.nodeA.useProxy;
        config.nodeA.upstream = remote.nodeA.upstream;
        config.nodeB.targetServer = remote.nodeB.targetServer;
        config.nodeB.mcVersion = remote.nodeB.mcVersion || 'auto';
        config.nodeB.nickname = remote.nodeB.nickname || '';
        config.nodeB.overrideNickname = Boolean(remote.nodeB.overrideNickname);
        config.nodeB.useProxy = remote.nodeB.useProxy;
        config.nodeB.upstream = remote.nodeB.upstream;
        stateVersion = Math.max(stateVersion + 1, remote.version || stateVersion);
        if (lastTarget !== remote.nodeA.targetServer) {
          lastTarget = remote.nodeA.targetServer;
          console.log(\`[*] Synced target -> \${lastTarget}\`);
        }
        broadcastLocal();
      }
    } catch {}
  };

  const sendHeartbeat = async () => {
    if (syncPaused) return;
    try {
      await fetch(\`\${base}/api/agent/heartbeat?room=\${encodeURIComponent(ROOM)}\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        body: JSON.stringify({
          room: ROOM,
          hostname: os.hostname(),
          lanIp,
          lastPlayer: lastDetectedPlayer,
        }),
      });
    } catch {}
  };

  void poll();
  void sendHeartbeat();
  setInterval(poll, 1500);
  setInterval(sendHeartbeat, 3000);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on('line', async () => {
  config.activeClient = config.activeClient === 'CLIENT A' ? 'CLIENT B' : 'CLIENT A';
  stateVersion += 1;
  logEvent('focus', 'info', \`[>] Control -> \${config.activeClient}\`);
  if (SYNC_URL) {
    try {
      const base = SYNC_URL.replace(/\\/$/, '');
      await fetch(\`\${base}/api/focus?room=\${encodeURIComponent(ROOM)}\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        body: JSON.stringify({ client: config.activeClient, controlLock: config.controlLock, sharedSession: config.sharedSession }),
      });
    } catch {}
  }
});
`;
