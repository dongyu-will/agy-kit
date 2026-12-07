/**
 * Shared local conversation ID, protobuf wire-decoding, and model label utilities
 * used by Agy Kit analyzers and bridges.
 */

import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CONVERSATION_ID_RE = /^[A-Za-z0-9._-]{4,128}$/;

export const MODEL_IDS = Object.freeze({
  246: 'gemini-2.5-pro',
  312: 'gemini-2.5-flash',
  313: 'gemini-2.5-flash-thinking',
  329: 'gemini-2.5-flash-thinking',
  330: 'gemini-2.5-flash-lite',
  281: 'claude-sonnet-4',
  282: 'claude-sonnet-4',
  290: 'claude-opus-4',
  291: 'claude-opus-4',
  333: 'claude-sonnet-4-5',
  334: 'claude-sonnet-4-5',
  340: 'claude-haiku-4-5',
  341: 'claude-haiku-4-5',
  342: 'gpt-oss-120b-medium',
  1016: 'gemini-3.1-pro',
  1018: 'gemini-3-flash-preview',
  1020: 'gemini-3.5-flash-medium',
  1021: 'gemini-3.1-flash-image',
  1026: 'claude-opus-4-6',
  1035: 'claude-sonnet-4-6',
  1036: 'gemini-3.1-pro',
  1037: 'gemini-3.1-pro',
  1047: 'gemini-3-flash-preview',
  1050: 'gemini-3.1-flash-lite',
  1071: 'gemini-3.6-flash-high',
  1072: 'gemini-3.6-flash-medium',
  1073: 'gemini-3.6-flash-low',
  1084: 'gemini-3-flash-preview',
  1132: 'gemini-3.5-flash-high',
  1133: 'gemini-3.5-flash-high',
  1187: 'gemini-3.5-flash-extra-low',
  1196: 'gemini-3.6-flash',
  1266: 'gemini-3.6-flash',
  1298: 'gemini-3.7-flash-high',
  1299: 'gemini-3.7-flash-medium',
  1300: 'gemini-3.7-flash-low',
  1301: 'gemini-3.7-flash-tiered',
  1318: 'gemini-3.8-flash-high',
  1319: 'gemini-3.8-flash-medium',
  1320: 'gemini-3.8-flash-low',
  1322: 'gemini-3.8-flash-tiered',
  1400: 'claude-opus-5-5-low',
  1401: 'claude-opus-5-5-medium',
  1402: 'claude-opus-5-5-high',
  1403: 'claude-sonnet-5-5-low',
  1404: 'claude-sonnet-5-5-medium',
  1405: 'claude-sonnet-5-5-high',
  1417: 'gemini-4-argon-high',
  1418: 'gemini-4-argon-medium',
  1419: 'gemini-4-argon-low',
  1427: 'gemini-4-carbon-high',
  1437: 'gemini-4-carbon-medium',
  1438: 'gemini-4-carbon-low',
  1525: 'gemini-4-hydrogen-high',
  1526: 'gemini-4-hydrogen-medium',
  1527: 'gemini-4-hydrogen-low',
  1528: 'gemini-4-hydrogen-xhigh',
  1530: 'gemini-4-hydrogen-high',
  1532: 'gemini-4-neon-high',
  1667: 'gemini-pro-orchestrator',
  1669: 'gemini-flash-worker-agy',
  1681: 'gemini-pro-orchestrator-argon'
});

function isValidConversationId(id) {
  return typeof id === 'string' && CONVERSATION_ID_RE.test(id) && !id.includes('..');
}

function statOf(filePath) {
  try {
    const s = statSync(filePath);
    return { mtime: s.mtimeMs, size: s.size, isFile: s.isFile(), isDir: s.isDirectory() };
  } catch {
    return { mtime: 0, size: -1, isFile: false, isDir: false };
  }
}

