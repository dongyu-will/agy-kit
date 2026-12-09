/**
 * Local read-only Antigravity runtime speed & latency analyzer for Agy Kit.
 *
 * Parses per-conversation SQLite databases (`<appDataDir>/conversations/<cid>.db`)
 * and falls back to `transcript.jsonl` to compute TTFT, stream throughput (tok/s),
 * end-to-end step latency (median / P90), local tool execution time, and API
 * error / retry counts with incremental caching and zero LLM overhead.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CONVERSATION_ID_RE,
  MODEL_IDS,
  decodeProtoFields,
  formatModelLabel,
  normalizeModelSlug
} from './conversation-utils.mjs';
import { defaultDataDir } from './settings.mjs';

const MAX_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
const MAX_LINE_JSON_BYTES = 2 * 1024 * 1024;
const MAX_REASONABLE_STEP_MS = 30 * 60 * 1000;
const MAX_TRANSCRIPT_STEP_MS = 10 * 60 * 1000;
const REFRESH_TTL_MS = 5000;
const CACHE_VERSION = 1;

const textDecoder = new TextDecoder('utf-8', { fatal: false });

function getAppDataDir({ home = homedir(), env = process.env } = {}) {
  return env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
}

function statOf(filePath) {
  try {
    const st = statSync(filePath);
    return {
      exists: true,
      isFile: st.isFile(),
      isDir: st.isDirectory(),
      mtimeMs: Number(st.mtimeMs || 0),
      size: Number(st.size || 0)
    };
  } catch {
    return { exists: false, isFile: false, isDir: false, mtimeMs: 0, size: 0 };
  }
}

function atomicWriteJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmpPath, filePath);
}

function decodeProtoText(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return '';
  try {
    return textDecoder.decode(bytes).trim();
  } catch {
    return '';
  }
}

function decodeTimestampMs(metaMap, fieldNumber) {
  const bytes = metaMap.get(fieldNumber)?.[0];
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return 0;
  const ts = decodeProtoFields(bytes);
  const sec = ts.get(1)?.[0];
  const ns = ts.get(2)?.[0];
  const secNum = typeof sec === 'number' && Number.isFinite(sec) ? sec : 0;
  const nsNum = typeof ns === 'number' && Number.isFinite(ns) ? ns : 0;
  if (secNum <= 0) return 0;
  return Math.round(secNum * 1000 + nsNum / 1e6);
}

function decodeDurationMs(msgMap, fieldNumber) {
  const bytes = msgMap.get(fieldNumber)?.[0];
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return null;
  const dur = decodeProtoFields(bytes);
  const sec = dur.get(1)?.[0];
  const ns = dur.get(2)?.[0];
  const secNum = typeof sec === 'number' && Number.isFinite(sec) ? sec : 0;
  const nsNum = typeof ns === 'number' && Number.isFinite(ns) ? ns : 0;
  const ms = Math.round(secNum * 1000 + nsNum / 1e6);
  return ms >= 0 ? ms : null;
}

function cleanErrorMessage(raw) {
  const txt = String(raw || '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!txt) return 'API 请求异常';
  return txt.length > 180 ? `${txt.slice(0, 177)}...` : txt;
}

const SERVER_ERROR_RE = /\b(?:503|429|500|502|504)\b|UNAVAILABLE|No capacity|RESOURCE_EXHAUSTED|overloaded|rate[\s_-]*limit|quota|\bINTERNAL\b/i;
const NETWORK_ERROR_RE = /\bEOF(?![a-zA-Z_])|unexpected EOF|TLS handshake|connection reset|broken pipe|read tcp|write tcp|dial tcp|i\/o timeout|198\.18\.|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|context deadline exceeded|client\.timeout|\bproxy\b/i;

/**
 * Classify an API error message into network disconnect, server capacity/busy, or other.
 */
