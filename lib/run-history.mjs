import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defaultDataDir } from './settings.mjs';
import { atomicWriteJson } from './storage-utils.mjs';

const VALID_KINDS = new Set(['predict', 'context_eval', 'handoff', 'guides']);
const VALID_TRIGGERS = new Set(['auto', 'manual']);
const VALID_STATUSES = new Set(['ok', 'error']);

function clampSingleLine(value, maxLen) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > maxLen ? text.slice(0, maxLen).trim() : text;
}

function toNonNegInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

function normalizeIso(value, fallbackMs = Date.now()) {
  const ts = Date.parse(String(value || ''));
  return Number.isFinite(ts) ? new Date(ts).toISOString() : new Date(fallbackMs).toISOString();
}

function makeRunId() {
  return `run_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function isCjkCodePoint(cp) {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x3000 && cp <= 0x30ff) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xff00 && cp <= 0xffef)
  );
}

/**
 * Estimate token count in linear time for CJK and ASCII/Latin text.
 */
export function estimateTextTokens(text) {
  const str = String(text || '');
  if (!str) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < str.length; i += 1) {
    const cp = str.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if (isCjkCodePoint(cp)) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.max(1, Math.ceil(cjk / 1.5 + other / 4));
}

/**
 * Normalize exact LLM usage metrics or fall back to deterministic char-based estimates.
 */
export function normalizeRunUsage(rawUsage = null, { promptText = '', responseText = '' } = {}) {
  const raw = rawUsage && typeof rawUsage === 'object' ? rawUsage : null;
  const rawIn = toNonNegInt(raw?.inputTokens);
  const rawOut = toNonNegInt(raw?.outputTokens);
  const rawCached = toNonNegInt(raw?.cachedTokens);
  const rawThinking = toNonNegInt(raw?.thinkingTokens);
  const rawTotal = toNonNegInt(raw?.totalTokens);
  const resolvedModelLabel = clampSingleLine(raw?.resolvedModelLabel || '', 60);

  if (raw && (rawIn > 0 || rawOut > 0 || rawTotal > 0)) {
    const computedTotal = rawTotal > 0 ? rawTotal : rawIn + rawOut + rawThinking;
    return {
      inputTokens: rawIn,
      outputTokens: rawOut,
      cachedTokens: rawCached,
      thinkingTokens: rawThinking,
      totalTokens: computedTotal,
      resolvedModelLabel,
      usageSource: 'exact'
    };
  }

  const estIn = estimateTextTokens(promptText);
  const estOut = estimateTextTokens(responseText);
  return {
    inputTokens: estIn,
    outputTokens: estOut,
    cachedTokens: 0,
    thinkingTokens: 0,
    totalTokens: estIn + estOut,
    resolvedModelLabel,
    usageSource: 'estimated'
  };
}

function normalizeRunRecord(entry = {}) {
  const inputTokens = toNonNegInt(entry.inputTokens);
  const outputTokens = toNonNegInt(entry.outputTokens);
  const cachedTokens = toNonNegInt(entry.cachedTokens);
  const thinkingTokens = toNonNegInt(entry.thinkingTokens);
  const rawTotal = toNonNegInt(entry.totalTokens);
  const totalTokens = rawTotal > 0 ? rawTotal : inputTokens + outputTokens + thinkingTokens;
  const detail = entry.detail && typeof entry.detail === 'object' && !Array.isArray(entry.detail)
    ? entry.detail
    : {};
  const adopted = entry.adopted && typeof entry.adopted === 'object' && !Array.isArray(entry.adopted)
    ? {
        skillId: String(entry.adopted.skillId || ''),
        skillName: clampSingleLine(entry.adopted.skillName || '', 80),
        at: normalizeIso(entry.adopted.at)
      }
    : null;

  return {
    id: String(entry.id || '').trim() || makeRunId(),
    kind: VALID_KINDS.has(entry.kind) ? entry.kind : 'predict',
    trigger: VALID_TRIGGERS.has(entry.trigger) ? entry.trigger : 'manual',
    status: VALID_STATUSES.has(entry.status) ? entry.status : 'ok',
    at: normalizeIso(entry.at),
    conversationId: String(entry.conversationId || '').trim(),
    conversationTitle: clampSingleLine(entry.conversationTitle || '', 60),
    channel: String(entry.channel || '').trim(),
    model: String(entry.model || '').trim(),
    resolvedModelLabel: clampSingleLine(entry.resolvedModelLabel || '', 60),
    durationMs: toNonNegInt(entry.durationMs),
    promptChars: toNonNegInt(entry.promptChars),
    responseChars: toNonNegInt(entry.responseChars),
    inputTokens,
    outputTokens,
    cachedTokens,
    thinkingTokens,
    totalTokens,
    usageSource: entry.usageSource === 'exact' ? 'exact' : 'estimated',
    error: clampSingleLine(entry.error || '', 240),
    summary: clampSingleLine(entry.summary || '', 160),
    detail,
    adopted
  };
}

function resolveRangeCutoffMs(range, nowMs) {
  if (range === 'today') {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === '7d') return nowMs - 7 * 86400000;
  if (range === '30d') return nowMs - 30 * 86400000;
  return 0;
}

/**
 * Create a bounded mtime-cached JSON store tracking Copilot/Predictor run consumption and outcomes.
 */
export function createRunHistoryStore(dataDir = defaultDataDir(), { maxEntries = 200 } = {}) {
  const filePath = join(dataDir, 'run-history.json');
  const cap = Math.max(1, Math.min(1000, Number(maxEntries) || 200));
  let runs = [];
  let lastMtimeMs = -1;

  const reloadIfChanged = () => {
    if (!existsSync(filePath)) {
      runs = [];
      lastMtimeMs = -1;
      return;
    }
    try {
      const mtimeMs = statSync(filePath).mtimeMs;
      if (mtimeMs === lastMtimeMs) return;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      const rawRuns = Array.isArray(parsed?.runs) ? parsed.runs : [];
      runs = rawRuns.slice(0, cap).map(normalizeRunRecord);
      lastMtimeMs = mtimeMs;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        runs = [];
        lastMtimeMs = -1;
      } else {
        console.warn('[agy-kit] failed to reload run-history.json:', err?.message || err);
      }
    }
  };

  const persist = () => {
    atomicWriteJson(filePath, { version: 1, runs });
    try {
      lastMtimeMs = statSync(filePath).mtimeMs;
    } catch {
      lastMtimeMs = -1;
    }
  };

  reloadIfChanged();

  return {
    filePath,
    append(entry = {}) {
      reloadIfChanged();
      const record = normalizeRunRecord(entry);
      runs = [record, ...runs].slice(0, cap);
      persist();
      return record;
    },
    markAdopted({ runId = '', conversationId = '', skillId = '', skillName = '', at = new Date().toISOString() } = {}) {
      reloadIfChanged();
      const cleanRunId = String(runId || '').trim();
      const cleanConvId = String(conversationId || '').trim();
      const cleanSkillId = String(skillId || '').trim();
      const cleanSkillName = String(skillName || '').trim();
      let target = null;

      if (cleanRunId) {
        target = runs.find(r => r.id === cleanRunId && r.kind === 'predict' && r.status === 'ok') || null;
      } else if (cleanConvId && (cleanSkillId || cleanSkillName)) {
        target = runs.find(r => {
          if (r.kind !== 'predict' || r.status !== 'ok' || r.conversationId !== cleanConvId) return false;
          const preds = Array.isArray(r.detail?.predictions) ? r.detail.predictions : [];
          return preds.some(p =>
            (cleanSkillId && p?.id === cleanSkillId) ||
            (cleanSkillName && (p?.name === cleanSkillName || p?.displayTitle === cleanSkillName))
          );
        }) || null;
      }

      if (!target) return null;
      target.adopted = {
        skillId: cleanSkillId,
        skillName: clampSingleLine(cleanSkillName, 80),
        at: normalizeIso(at)
      };
      persist();
      return { ...target };
    },
    query({ scope = 'all', conversationId = '', kind = 'all', range = 'all', limit = 60, nowMs = Date.now() } = {}) {
      reloadIfChanged();
      const cleanScope = scope === 'current' ? 'current' : 'all';
      const cleanConvId = String(conversationId || '').trim();
      const cleanKind = VALID_KINDS.has(kind) ? kind : 'all';
      const cutoffMs = resolveRangeCutoffMs(range, nowMs);

      const filtered = runs.filter(r => {
        if (cleanScope === 'current') {
          if (!cleanConvId || r.conversationId !== cleanConvId) return false;
        }
        if (cleanKind !== 'all' && r.kind !== cleanKind) return false;
        if (cutoffMs > 0) {
          const ts = Date.parse(r.at || '');
          if (!Number.isFinite(ts) || ts < cutoffMs) return false;
        }
        return true;
      });

      const byKind = { predict: 0, context_eval: 0, handoff: 0, guides: 0 };
      let okRuns = 0;
      let errorRuns = 0;
      let autoRuns = 0;
      let manualRuns = 0;
      let totalDurationMs = 0;
      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let totalCachedTokens = 0;
      let totalThinkingTokens = 0;
      let totalTokens = 0;
      let exactTokenRuns = 0;
      let estimatedTokenRuns = 0;
      let predictRuns = 0;
      let predictWithHits = 0;
      let predictAdopted = 0;

      for (const r of filtered) {
        if (r.kind in byKind) byKind[r.kind] += 1;
        if (r.status === 'error') errorRuns += 1;
        else okRuns += 1;
        if (r.trigger === 'auto') autoRuns += 1;
        else manualRuns += 1;
        totalDurationMs += r.durationMs;
        totalInputTokens += r.inputTokens;
        totalOutputTokens += r.outputTokens;
        totalCachedTokens += r.cachedTokens;
        totalThinkingTokens += r.thinkingTokens;
        totalTokens += r.totalTokens;
        if (r.usageSource === 'exact') exactTokenRuns += 1;
        else estimatedTokenRuns += 1;

        if (r.kind === 'predict') {
          predictRuns += 1;
          if (r.status === 'ok') {
            const preds = Array.isArray(r.detail?.predictions) ? r.detail.predictions : [];
            if (preds.length > 0) predictWithHits += 1;
            if (r.adopted) predictAdopted += 1;
          }
        }
      }

      const totalRuns = filtered.length;
      const clampedLimit = Math.max(1, Math.min(200, Number(limit) || 60));

      return {
        summary: {
          totalRuns,
          okRuns,
          errorRuns,
          autoRuns,
          manualRuns,
          totalDurationMs,
          avgDurationMs: totalRuns > 0 ? Math.round(totalDurationMs / totalRuns) : 0,
          totalInputTokens,
          totalOutputTokens,
          totalCachedTokens,
          totalThinkingTokens,
          totalTokens,
          exactTokenRuns,
          estimatedTokenRuns,
          predictRuns,
          predictWithHits,
          predictAdopted,
          adoptionRate: predictWithHits > 0 ? Math.round((predictAdopted / predictWithHits) * 100) : null,
          byKind
        },
        runs: filtered.slice(0, clampedLimit),
        totalMatched: totalRuns,
        totalStored: runs.length
      };
    },
    clear() {
      runs = [];
      persist();
      return { cleared: true };
    }
  };
}