function safeReaddirWithTypes(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Bounded, linear-time protobuf wire decoder (varint, fixed32/64, length-delimited).
 * Never throws on malformed or truncated buffers; stops cleanly on bounds violation.
 */
export function decodeProtoFields(bytes) {
  const result = new Map();
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return result;
  let offset = 0;

  const readVarint = () => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (offset >= bytes.length) return null;
      const byte = bytes[offset++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) {
        return value > BigInt(Number.MAX_SAFE_INTEGER) ? value : Number(value);
      }
    }
    return null;
  };

  while (offset < bytes.length) {
    const tag = readVarint();
    if (tag === null || typeof tag !== 'number') break;
    const fieldNumber = Math.floor(tag / 8);
    const wire = tag % 8;
    if (fieldNumber <= 0) break;

    if (wire === 0) {
      const v = readVarint();
      if (v === null) break;
      let arr = result.get(fieldNumber);
      if (!arr) {
        arr = [];
        result.set(fieldNumber, arr);
      }
      arr.push(v);
    } else if (wire === 1 || wire === 5 || wire === 2) {
      const length = wire === 2 ? readVarint() : wire === 1 ? 8 : 4;
      if (length === null || typeof length !== 'number' || length < 0 || length > bytes.length - offset) break;
      const slice = bytes.subarray(offset, offset + length);
      offset += length;
      if (wire === 2) {
        let arr = result.get(fieldNumber);
        if (!arr) {
          arr = [];
          result.set(fieldNumber, arr);
        }
        arr.push(slice);
      }
    } else {
      break;
    }
  }
  return result;
}

/**
 * Normalize model slugs from transcript or protobuf metadata into canonical kebab-case form.
 */
export function normalizeModelSlug(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  let s = rawName
    .trim()
    .toLowerCase()
    .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
    .replace(/\s+/g, '-');
  if (s.startsWith('claude-')) {
    s = s
      .replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, 'claude-$2-$1')
      .replaceAll('.', '-');
  }
  return s;
}

/**
 * Format a canonical model slug into a concise human-readable label.
 */
export function formatModelLabel(slug) {
  const id = normalizeModelSlug(slug);
  if (!id) return 'Default model';
  if (id === 'gemini-pro-orchestrator') return 'Orchestrator (Carbon)';
  if (id === 'gemini-pro-orchestrator-argon') return 'Orchestrator (Argon)';
  if (id === 'gemini-flash-worker-agy') return 'Gemini Flash Worker';
  const effortMatch = id.match(/^(.*?)-(extra-low|low|medium|high|xhigh|tiered)$/);
  const base = effortMatch ? effortMatch[1] : id;
  const effort = effortMatch ? effortMatch[2].replace('-', ' ') : '';
  const claudeMatch = base.match(/^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d+))?$/);
  let label;
  if (claudeMatch) {
    const tier = claudeMatch[1].replace(/^./, c => c.toUpperCase());
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    label = `Claude ${tier} ${ver}`;
  } else if (base.startsWith('gpt-oss-')) {
    label = base.replace(/^gpt-oss-/, 'GPT-OSS ').toUpperCase();
  } else {
    label = base
      .split('-')
      .map(part => (/^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
      .join(' ');
  }
  if (!effort) return label;
  const effTitle = effort.replace(/\b\w/g, c => c.toUpperCase());
  return `${label} (${effTitle})`;
}

/**
 * Scan `<appDataDir>/brain/` for the most recently updated conversation transcript.
 */
export function findLatestConversationId({
  appDataDir,
  home = homedir(),
  env = process.env
} = {}) {
  const resolvedAppData = appDataDir || env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
  const brainRoot = join(resolvedAppData, 'brain');
  let bestId = '';
  let bestMtime = -1;

  for (const entry of safeReaddirWithTypes(brainRoot)) {
    if (!entry.isDirectory()) continue;
    const cid = entry.name;
    if (!isValidConversationId(cid)) continue;
    const logsDir = join(brainRoot, cid, '.system_generated', 'logs');
    const fullStat = statOf(join(logsDir, 'transcript_full.jsonl'));
    const compactStat = statOf(join(logsDir, 'transcript.jsonl'));
    const mtime = Math.max(
      fullStat.isFile ? fullStat.mtime : -1,
      compactStat.isFile ? compactStat.mtime : -1
    );
    if (mtime > bestMtime) {
      bestMtime = mtime;
      bestId = cid;
    }
  }
  return bestId;
}