export function classifySpeedError(message) {
  const txt = String(message || '');
  const withoutUrls = txt.replace(/\bhttps?:\/\/[^\s"'<>]+/gi, ' ');
  if (SERVER_ERROR_RE.test(withoutUrls)) {
    return { category: 'server', label: '服务端繁忙' };
  }
  if (NETWORK_ERROR_RE.test(txt)) {
    return { category: 'network', label: '链路断连' };
  }
  return { category: 'other', label: '其他异常' };
}

function countErrorBreakdown(errors = []) {
  const counts = { network: 0, server: 0, other: 0 };
  for (const e of errors) {
    const { category } = classifySpeedError(e?.message);
    counts[category] = (counts[category] || 0) + 1;
  }
  return counts;
}

function extractPrintableText(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return '';
  const decoded = textDecoder.decode(bytes);
  // Extract longest meaningful ASCII/UTF-8 error phrase if raw protobuf bytes surround it
  const cleaned = decoded.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned;
}

function extractDbErrorMessage(errPayloadBytes, errorDetailsBytes) {
  if (errPayloadBytes instanceof Uint8Array && errPayloadBytes.length > 0) {
    try {
      const sp = decodeProtoFields(errPayloadBytes);
      const errWrapBytes = sp.get(24)?.[0];
      if (errWrapBytes instanceof Uint8Array && errWrapBytes.length > 0) {
        const errWrap = decodeProtoFields(errWrapBytes);
        const innerBytes = errWrap.get(3)?.[0] || errWrap.get(1)?.[0];
        if (innerBytes instanceof Uint8Array && innerBytes.length > 0) {
          const nested = decodeProtoFields(innerBytes);
          const nestedText = decodeProtoText(nested.get(1)?.[0]);
          if (nestedText && nestedText.length >= 4) {
            return cleanErrorMessage(nestedText);
          }
          const printable = extractPrintableText(innerBytes);
          if (printable) {
            return cleanErrorMessage(printable);
          }
        }
      }
    } catch {}
  }
  if (errorDetailsBytes instanceof Uint8Array && errorDetailsBytes.length > 0) {
    const printable = extractPrintableText(errorDetailsBytes);
    if (printable) return cleanErrorMessage(printable);
  }
  return 'API 请求异常';
}

function resolveModelEntry(modelKeyRaw, labelRaw, modelId = 0) {
  const fromLabel = normalizeModelSlug(labelRaw || '');
  const fromSlug = normalizeModelSlug(modelKeyRaw || '');
  const fromId = modelId > 0 && MODEL_IDS[modelId] ? normalizeModelSlug(MODEL_IDS[modelId]) : '';
  const canonicalKey = fromLabel || fromSlug || fromId || 'unknown';
  const displayLabel = labelRaw && String(labelRaw).trim()
    ? String(labelRaw).trim()
    : (canonicalKey === 'unknown' ? '未知模型' : formatModelLabel(canonicalKey));
  return `${canonicalKey}|${displayLabel}`;
}

function parseModelEntry(entryStr) {
  const idx = String(entryStr || '').indexOf('|');
  if (idx < 0) return { modelKey: 'unknown', modelLabel: '未知模型' };
  return {
    modelKey: entryStr.slice(0, idx) || 'unknown',
    modelLabel: entryStr.slice(idx + 1) || '未知模型'
  };
}

/**
 * Format duration in milliseconds into compact readable string.
 */
export function formatSpeedDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n === 0) return '0s';
  if (n < 1000) return `${Math.round(n)}ms`;
  const sec = n / 1000;
  if (sec < 60) return `${sec.toFixed(1).replace(/\.0$/, '')}s`;
  const mins = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

/**
 * Format throughput in tokens per second.
 */
export function formatSpeedTps(tps) {
  const n = Number(tps);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n.toFixed(1)} tok/s`;
}

export const HIGH_CONTEXT_PROMPT_TOKENS = 200000;
export const CRITICAL_CONTEXT_PROMPT_TOKENS = 300000;

/**
 * Format prompt context token counts concisely (e.g. 245k, 1.3M).
 */
export function formatContextTokens(tokens) {
  const n = Number(tokens);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return `${Math.round(n)}`;
}

function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.floor((sortedAsc.length - 1) * p)));
  return sortedAsc[idx];
}

function median(sortedAsc) {
  if (!sortedAsc.length) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) return sortedAsc[mid];
  return (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

/**
 * Extract per-step timing, throughput, tool duration, and errors from an Antigravity SQLite DB.
 */
export function extractConversationSpeedFromDb(dbPath) {
  if (!dbPath || !existsSync(dbPath)) return null;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
    );
    if (!tables.has('steps')) return null;

    const genModelById = new Map();
    const genMetaRows = [];
    if (tables.has('gen_metadata')) {
      for (const row of db.prepare('SELECT data FROM gen_metadata').all()) {
        if (!(row?.data instanceof Uint8Array)) continue;
        try {
          const root = decodeProtoFields(row.data);
          const innerBytes = root.get(1)?.[0];
          if (!(innerBytes instanceof Uint8Array)) continue;
          const inner = decodeProtoFields(innerBytes);
          const modelId = Number(inner.get(3)?.[0] || 0);
          const slug = decodeProtoText(inner.get(19)?.[0]);
          const label = decodeProtoText(inner.get(21)?.[0]);
          const ttftMs = decodeDurationMs(inner, 11);
          const streamMs = decodeDurationMs(inner, 12);
          genMetaRows.push({ modelId, slug, label, ttftMs, streamMs });
          if (modelId > 0 && !genModelById.has(modelId) && (slug || label)) {
            genModelById.set(modelId, { slug, label });
          }
        } catch {}
      }
    }

    const models = [];
    const modelIndexMap = new Map();
    const internModel = entry => {
      let idx = modelIndexMap.get(entry);
      if (idx === undefined) {
        idx = models.length;
        models.push(entry);
        modelIndexMap.set(entry, idx);
      }
      return idx;
    };

    const llm = [];
    const tools = [];
    const errors = [];
    let minAt = 0;
    let maxAt = 0;
    let gmCursor = 0;

    const trackAt = at => {
      if (!at) return;
      if (!minAt || at < minAt) minAt = at;
      if (at > maxAt) maxAt = at;
    };

    const rows = db.prepare(
      'SELECT idx, step_type, status, metadata, CASE WHEN step_type = 17 THEN step_payload ELSE NULL END AS err_payload, CASE WHEN step_type = 17 THEN error_details ELSE NULL END AS err_details FROM steps ORDER BY idx'
    ).all();

    for (const row of rows) {
      const stepType = Number(row.step_type || 0);
      if (stepType !== 15 && stepType !== 132 && stepType !== 17) continue;
      if (!(row.metadata instanceof Uint8Array)) continue;

      const meta = decodeProtoFields(row.metadata);
      const createdMs = decodeTimestampMs(meta, 1);
      const firstTokenMs = decodeTimestampMs(meta, 6);
      const genDoneMs = decodeTimestampMs(meta, 7);
      const completedMs = decodeTimestampMs(meta, 8);

      if (stepType === 15) {
        const endMs = genDoneMs || completedMs;
        if (createdMs <= 0 || endMs <= createdMs) continue;
        const totalMs = endMs - createdMs;
        if (totalMs > MAX_REASONABLE_STEP_MS) continue;

        let ttftMs = -1;
        let streamMs = -1;
        if (firstTokenMs > 0 && firstTokenMs >= createdMs && firstTokenMs <= endMs) {
          ttftMs = firstTokenMs - createdMs;
          streamMs = endMs - firstTokenMs;
        }

        const usageBytes = meta.get(9)?.[0];
        const usage = usageBytes instanceof Uint8Array ? decodeProtoFields(usageBytes) : null;
        const usageModelId = Number(usage?.get(1)?.[0] || 0);
        const metaModelId = Number(meta.get(11)?.[0] || 0);
        const modelId = usageModelId || metaModelId || 0;

        const inTok = Number(usage?.get(2)?.[0] || 0);
        const outTok = Number(usage?.get(3)?.[0] || 0);
        const cacheTok = Number(usage?.get(5)?.[0] || 0);
        const thinkTok = Number(usage?.get(9)?.[0] || 0);

        let slug = '';
        let label = '';
        if (modelId > 0 && genModelById.has(modelId)) {
          const gm = genModelById.get(modelId);
          slug = gm.slug;
          label = gm.label;
        } else if (gmCursor < genMetaRows.length && (modelId === 0 || genMetaRows[gmCursor].modelId === modelId)) {
          slug = genMetaRows[gmCursor].slug;
          label = genMetaRows[gmCursor].label;
        } else {
          const m24Bytes = meta.get(24)?.[0];
          if (m24Bytes instanceof Uint8Array) {
            const m24 = decodeProtoFields(m24Bytes);
            slug = decodeProtoText(m24.get(12)?.[0]) || decodeProtoText(m24.get(8)?.[0]);
          }
        }
        gmCursor += 1;

        const modelEntry = resolveModelEntry(slug, label, modelId);
        const modelIdx = internModel(modelEntry);
        llm.push([
          createdMs,
          totalMs,
          ttftMs,
          streamMs,
          outTok,
          inTok,
          cacheTok,
          thinkTok,
          modelIdx,
          Number(row.idx || 0)
        ]);
        trackAt(createdMs);
      } else if (stepType === 132) {
        const startMs = genDoneMs || firstTokenMs;
        const endMs = completedMs;
        if (startMs > 0 && endMs >= startMs) {
          const toolMs = endMs - startMs;
          if (toolMs <= MAX_REASONABLE_STEP_MS) {
            tools.push([startMs, toolMs]);
            trackAt(startMs);
          }
        }
      } else if (stepType === 17) {
        const at = createdMs || completedMs;
        if (at > 0) {
          const msg = extractDbErrorMessage(row.err_payload, row.err_details);
          errors.push([at, msg]);
          trackAt(at);
        }
      }
    }

    return {
      src: 'db',
      models,
      llm,
      tools,
      errors,
      minAt,
      maxAt
    };
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}

/**
 * Fallback extractor reading `transcript.jsonl` line-by-line when SQLite DB is missing.
 */
export function extractConversationSpeedFromTranscript(transcriptPath) {
  if (!transcriptPath) return null;
  const st = statOf(transcriptPath);
  if (!st.isFile || st.size === 0 || st.size > MAX_TRANSCRIPT_BYTES) return null;

  let raw;
  try {
    raw = readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }

  const entries = [];
  for (const line of raw.split('\n')) {
    if (!line || line.length > MAX_LINE_JSON_BYTES) continue;
    try {
      const obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object') continue;
      const at = obj.created_at ? Date.parse(obj.created_at) : 0;
      entries.push({
        type: String(obj.type || ''),
        at: Number.isFinite(at) ? at : 0,
        stepIndex: Number(obj.step_index || 0),
        model: typeof obj.model === 'string' ? obj.model : '',
        inTok: Number(obj.input_tokens || 0),
        cacheTok: Number(obj.cache_read_tokens || 0),
        outTok: Number(obj.output_tokens || 0),
        thinkTok: Number(obj.thinking_tokens || 0),
        error: obj.error || obj.message || obj.content || ''
      });
    } catch {}
  }

  const models = [];
  const modelIndexMap = new Map();
  const internModel = entry => {
    let idx = modelIndexMap.get(entry);
    if (idx === undefined) {
      idx = models.length;
      models.push(entry);
      modelIndexMap.set(entry, idx);
    }
    return idx;
  };

  const llm = [];
  const tools = [];
  const errors = [];
  let minAt = 0;
  let maxAt = 0;
  const trackAt = at => {
    if (!at) return;
    if (!minAt || at < minAt) minAt = at;
    if (at > maxAt) maxAt = at;
  };

  for (let i = 0; i < entries.length; i++) {
    const cur = entries[i];
    if (cur.at <= 0) continue;

    if (cur.type === 'PLANNER_RESPONSE') {
      const next = entries[i + 1];
      if (next && next.at > cur.at && next.type !== 'USER_INPUT') {
        const totalMs = next.at - cur.at;
        if (totalMs <= MAX_TRANSCRIPT_STEP_MS) {
          const modelIdx = internModel(resolveModelEntry(cur.model, '', 0));
          llm.push([
            cur.at,
            totalMs,
            -1,
            -1,
            cur.outTok,
            cur.inTok,
            cur.cacheTok,
            cur.thinkTok,
            modelIdx,
            cur.stepIndex
          ]);
          trackAt(cur.at);
        }
      }
    } else if (cur.type === 'GENERIC') {
      const next = entries[i + 1];
      if (next && next.at >= cur.at && next.type === 'PLANNER_RESPONSE') {
        const toolMs = next.at - cur.at;
        if (toolMs <= MAX_TRANSCRIPT_STEP_MS) {
          tools.push([cur.at, toolMs]);
          trackAt(cur.at);
        }
      }
    } else if (cur.type === 'ERROR_MESSAGE' || cur.type.includes('ERROR')) {
      errors.push([cur.at, cleanErrorMessage(cur.error)]);
      trackAt(cur.at);
    }
  }

  return {
    src: 'transcript',
    models,
    llm,
    tools,
    errors,
    minAt,
    maxAt
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalHourKey(tsMs) {
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:00`;
}

function formatLocalHourLabel(tsMs) {
  const d = new Date(tsMs);
  return `${pad2(d.getHours())}:00`;
}

function formatLocalDayKey(tsMs) {
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatLocalDayLabel(tsMs) {
  const d = new Date(tsMs);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function computeSampleAggregate(llmList, toolList = [], errorCount = 0) {
  const latencies = llmList.map(s => s.totalMs).sort((a, b) => a - b);
  const ttfts = llmList.filter(s => s.ttftMs >= 0).map(s => s.ttftMs).sort((a, b) => a - b);
  const toolDurs = toolList.map(t => t.toolMs).sort((a, b) => a - b);

  let sumLatency = 0;
  let sumOut = 0;
  let sumIn = 0;
  let sumCache = 0;
  let sumThink = 0;
  let effOut = 0;
  let effMs = 0;
  let streamOut = 0;
  let streamMs = 0;
  const prompts = [];
  let latestPromptTokens = 0;
  let highContextSteps = 0;

  for (const s of llmList) {
    sumLatency += s.totalMs;
    sumOut += s.out;
    sumIn += s.inp;
    sumCache += s.cache;
    sumThink += s.think;
    const promptTok = (s.inp || 0) + (s.cache || 0);
    if (promptTok > 0) {
      prompts.push(promptTok);
      latestPromptTokens = promptTok;
      if (promptTok >= HIGH_CONTEXT_PROMPT_TOKENS) {
        highContextSteps += 1;
      }
    }
    if (s.out > 0 && s.totalMs > 0) {
      effOut += s.out;
      effMs += s.totalMs;
    }
    if (s.out >= 20 && s.streamMs >= 250) {
      streamOut += s.out;
      streamMs += s.streamMs;
    }
  }

  prompts.sort((a, b) => a - b);
  const totalPrompt = sumIn + sumCache;
  return {
    llmCount: llmList.length,
    toolCount: toolList.length,
    errorCount,
    medianLatencyMs: latencies.length ? Math.round(median(latencies)) : 0,
    avgLatencyMs: latencies.length ? Math.round(sumLatency / latencies.length) : 0,
    p90LatencyMs: latencies.length ? Math.round(percentile(latencies, 0.9)) : 0,
    maxLatencyMs: latencies.length ? Math.round(latencies[latencies.length - 1]) : 0,
    medianTtftMs: ttfts.length ? Math.round(median(ttfts)) : 0,
    p90TtftMs: ttfts.length ? Math.round(percentile(ttfts, 0.9)) : 0,
    effectiveTps: effMs > 0 ? Number((effOut / (effMs / 1000)).toFixed(1)) : 0,
    streamTps: streamMs > 0 ? Number((streamOut / (streamMs / 1000)).toFixed(1)) : 0,
    medianToolMs: toolDurs.length ? Math.round(median(toolDurs)) : 0,
    p90ToolMs: toolDurs.length ? Math.round(percentile(toolDurs, 0.9)) : 0,
    cacheHitRatio: totalPrompt > 0 ? Number(((sumCache / totalPrompt) * 100).toFixed(1)) : 0,
    totalOutputTokens: sumOut,
    totalThinkingTokens: sumThink,
    totalInputTokens: sumIn,
    totalCacheReadTokens: sumCache,
    latestPromptTokens,
    medianPromptTokens: prompts.length ? Math.round(median(prompts)) : 0,
    maxPromptTokens: prompts.length ? prompts[prompts.length - 1] : 0,
    highContextSteps,
    highContextRatio: prompts.length ? Number(((highContextSteps / prompts.length) * 100).toFixed(1)) : 0
  };
}

function groupSamplesByModel(samples) {
  const groups = new Map();
  for (const s of samples) {
    const key = s.modelKey || 'unknown';
    let grp = groups.get(key);
    if (!grp) {
      grp = { modelKey: key, label: s.modelLabel || formatModelLabel(key), items: [] };
      groups.set(key, grp);
    }
    grp.items.push(s);
  }
  return groups;
}

function getDominantModel(groups) {
  let best = null;
  for (const grp of groups.values()) {
    if (!best || grp.items.length > best.items.length) {
      best = grp;
    }
  }
  return best;
}

function buildDiagnosis({ summary, llm, errors, errorBreakdown, range, scope, nowMs }) {
  if (summary.llmCount === 0) {
    return scope === 'current'
      ? '当前对话暂无已完成的模型响应记录'
      : '所选时间范围内暂无模型运行记录';
  }

  const parts = [];
  if (errors.length > 0) {
    const bd = errorBreakdown || countErrorBreakdown(errors);
    const chunks = [];
    if (bd.network > 0) chunks.push(`链路断连 ${bd.network}`);
    if (bd.server > 0) chunks.push(`服务端繁忙 ${bd.server}`);
    if (bd.other > 0 && (bd.network > 0 || bd.server > 0)) chunks.push(`其他 ${bd.other}`);
    if (chunks.length > 0) {
      parts.push(`检测到 ${errors.length} 次 API 异常（${chunks.join(' · ')}）`);
    } else {
      parts.push(`检测到 ${errors.length} 次 API 断流或异常重试`);
    }
  }

  if ((range === 'today' || range === '24h') && scope === 'all') {
    const oneHourAgo = nowMs - 60 * 60 * 1000;
    const recent = llm.filter(s => s.at >= oneHourAgo);
    const earlier = llm.filter(s => s.at < oneHourAgo);
    const recByModel = groupSamplesByModel(recent);
    const earByModel = groupSamplesByModel(earlier);

    const overlapping = [];
    for (const [key, recGrp] of recByModel.entries()) {
      if (!key || key === 'unknown') continue;
      const earGrp = earByModel.get(key);
      if (!earGrp || recGrp.items.length < 3 || earGrp.items.length < 5) continue;
      const recAgg = computeSampleAggregate(recGrp.items);
      const earAgg = computeSampleAggregate(earGrp.items);
      if (earAgg.effectiveTps > 0 && recAgg.effectiveTps > 0) {
        overlapping.push({
          modelKey: key,
          label: recGrp.label,
          recCount: recGrp.items.length,
          recAgg,
          earAgg
        });
      }
    }
    overlapping.sort((a, b) => b.recCount - a.recCount);

    if (overlapping.length > 0) {
      const dom = overlapping[0];
      const dropPct = Math.round(((dom.earAgg.effectiveTps - dom.recAgg.effectiveTps) / dom.earAgg.effectiveTps) * 100);
      const ttftDeltaMs = (dom.recAgg.medianTtftMs > 0 && dom.earAgg.medianTtftMs > 0)
        ? (dom.recAgg.medianTtftMs - dom.earAgg.medianTtftMs)
        : 0;
      if (dropPct >= 20) {
        const ttftNote = ttftDeltaMs >= 2000 ? `，首字 +${formatSpeedDuration(ttftDeltaMs)}` : '';
        parts.push(`近 1 小时 ${dom.label} 有效输出 ${dom.recAgg.effectiveTps} tok/s（同模型较此前 ${dom.earAgg.effectiveTps} tok/s 下降 ${dropPct}%${ttftNote}）`);
      } else if (dropPct <= -20) {
        parts.push(`近 1 小时 ${dom.label} 有效输出 ${dom.recAgg.effectiveTps} tok/s（同模型较此前 ${dom.earAgg.effectiveTps} tok/s 提升 ${Math.abs(dropPct)}%）`);
      }
    } else if (recent.length >= 3 && earlier.length >= 5) {
      const recDom = getDominantModel(recByModel);
      const earDom = getDominantModel(earByModel);
      const recAgg = computeSampleAggregate(recent);
      const earAgg = computeSampleAggregate(earlier);
      if (earAgg.effectiveTps > 0 && recAgg.effectiveTps > 0) {
        const dropPct = Math.round(((earAgg.effectiveTps - recAgg.effectiveTps) / earAgg.effectiveTps) * 100);
        if (recDom && earDom && recDom.modelKey !== earDom.modelKey) {
          if (dropPct >= 20) {
            parts.push(`近 1 小时主力模型切换为 ${recDom.label}（有效输出 ${recAgg.effectiveTps} tok/s）`);
          }
        } else if (dropPct >= 20) {
          parts.push(`近 1 小时有效输出 ${recAgg.effectiveTps} tok/s（较此前 ${earAgg.effectiveTps} tok/s 下降 ${dropPct}%）`);
        } else if (dropPct <= -20) {
          parts.push(`近 1 小时有效输出 ${recAgg.effectiveTps} tok/s（较此前 ${earAgg.effectiveTps} tok/s 提升 ${Math.abs(dropPct)}%）`);
        }
      }
    }
  }

  if (parts.length === 0) {
    const tpsText = summary.effectiveTps > 0 ? `有效速度 ${summary.effectiveTps} tok/s，` : '';
    const ttftText = summary.medianTtftMs > 0 ? `，首字中位 ${formatSpeedDuration(summary.medianTtftMs)}` : '';
    parts.push(`${tpsText}单步中位 ${formatSpeedDuration(summary.medianLatencyMs)}${ttftText}`);
  }

  if (summary.toolCount > 0) {
    if (summary.medianToolMs >= 5000) {
      parts.push(`本地工具中位 ${formatSpeedDuration(summary.medianToolMs)}（耗时偏高）`);
    } else {
      parts.push(`本地工具中位 ${formatSpeedDuration(summary.medianToolMs)}`);
    }
  }

  return parts.join('；');
}

function buildContextAlert({ summary, scope, currentPromptTokens = 0, suppressCurrentContextAlert = false }) {
  const activeTokens = suppressCurrentContextAlert
    ? 0
    : (scope === 'current'
        ? Number(summary.latestPromptTokens || 0)
        : Number(currentPromptTokens || 0));

  if (activeTokens >= HIGH_CONTEXT_PROMPT_TOKENS) {
    const formattedTokens = formatContextTokens(activeTokens);
    const level = activeTokens >= CRITICAL_CONTEXT_PROMPT_TOKENS ? 'high' : 'warn';
    return {
      scope: 'current',
      level,
      tokens: activeTokens,
      formattedTokens,
      threshold: HIGH_CONTEXT_PROMPT_TOKENS,
      message: `当前会话上下文已达 ${formattedTokens}，建议执行 /compact 或新开会话以降低首字等待`
    };
  }

  if (scope === 'all' && summary.highContextSteps >= 3 && summary.highContextRatio >= 25) {
    const refTokens = summary.medianPromptTokens || summary.maxPromptTokens;
    const formattedTokens = formatContextTokens(refTokens);
    const level = (summary.highContextRatio >= 45 || summary.medianPromptTokens >= 250000) ? 'high' : 'warn';
    return {
      scope: 'all',
      level,
      tokens: summary.medianPromptTokens,
      maxTokens: summary.maxPromptTokens,
      formattedTokens,
      threshold: HIGH_CONTEXT_PROMPT_TOKENS,
      highStepCount: summary.highContextSteps,
      highStepRatio: summary.highContextRatio,
      message: `重上下文（≥200k）占比 ${summary.highContextRatio}%（中位 ${formattedTokens}），长对话建议 /compact 或新开会话`
    };
  }

  return null;
}

/**
 * Aggregate normalized speed samples into summary KPIs, time/step buckets,
 * model comparisons, recent errors, and slowest steps.
 */
export function summarizeSpeedSamples({
  llm = [],
  tools = [],
  errors = [],
  titlesById = new Map(),
  range = 'today',
  scope = 'all',
  nowMs = Date.now(),
  currentPromptTokens = 0,
  suppressCurrentContextAlert = false
} = {}) {
  const sortedLlm = [...llm].sort((a, b) => a.at - b.at);
  const sortedTools = [...tools].sort((a, b) => a.at - b.at);
  const sortedErrors = [...errors].sort((a, b) => b.at - a.at);

  const convSet = new Set();
  for (const s of sortedLlm) if (s.conversationId) convSet.add(s.conversationId);
  for (const t of sortedTools) if (t.conversationId) convSet.add(t.conversationId);
  for (const e of sortedErrors) if (e.conversationId) convSet.add(e.conversationId);

  const agg = computeSampleAggregate(sortedLlm, sortedTools, sortedErrors.length);
  const errorBreakdown = countErrorBreakdown(sortedErrors);

  let status = 'normal';
  let statusLabel = '正常';
  if (agg.llmCount === 0) {
    status = 'idle';
    statusLabel = '暂无数据';
  } else if (
    agg.errorCount >= 3 ||
    (agg.llmCount >= 5 && agg.errorCount / agg.llmCount >= 0.05) ||
    agg.medianLatencyMs >= 25000
  ) {
    status = 'degraded';
    statusLabel = '波动';
  } else if (agg.medianLatencyMs >= 16000 || (agg.effectiveTps > 0 && agg.effectiveTps < 28) || agg.errorCount > 0) {
    status = 'slow';
    statusLabel = '偏慢';
  } else if (agg.medianLatencyMs <= 10000 && (agg.effectiveTps === 0 || agg.effectiveTps >= 45) && agg.errorCount === 0) {
    status = 'fast';
    statusLabel = '流畅';
  }

  const summary = {
    ...agg,
    errorBreakdown,
    conversationCount: convSet.size,
    status,
    statusLabel,
    diagnosis: buildDiagnosis({
      summary: agg,
      llm: sortedLlm,
      errors: sortedErrors,
      errorBreakdown,
      range,
      scope,
      nowMs
    }),
    contextAlert: buildContextAlert({
      summary: agg,
      scope,
      currentPromptTokens,
      suppressCurrentContextAlert
    })
  };

  // Build buckets
  let buckets = [];
  if (scope === 'current') {
    const tail = sortedLlm.slice(-30);
    buckets = tail.map((s, i) => {
      const nextAt = i + 1 < tail.length ? tail[i + 1].at : s.at + s.totalMs + 60000;
      const nearErrors = sortedErrors.filter(e => e.at >= s.at - 1000 && e.at <= Math.max(s.at + s.totalMs + 2000, nextAt)).length;
      const effTps = s.out > 0 && s.totalMs > 0 ? Number((s.out / (s.totalMs / 1000)).toFixed(1)) : 0;
      const stTps = s.out >= 20 && s.streamMs >= 250 ? Number((s.out / (s.streamMs / 1000)).toFixed(1)) : 0;
      return {
        key: `step-${s.stepIdx || i}`,
        label: `#${i + 1}`,
        at: s.at,
        llmCount: 1,
        totalMs: s.totalMs,
        medianLatencyMs: s.totalMs,
        p90LatencyMs: s.totalMs,
        medianTtftMs: s.ttftMs >= 0 ? s.ttftMs : 0,
        effectiveTps: effTps,
        streamTps: stTps,
        out: s.out,
        modelLabel: s.modelLabel,
        errorCount: nearErrors
      };
    });
  } else {
    const byHour = range === 'today' || range === '24h';
    const keyFn = byHour ? formatLocalHourKey : formatLocalDayKey;
    const lblFn = byHour ? formatLocalHourLabel : formatLocalDayLabel;
    const bucketMap = new Map();
    const ensureBucket = tsMs => {
      const key = keyFn(tsMs);
      let b = bucketMap.get(key);
      if (!b) {
        b = { key, label: lblFn(tsMs), firstAt: tsMs, llm: [], tools: [], errorCount: 0 };
        bucketMap.set(key, b);
      }
      return b;
    };
    for (const s of sortedLlm) ensureBucket(s.at).llm.push(s);
    for (const t of sortedTools) ensureBucket(t.at).tools.push(t);
    for (const e of sortedErrors) ensureBucket(e.at).errorCount += 1;

    buckets = [...bucketMap.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(b => {
        const bAgg = computeSampleAggregate(b.llm, b.tools, b.errorCount);
        return {
          key: b.key,
          label: b.label,
          at: b.firstAt,
          llmCount: bAgg.llmCount,
          medianLatencyMs: bAgg.medianLatencyMs,
          p90LatencyMs: bAgg.p90LatencyMs,
          medianTtftMs: bAgg.medianTtftMs,
          effectiveTps: bAgg.effectiveTps,
          streamTps: bAgg.streamTps,
          medianToolMs: bAgg.medianToolMs,
          errorCount: bAgg.errorCount,
          cacheHitRatio: bAgg.cacheHitRatio
        };
      });
  }

  // Per-model breakdown
  const modelGroups = new Map();
  for (const s of sortedLlm) {
    const key = s.modelKey || 'unknown';
    let grp = modelGroups.get(key);
    if (!grp) {
      grp = { modelKey: key, label: s.modelLabel || formatModelLabel(key), items: [] };
      modelGroups.set(key, grp);
    }
    grp.items.push(s);
  }
  const models = [...modelGroups.values()]
    .map(grp => {
      const mAgg = computeSampleAggregate(grp.items);
      const outs = grp.items.map(x => x.out).sort((a, b) => a - b);
      return {
        modelKey: grp.modelKey,
        label: grp.label,
        llmCount: mAgg.llmCount,
        medianLatencyMs: mAgg.medianLatencyMs,
        avgLatencyMs: mAgg.avgLatencyMs,
        p90LatencyMs: mAgg.p90LatencyMs,
        medianTtftMs: mAgg.medianTtftMs,
        effectiveTps: mAgg.effectiveTps,
        streamTps: mAgg.streamTps,
        medianOutputTokens: outs.length ? Math.round(median(outs)) : 0,
        cacheHitRatio: mAgg.cacheHitRatio
      };
    })
    .sort((a, b) => b.llmCount - a.llmCount || a.label.localeCompare(b.label));

  const titleOf = cid => titlesById.get(cid) || (cid ? cid.slice(0, 8) : '');

  const recentErrors = sortedErrors.slice(0, 8).map(e => {
    const cls = classifySpeedError(e.message);
    return {
      at: e.at,
      conversationId: e.conversationId,
      conversationTitle: titleOf(e.conversationId),
      message: e.message,
      category: cls.category,
      categoryLabel: cls.label
    };
  });

  const slowestSteps = [...sortedLlm]
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 6)
    .map(s => ({
      at: s.at,
      conversationId: s.conversationId,
      conversationTitle: titleOf(s.conversationId),
      modelLabel: s.modelLabel,
      totalMs: s.totalMs,
      ttftMs: s.ttftMs >= 0 ? s.ttftMs : 0,
      out: s.out,
      effectiveTps: s.out > 0 && s.totalMs > 0 ? Number((s.out / (s.totalMs / 1000)).toFixed(1)) : 0
    }));

  return {
    summary,
    buckets,
    models,
    recentErrors,
    slowestSteps
  };
}

function getCutoffMs(range, nowMs) {
  if (range === 'today') {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === '24h') return nowMs - 24 * 60 * 60 * 1000;
  if (range === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000;
  if (range === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000;
  return 0;
}

/**
 * Create an incremental local runtime speed statistics store cached under dataDir/speed-stats.json.
 */
export function createSpeedStatsStore(
  dataDir = defaultDataDir(),
  { appDataDir = '', env = process.env, home = homedir(), now = () => Date.now() } = {}
) {
  const filePath = join(dataDir, 'speed-stats.json');
  const resolvedAppDataDir = appDataDir || getAppDataDir({ home, env });
  const conversationsDir = join(resolvedAppDataDir, 'conversations');
  const brainDir = join(resolvedAppDataDir, 'brain');
  const summariesDbPath = join(resolvedAppDataDir, 'conversation_summaries.db');

  let cache = { version: CACHE_VERSION, conversations: {} };
  let loadedFromDisk = false;
  let lastFullRefreshAt = 0;
  let lastFullCutoffMs = Infinity;

  let cachedTitlesFingerprint = '';
  let cachedTitlesMap = new Map();

  const loadCache = () => {
    if (loadedFromDisk) return;
    loadedFromDisk = true;
    if (!existsSync(filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (parsed && parsed.version === CACHE_VERSION && parsed.conversations && typeof parsed.conversations === 'object') {
        cache = parsed;
      }
    } catch (err) {
      console.warn('[agy-kit] failed to load speed stats cache:', err?.message || err);
    }
  };

  const saveCache = () => {
    try {
      atomicWriteJson(filePath, cache);
    } catch (err) {
      console.warn('[agy-kit] failed to persist speed stats cache:', err?.message || err);
    }
  };

  const loadTitlesMap = () => {
    const dbSt = statOf(summariesDbPath);
    if (!dbSt.isFile) return new Map();
    const walSt = statOf(`${summariesDbPath}-wal`);
    const fp = `${dbSt.mtimeMs}:${dbSt.size}/${walSt.mtimeMs}:${walSt.size}`;
    if (fp === cachedTitlesFingerprint) return cachedTitlesMap;

    const map = new Map();
    let db;
    try {
      db = new DatabaseSync(summariesDbPath, { readOnly: true });
      const rows = db.prepare('SELECT conversation_id, title FROM conversation_summaries').all();
      for (const r of rows) {
        if (r?.conversation_id && r?.title) {
          map.set(String(r.conversation_id), String(r.title));
        }
      }
      cachedTitlesFingerprint = fp;
      cachedTitlesMap = map;
      return map;
    } catch {
      return cachedTitlesMap;
    } finally {
      try { db?.close(); } catch {}
    }
  };

  const refreshConversation = cid => {
    if (!cid || !CONVERSATION_ID_RE.test(cid)) return false;
    const dbPath = join(conversationsDir, `${cid}.db`);
    const walPath = `${dbPath}-wal`;
    const transcriptPath = join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl');

    const dbSt = statOf(dbPath);
    const walSt = statOf(walPath);
    const tSt = statOf(transcriptPath);

    if (!dbSt.isFile && !tSt.isFile) {
      if (cache.conversations[cid]) {
        delete cache.conversations[cid];
        return true;
      }
      return false;
    }

    const prev = cache.conversations[cid];
    if (dbSt.isFile) {
      if (
        prev &&
        prev.src === 'db' &&
        prev.dbMtimeMs === dbSt.mtimeMs &&
        prev.dbSize === dbSt.size &&
        prev.walMtimeMs === walSt.mtimeMs &&
        prev.walSize === walSt.size
      ) {
        return false;
      }
      const extracted = extractConversationSpeedFromDb(dbPath);
      if (extracted) {
        cache.conversations[cid] = {
          src: 'db',
          dbMtimeMs: dbSt.mtimeMs,
          dbSize: dbSt.size,
          walMtimeMs: walSt.mtimeMs,
          walSize: walSt.size,
          tMtimeMs: tSt.mtimeMs,
          tSize: tSt.size,
          ...extracted
        };
        return true;
      }
    }

    if (tSt.isFile) {
      if (prev && prev.src === 'transcript' && prev.tMtimeMs === tSt.mtimeMs && prev.tSize === tSt.size) {
        return false;
      }
      const extracted = extractConversationSpeedFromTranscript(transcriptPath);
      if (extracted) {
        cache.conversations[cid] = {
          src: 'transcript',
          dbMtimeMs: dbSt.mtimeMs,
          dbSize: dbSt.size,
          walMtimeMs: walSt.mtimeMs,
          walSize: walSt.size,
          tMtimeMs: tSt.mtimeMs,
          tSize: tSt.size,
          ...extracted
        };
        return true;
      }
    }

    return false;
  };

  const refreshAllInWindow = (cutoffMs, force) => {
    loadCache();
    const currentNow = now();
    if (!force && lastFullRefreshAt > 0 && currentNow - lastFullRefreshAt < REFRESH_TTL_MS && cutoffMs >= lastFullCutoffMs) {
      return;
    }

    const cidSet = new Set();
    const convDirSt = statOf(conversationsDir);
    if (convDirSt.isDir) {
      try {
        for (const name of readdirSync(conversationsDir)) {
          if (!name.endsWith('.db')) continue;
          const cid = name.slice(0, -3);
          if (CONVERSATION_ID_RE.test(cid)) cidSet.add(cid);
        }
      } catch {}
    }
    const brainDirSt = statOf(brainDir);
    if (brainDirSt.isDir) {
      try {
        for (const name of readdirSync(brainDir)) {
          if (CONVERSATION_ID_RE.test(name)) cidSet.add(name);
        }
      } catch {}
    }

    let dirty = false;
    for (const existingCid of Object.keys(cache.conversations)) {
      if (!cidSet.has(existingCid)) {
        delete cache.conversations[existingCid];
        dirty = true;
      }
    }

    for (const cid of cidSet) {
      const dbPath = join(conversationsDir, `${cid}.db`);
      const walPath = `${dbPath}-wal`;
      const transcriptPath = join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl');

      const dbMtime = statOf(dbPath).mtimeMs;
      const walMtime = statOf(walPath).mtimeMs;
      const tMtime = statOf(transcriptPath).mtimeMs;
      const latestMtime = Math.max(dbMtime, walMtime, tMtime);

      if (cutoffMs > 0 && latestMtime > 0 && latestMtime < cutoffMs) {
        continue;
      }
      if (refreshConversation(cid)) {
        dirty = true;
      }
    }

    lastFullRefreshAt = currentNow;
    lastFullCutoffMs = Math.min(lastFullCutoffMs, cutoffMs);

    if (dirty) {
      saveCache();
    }
  };

  const getStats = ({
    range = 'today',
    scope = 'all',
    conversationId = '',
    force = false,
    suppressCurrentContextAlert = false
  } = {}) => {
    const normalizedRange = ['today', '24h', '7d', '30d', 'all'].includes(range) ? range : 'today';
    const normalizedScope = scope === 'current' ? 'current' : 'all';
    const cleanCid = typeof conversationId === 'string' ? conversationId.trim() : '';
    const nowMs = now();
    const cutoffMs = normalizedScope === 'current' ? 0 : getCutoffMs(normalizedRange, nowMs);

    loadCache();

    if (normalizedScope === 'current') {
      if (cleanCid && CONVERSATION_ID_RE.test(cleanCid)) {
        if (refreshConversation(cleanCid)) {
          saveCache();
        }
      }
    } else {
      refreshAllInWindow(cutoffMs, Boolean(force));
    }

    const llm = [];
    const tools = [];
    const errors = [];
    let scannedConversations = 0;

    const collectFromEntry = (cid, entry) => {
      if (!entry) return;
      scannedConversations += 1;
      if (cutoffMs > 0 && entry.maxAt > 0 && entry.maxAt < cutoffMs) {
        return;
      }
      const parsedModels = Array.isArray(entry.models) ? entry.models.map(parseModelEntry) : [];
      for (const tup of entry.llm || []) {
        const at = Number(tup[0] || 0);
        if (cutoffMs > 0 && at < cutoffMs) continue;
        const mInfo = parsedModels[tup[8]] || { modelKey: 'unknown', modelLabel: '未知模型' };
        llm.push({
          at,
          totalMs: Number(tup[1] || 0),
          ttftMs: Number(tup[2] ?? -1),
          streamMs: Number(tup[3] ?? -1),
          out: Number(tup[4] || 0),
          inp: Number(tup[5] || 0),
          cache: Number(tup[6] || 0),
          think: Number(tup[7] || 0),
          modelKey: mInfo.modelKey,
          modelLabel: mInfo.modelLabel,
          stepIdx: Number(tup[9] || 0),
          conversationId: cid
        });
      }
      for (const tup of entry.tools || []) {
        const at = Number(tup[0] || 0);
        if (cutoffMs > 0 && at < cutoffMs) continue;
        tools.push({
          at,
          toolMs: Number(tup[1] || 0),
          conversationId: cid
        });
      }
      for (const tup of entry.errors || []) {
        const at = Number(tup[0] || 0);
        if (cutoffMs > 0 && at < cutoffMs) continue;
        errors.push({
          at,
          message: String(tup[1] || 'API 请求异常'),
          conversationId: cid
        });
      }
    };

    const getEntryLatestPromptTokens = entry => {
      if (!entry || !Array.isArray(entry.llm)) return 0;
      let bestAt = -1;
      let bestTokens = 0;
      for (const tup of entry.llm) {
        const promptTok = Number(tup?.[5] || 0) + Number(tup?.[6] || 0);
        if (promptTok <= 0) continue;
        const at = Number(tup?.[0] || 0);
        if (at >= bestAt) {
          bestAt = at;
          bestTokens = promptTok;
        }
      }
      return bestTokens;
    };

    let currentPromptTokens = 0;
    if (normalizedScope === 'current') {
      if (cleanCid && cache.conversations[cleanCid]) {
        collectFromEntry(cleanCid, cache.conversations[cleanCid]);
      }
    } else {
      if (cleanCid && CONVERSATION_ID_RE.test(cleanCid)) {
        if (refreshConversation(cleanCid)) {
          saveCache();
        }
        currentPromptTokens = getEntryLatestPromptTokens(cache.conversations[cleanCid]);
      }
      for (const [cid, entry] of Object.entries(cache.conversations)) {
        collectFromEntry(cid, entry);
      }
    }

    const titlesById = loadTitlesMap();
    const summarized = summarizeSpeedSamples({
      llm,
      tools,
      errors,
      titlesById,
      range: normalizedRange,
      scope: normalizedScope,
      nowMs,
      currentPromptTokens,
      suppressCurrentContextAlert
    });

    return {
      ok: true,
      range: normalizedRange,
      scope: normalizedScope,
      conversationId: cleanCid,
      generatedAt: nowMs,
      scannedConversations,
      ...summarized
    };
  };

  return {
    filePath,
    getStats
  };
}
