import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  classifySpeedError,
  createSpeedStatsStore,
  extractConversationSpeedFromDb,
  extractConversationSpeedFromTranscript,
  formatContextTokens,
  formatSpeedDuration,
  formatSpeedTps,
  summarizeSpeedSamples
} from '../lib/speed-stats.mjs';

function encodeVarint(val) {
  let v = BigInt(val);
  const out = [];
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return Uint8Array.from(out);
}

function encodeFieldVarint(fieldNum, val) {
  return Buffer.concat([
    Buffer.from(encodeVarint((fieldNum << 3) | 0)),
    Buffer.from(encodeVarint(val))
  ]);
}

function encodeFieldBytes(fieldNum, buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return Buffer.concat([
    Buffer.from(encodeVarint((fieldNum << 3) | 2)),
    Buffer.from(encodeVarint(b.length)),
    b
  ]);
}

function encodeFieldText(fieldNum, text) {
  return encodeFieldBytes(fieldNum, Buffer.from(String(text), 'utf8'));
}

function encodeTimestampMs(ms) {
  const sec = Math.floor(ms / 1000);
  const nanos = Math.round((ms - sec * 1000) * 1e6);
  return Buffer.concat([
    encodeFieldVarint(1, sec),
    ...(nanos > 0 ? [encodeFieldVarint(2, nanos)] : [])
  ]);
}

function createConvDb(dbPath, { genMeta = [], steps = [] } = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE steps (
      idx INTEGER PRIMARY KEY,
      step_type INTEGER NOT NULL DEFAULT 0,
      status INTEGER NOT NULL DEFAULT 0,
      has_subtrajectory NUMERIC NOT NULL DEFAULT false,
      metadata BLOB,
      error_details BLOB,
      permissions BLOB,
      task_details BLOB,
      render_info BLOB,
      step_payload BLOB,
      step_format INTEGER NOT NULL DEFAULT 0
    );
  `);

  const insGm = db.prepare('INSERT INTO gen_metadata (idx, data, size) VALUES (?, ?, ?)');
  genMeta.forEach((gm, idx) => {
    const inner = Buffer.concat([
      encodeFieldVarint(3, gm.modelId),
      encodeFieldText(19, gm.slug),
      encodeFieldText(21, gm.label)
    ]);
    const root = encodeFieldBytes(1, inner);
    insGm.run(idx, root, root.length);
  });

  const insStep = db.prepare('INSERT INTO steps (idx, step_type, status, metadata, step_payload) VALUES (?, ?, 3, ?, ?)');
  for (const st of steps) {
    const metaParts = [
      encodeFieldBytes(1, encodeTimestampMs(st.createdMs))
    ];
    if (st.firstTokenMs) metaParts.push(encodeFieldBytes(6, encodeTimestampMs(st.firstTokenMs)));
    if (st.genDoneMs) metaParts.push(encodeFieldBytes(7, encodeTimestampMs(st.genDoneMs)));
    if (st.completedMs) metaParts.push(encodeFieldBytes(8, encodeTimestampMs(st.completedMs)));
    if (st.modelId) metaParts.push(encodeFieldVarint(11, st.modelId));
    if (st.usage) {
      const u = Buffer.concat([
        encodeFieldVarint(1, st.usage.modelId || st.modelId || 0),
        encodeFieldVarint(2, st.usage.inp || 0),
        encodeFieldVarint(3, st.usage.out || 0),
        encodeFieldVarint(5, st.usage.cache || 0),
        encodeFieldVarint(9, st.usage.think || 0)
      ]);
      metaParts.push(encodeFieldBytes(9, u));
    }
    let payload = null;
    if (st.errorText) {
      const innerErr = encodeFieldText(1, st.errorText);
      const wrap = encodeFieldBytes(3, innerErr);
      payload = encodeFieldBytes(24, wrap);
    }
    insStep.run(st.idx, st.stepType, Buffer.concat(metaParts), payload);
  }
  db.close();
}

test('formatSpeedDuration and formatSpeedTps format edge cases cleanly', () => {
  assert.equal(formatSpeedDuration(-1), '—');
  assert.equal(formatSpeedDuration(0), '0s');
  assert.equal(formatSpeedDuration(85), '85ms');
  assert.equal(formatSpeedDuration(1400), '1.4s');
  assert.equal(formatSpeedDuration(14000), '14s');
  assert.equal(formatSpeedDuration(72000), '1m 12s');
  assert.equal(formatSpeedTps(0), '—');
  assert.equal(formatSpeedTps(52.44), '52.4 tok/s');
});

test('extractConversationSpeedFromDb extracts TTFT, stream, tool execution, and errors accurately', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-speed-db-'));
  try {
    const dbPath = join(dir, 'conv-1.db');
    const base = new Date(2026, 11, 7, 10, 0, 0).getTime();

    createConvDb(dbPath, {
      genMeta: [
        { modelId: 1532, slug: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' },
        { modelId: 1530, slug: 'gemini-4-hydrogen-tiered-high', label: 'Gemini 4 Hydrogen (High)' }
      ],
      steps: [
        {
          idx: 1,
          stepType: 15,
          createdMs: base,
          firstTokenMs: base + 4000,
          genDoneMs: base + 10000,
          completedMs: base + 10000,
          modelId: 1532,
          usage: { modelId: 1532, inp: 1000, cache: 9000, out: 600, think: 200 }
        },
        {
          // Local tool: createdMs is while LLM was streaming, genDoneMs is when tool starts executing, completedMs is finish
          idx: 2,
          stepType: 132,
          createdMs: base + 7000,
          firstTokenMs: base + 10000,
          genDoneMs: base + 10000,
          completedMs: base + 10850
        },
        {
          idx: 3,
          stepType: 15,
          createdMs: base + 11000,
          firstTokenMs: base + 14000,
          genDoneMs: base + 19000,
          completedMs: base + 19000,
          modelId: 1530,
          usage: { modelId: 1530, inp: 500, cache: 9500, out: 400, think: 100 }
        },
        {
          idx: 4,
          stepType: 17,
          createdMs: base + 20000,
          errorText: 'API error (attempt 1): streamGenerateContent EOF'
        }
      ]
    });

    const parsed = extractConversationSpeedFromDb(dbPath);
    assert.equal(parsed.src, 'db');
    assert.equal(parsed.llm.length, 2);
    assert.equal(parsed.tools.length, 1);
    assert.equal(parsed.errors.length, 1);

    // Step 1: totalMs=10000, ttft=4000, stream=6000, out=600
    assert.equal(parsed.llm[0][1], 10000);
    assert.equal(parsed.llm[0][2], 4000);
    assert.equal(parsed.llm[0][3], 6000);
    assert.equal(parsed.llm[0][4], 600);

    // Tool duration = completedMs - genDoneMs = 850ms (NOT completedMs - createdMs = 3850ms)
    assert.equal(parsed.tools[0][1], 850);

    // Error text
    assert.match(parsed.errors[0][1], /streamGenerateContent EOF/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractConversationSpeedFromTranscript falls back cleanly on JSONL logs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-speed-tr-'));
  try {
    const tPath = join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-07T02:00:00Z', content: 'hi' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-07T02:00:00Z', model: 'gemini-4-neon-high', input_tokens: 1000, cache_read_tokens: 9000, output_tokens: 500 }),
      JSON.stringify({ step_index: 2, type: 'GENERIC', created_at: '2026-12-07T02:00:10Z' }),
      JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-07T02:00:12Z', model: 'gemini-4-neon-high', input_tokens: 500, cache_read_tokens: 9500, output_tokens: 300 }),
      JSON.stringify({ step_index: 4, type: 'USER_INPUT', created_at: '2026-12-07T02:05:00Z', content: 'next turn' }),
      JSON.stringify({ step_index: 5, type: 'ERROR_MESSAGE', created_at: '2026-12-07T02:05:02Z', error: 'EOF disconnect' })
    ];
    writeFileSync(tPath, `${lines.join('\n')}\n`, 'utf8');

    const res = extractConversationSpeedFromTranscript(tPath);
    assert.equal(res.src, 'transcript');
    // Step 3 is followed by USER_INPUT, so idle gap until next user turn is ignored
    assert.equal(res.llm.length, 1);
    assert.equal(res.llm[0][1], 10000);
    assert.equal(res.llm[0][2], -1);
    assert.equal(res.tools.length, 1);
    assert.equal(res.tools[0][1], 2000);
    assert.equal(res.errors.length, 1);
    assert.match(res.errors[0][1], /EOF disconnect/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('summarizeSpeedSamples computes weighted TPS, percentiles, buckets, models, and diagnosis', () => {
  const base = new Date(2026, 11, 7, 14, 0, 0).getTime();
  const nowMs = new Date(2026, 11, 7, 16, 30, 0).getTime();

  const res = summarizeSpeedSamples({
    llm: [
      { at: base, totalMs: 10000, ttftMs: 4000, streamMs: 6000, out: 600, inp: 1000, cache: 9000, think: 200, modelKey: 'gemini-4-neon-high', modelLabel: 'Gemini 4 Neon (High)', stepIdx: 1, conversationId: 'c1' },
      { at: nowMs - 20 * 60 * 1000, totalMs: 20000, ttftMs: 10000, streamMs: 10000, out: 400, inp: 1000, cache: 9000, think: 100, modelKey: 'gemini-4-hydrogen-high', modelLabel: 'Gemini 4 Hydrogen (High)', stepIdx: 2, conversationId: 'c1' },
      { at: nowMs - 10 * 60 * 1000, totalMs: 20000, ttftMs: 10000, streamMs: 10000, out: 400, inp: 1000, cache: 9000, think: 100, modelKey: 'gemini-4-hydrogen-high', modelLabel: 'Gemini 4 Hydrogen (High)', stepIdx: 3, conversationId: 'c2' },
      { at: nowMs - 5 * 60 * 1000, totalMs: 20000, ttftMs: 10000, streamMs: 10000, out: 400, inp: 1000, cache: 9000, think: 100, modelKey: 'gemini-4-hydrogen-high', modelLabel: 'Gemini 4 Hydrogen (High)', stepIdx: 4, conversationId: 'c2' }
    ],
    tools: [
      { at: base + 10000, toolMs: 900, conversationId: 'c1' }
    ],
    errors: [
      { at: nowMs - 3 * 60 * 1000, message: 'API error: EOF', conversationId: 'c2' }
    ],
    titlesById: new Map([['c1', 'Chat One'], ['c2', 'Chat Two']]),
    range: 'today',
    scope: 'all',
    nowMs
  });

  // Weighted effectiveTps = 1800 / 70s = 25.7
  assert.equal(res.summary.llmCount, 4);
  assert.equal(res.summary.conversationCount, 2);
  assert.equal(res.summary.effectiveTps, 25.7);
  // Weighted streamTps = 1800 / 36s = 50.0
  assert.equal(res.summary.streamTps, 50);
  assert.equal(res.summary.medianLatencyMs, 20000);
  assert.equal(res.summary.medianToolMs, 900);
  assert.equal(res.summary.errorCount, 1);
  assert.equal(res.summary.status, 'slow');
  assert.equal(res.buckets.length, 2); // 14:00 and 16:00
  assert.equal(res.models.length, 2);
  assert.equal(res.models[0].modelKey, 'gemini-4-hydrogen-high');
  assert.equal(res.recentErrors[0].conversationTitle, 'Chat Two');
  assert.equal(res.slowestSteps[0].totalMs, 20000);
});

test('createSpeedStatsStore handles caching, WAL invalidation, titles DB, and current-scope isolation', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-speed-store-'));
  const dataDir = join(root, 'data');
  const appDataDir = join(root, 'app');
  const convDir = join(appDataDir, 'conversations');
  const brainDir = join(appDataDir, 'brain');
  mkdirSync(convDir, { recursive: true });
  mkdirSync(brainDir, { recursive: true });

  try {
    const nowMs = new Date(2026, 11, 7, 16, 0, 0).getTime();
    const todayTs = new Date(2026, 11, 7, 15, 0, 0).getTime();
    const oldTs = new Date(2026, 11, 5, 10, 0, 0).getTime();

    // Summary DB with titles
    const sumDb = new DatabaseSync(join(appDataDir, 'conversation_summaries.db'));
    sumDb.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT)');
    sumDb.prepare('INSERT INTO conversation_summaries VALUES (?, ?)').run('conv-today', 'Today Task');
    sumDb.prepare('INSERT INTO conversation_summaries VALUES (?, ?)').run('conv-old', 'Old Task');
    sumDb.close();

    createConvDb(join(convDir, 'conv-today.db'), {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' }],
      steps: [{
        idx: 1, stepType: 15, createdMs: todayTs, firstTokenMs: todayTs + 3000, genDoneMs: todayTs + 9000, completedMs: todayTs + 9000,
        modelId: 1532, usage: { modelId: 1532, inp: 1000, cache: 9000, out: 540 }
      }]
    });
    createConvDb(join(convDir, 'conv-old.db'), {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' }],
      steps: [{
        idx: 1, stepType: 15, createdMs: oldTs, firstTokenMs: oldTs + 2000, genDoneMs: oldTs + 6000, completedMs: oldTs + 6000,
        modelId: 1532, usage: { modelId: 1532, inp: 1000, cache: 9000, out: 300 }
      }]
    });
    // Set old mtime on conv-old.db so lazy cutoff skips opening it on 'today' query
    const oldSec = oldTs / 1000;
    utimesSync(join(convDir, 'conv-old.db'), oldSec, oldSec);

    const store = createSpeedStatsStore(dataDir, { appDataDir, now: () => nowMs });
    const todayStats = store.getStats({ range: 'today', scope: 'all' });
    assert.equal(todayStats.ok, true);
    assert.equal(todayStats.summary.llmCount, 1);
    assert.equal(todayStats.summary.effectiveTps, 60);
    assert.equal(todayStats.slowestSteps[0].conversationTitle, 'Today Task');

    // Expand to 7d picks up conv-old.db too
    const weekStats = store.getStats({ range: '7d', scope: 'all', force: true });
    assert.equal(weekStats.summary.llmCount, 2);
    assert.equal(weekStats.summary.conversationCount, 2);

    // Current scope isolates to conv-old
    const curStats = store.getStats({ scope: 'current', conversationId: 'conv-old' });
    assert.equal(curStats.summary.llmCount, 1);
    assert.equal(curStats.slowestSteps[0].conversationTitle, 'Old Task');
    assert.equal(curStats.buckets[0].label, '#1');

    // Modify conv-today.db and verify cache invalidates on force
    createConvDb(join(convDir, 'conv-today-updated.db'), {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' }],
      steps: [{
        idx: 1, stepType: 15, createdMs: todayTs + 1000, firstTokenMs: todayTs + 4000, genDoneMs: todayTs + 10000, completedMs: todayTs + 10000,
        modelId: 1532, usage: { modelId: 1532, inp: 1000, cache: 9000, out: 450 }
      }]
    });
    const afterAdd = store.getStats({ range: 'today', scope: 'all', force: true });
    assert.equal(afterAdd.summary.llmCount, 2);

    // Reload store from persisted speed-stats.json
    const reloaded = createSpeedStatsStore(dataDir, { appDataDir, now: () => nowMs });
    const cachedToday = reloaded.getStats({ range: 'today', scope: 'all' });
    assert.equal(cachedToday.summary.llmCount, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('classifySpeedError distinguishes server capacity errors from network disconnects', () => {
  assert.deepEqual(
    classifySpeedError('API error (attempt 1): transport error (Unavailable, HTTP 503): No capacity available for model gemini-4-neon-high'),
    { category: 'server', label: '服务端繁忙' }
  );
  assert.deepEqual(
    classifySpeedError('API error: HTTP 429 RESOURCE_EXHAUSTED'),
    { category: 'server', label: '服务端繁忙' }
  );
  assert.deepEqual(
    classifySpeedError('API error (attempt 1): request failed: Post "https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse": EOF'),
    { category: 'network', label: '链路断连' }
  );
  assert.deepEqual(
    classifySpeedError('API error (attempt 1): request failed: Post "https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse": EOF2\'7baf479b-55ad-4b12-ad4a-4235bbe1cbbc-57'),
    { category: 'network', label: '链路断连' }
  );
  assert.deepEqual(
    classifySpeedError('read tcp 198.18.0.1:53313->198.18.0.48:443: read: connection reset by peer'),
    { category: 'network', label: '链路断连' }
  );
  assert.deepEqual(
    classifySpeedError('net/http: TLS handshake timeout'),
    { category: 'network', label: '链路断连' }
  );
  assert.deepEqual(
    classifySpeedError('unexpected unknown failure'),
    { category: 'other', label: '其他异常' }
  );
});

test('summarizeSpeedSamples breaks down errors and avoids false drops on model switches', () => {
  const nowMs = new Date(2026, 11, 7, 16, 30, 0).getTime();
  const earlierAt = nowMs - 2 * 60 * 60 * 1000;
  const recentAt = nowMs - 15 * 60 * 1000;

  const mkStep = (at, modelKey, modelLabel, out, totalMs, ttftMs = 5000) => ({
    at,
    totalMs,
    ttftMs,
    streamMs: Math.max(1000, totalMs - ttftMs),
    out,
    inp: 1000,
    cache: 9000,
    think: 100,
    modelKey,
    modelLabel,
    stepIdx: 1,
    conversationId: 'c1'
  });

  // 1. Mixed errors + model switch (no earlier Neon steps)
  const switchRes = summarizeSpeedSamples({
    llm: [
      ...Array.from({ length: 8 }, (_, i) => mkStep(earlierAt + i * 1000, 'gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)', 1000, 10000)),
      ...Array.from({ length: 5 }, (_, i) => mkStep(recentAt + i * 1000, 'gemini-4-neon-high', 'Gemini 4 Neon (High)', 500, 10000))
    ],
    errors: [
      { at: recentAt + 1000, message: 'API error (attempt 1): Post "...": EOF', conversationId: 'c1' },
      { at: recentAt + 2000, message: 'API error (attempt 2): read tcp 198.18.0.1:1234->198.18.0.48:443: EOF', conversationId: 'c1' },
      { at: recentAt + 3000, message: 'transport error (Unavailable, HTTP 503): No capacity available', conversationId: 'c1' }
    ],
    titlesById: new Map([['c1', 'Chat']]),
    range: 'today',
    scope: 'all',
    nowMs
  });

  assert.deepEqual(switchRes.summary.errorBreakdown, { network: 2, server: 1, other: 0 });
  assert.match(switchRes.summary.diagnosis, /检测到 3 次 API 异常（链路断连 2 · 服务端繁忙 1）/);
  assert.doesNotMatch(switchRes.summary.diagnosis, /下降/);
  assert.match(switchRes.summary.diagnosis, /近 1 小时主力模型切换为 Gemini 4 Neon \(High\)/);
  assert.equal(switchRes.recentErrors[0].category, 'server');
  assert.equal(switchRes.recentErrors[0].categoryLabel, '服务端繁忙');
  assert.equal(switchRes.summary.latestModelKey, 'gemini-4-neon-high');
  assert.equal(switchRes.summary.latestModelLabel, 'Gemini 4 Neon (High)');
  assert.equal(switchRes.recentErrors[1].category, 'network');
  assert.equal(switchRes.recentErrors[1].categoryLabel, '链路断连');

  // 2. Same-model drop with TTFT jump
  const sameDropRes = summarizeSpeedSamples({
    llm: [
      ...Array.from({ length: 6 }, (_, i) => mkStep(earlierAt + i * 1000, 'gemini-4-neon-high', 'Gemini 4 Neon (High)', 600, 10000, 5000)),
      ...Array.from({ length: 4 }, (_, i) => mkStep(recentAt + i * 1000, 'gemini-4-neon-high', 'Gemini 4 Neon (High)', 400, 10000, 9000))
    ],
    range: 'today',
    scope: 'all',
    nowMs
  });
  assert.match(sameDropRes.summary.diagnosis, /近 1 小时 Gemini 4 Neon \(High\) 有效输出 40 tok\/s（同模型较此前 60 tok\/s 下降 33%，首字 \+4s）/);

  // 3. Same-model stable despite mix shift
  const mixShiftRes = summarizeSpeedSamples({
    llm: [
      ...Array.from({ length: 10 }, (_, i) => mkStep(earlierAt + i * 1000, 'gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)', 1000, 10000)),
      ...Array.from({ length: 5 }, (_, i) => mkStep(earlierAt + 20000 + i * 1000, 'gemini-4-neon-high', 'Gemini 4 Neon (High)', 500, 10000)),
      mkStep(recentAt, 'gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)', 1000, 10000),
      ...Array.from({ length: 6 }, (_, i) => mkStep(recentAt + 1000 + i * 1000, 'gemini-4-neon-high', 'Gemini 4 Neon (High)', 500, 10000))
    ],
    range: 'today',
    scope: 'all',
    nowMs
  });
  assert.doesNotMatch(mixShiftRes.summary.diagnosis, /下降/);
  assert.doesNotMatch(mixShiftRes.summary.diagnosis, /切换为/);
});

test('formatContextTokens and contextAlert advise /compact on heavy conversations and ranges', () => {
  assert.equal(formatContextTokens(0), '');
  assert.equal(formatContextTokens(500), '500');
  assert.equal(formatContextTokens(245400), '245k');
  assert.equal(formatContextTokens(1250000), '1.3M');

  const nowMs = new Date(2026, 11, 8, 14, 0, 0).getTime();
  const mkPromptStep = (at, inp, cache) => ({
    at,
    totalMs: 10000,
    ttftMs: 5000,
    streamMs: 5000,
    out: 400,
    inp,
    cache,
    think: 100,
    modelKey: 'gemini-4-hydrogen-high',
    modelLabel: 'Gemini 4 Hydrogen (High)',
    stepIdx: 1,
    conversationId: 'c-ctx'
  });

  // 1. Current scope below 200k -> no alert
  const lightCur = summarizeSpeedSamples({
    llm: [mkPromptStep(nowMs - 5000, 10000, 150000)],
    range: 'all',
    scope: 'current',
    nowMs
  });
  assert.equal(lightCur.summary.contextAlert, null);

  // 2. Current scope >= 200k -> warn alert; >= 300k -> high alert
  const warnCur = summarizeSpeedSamples({
    llm: [mkPromptStep(nowMs - 5000, 5400, 240000)],
    range: 'all',
    scope: 'current',
    nowMs
  });
  assert.equal(warnCur.summary.contextAlert?.scope, 'current');
  assert.equal(warnCur.summary.contextAlert?.level, 'warn');
  assert.equal(warnCur.summary.contextAlert?.formattedTokens, '245k');
  assert.match(warnCur.summary.contextAlert?.message || '', /\/compact/);

  const highCur = summarizeSpeedSamples({
    llm: [mkPromptStep(nowMs - 5000, 10000, 340000)],
    range: 'all',
    scope: 'current',
    nowMs
  });
  assert.equal(highCur.summary.contextAlert?.level, 'high');
  assert.equal(highCur.summary.contextAlert?.formattedTokens, '350k');

  // 3. All scope with no heavy active conversation, >= 25% steps >= 200k (min 3) -> range alert
  const rangeHeavy = summarizeSpeedSamples({
    llm: [
      mkPromptStep(nowMs - 40000, 5000, 210000),
      mkPromptStep(nowMs - 30000, 5000, 220000),
      mkPromptStep(nowMs - 20000, 5000, 260000),
      mkPromptStep(nowMs - 10000, 5000, 50000)
    ],
    range: 'today',
    scope: 'all',
    nowMs
  });
  assert.equal(rangeHeavy.summary.contextAlert?.scope, 'all');
  assert.match(rangeHeavy.summary.contextAlert?.message || '', /≥200k.*\/compact/);

  // 4. Store integration: scope='all' with heavy active conversationId surfaces current conversation alert
  const root = mkdtempSync(join(tmpdir(), 'agy-speed-ctx-'));
  const dataDir = join(root, 'data');
  const appDataDir = join(root, 'app');
  const convDir = join(appDataDir, 'conversations');
  mkdirSync(convDir, { recursive: true });
  try {
    createConvDb(join(convDir, 'conv-heavy.db'), {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (High)' }],
      steps: [{
        idx: 1,
        stepType: 15,
        createdMs: nowMs - 60000,
        firstTokenMs: nowMs - 50000,
        genDoneMs: nowMs - 40000,
        completedMs: nowMs - 40000,
        modelId: 1532,
        usage: { modelId: 1532, inp: 10000, cache: 250000, out: 500 }
      }]
    });
    const store = createSpeedStatsStore(dataDir, { appDataDir, now: () => nowMs });
    const stats = store.getStats({ range: 'today', scope: 'all', conversationId: 'conv-heavy' });
    assert.equal(stats.summary.contextAlert?.scope, 'current');
    assert.equal(stats.summary.contextAlert?.formattedTokens, '260k');

    // 5. Updating/compacting an already-cached active conversation clears stale alert even in scope='all' + range='today'
    const yesterdayMs = nowMs - 36 * 60 * 60 * 1000;
    const oldDbPath = join(convDir, 'conv-compacted.db');
    createConvDb(oldDbPath, {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (High)' }],
      steps: [{
        idx: 1,
        stepType: 15,
        createdMs: yesterdayMs - 10000,
        firstTokenMs: yesterdayMs - 5000,
        genDoneMs: yesterdayMs,
        completedMs: yesterdayMs,
        modelId: 1532,
        usage: { modelId: 1532, inp: 10000, cache: 250000, out: 500 }
      }]
    });
    const yDate = new Date(yesterdayMs);
    utimesSync(oldDbPath, yDate, yDate);

    const beforeCompact = store.getStats({ range: 'today', scope: 'all', conversationId: 'conv-compacted' });
    assert.equal(beforeCompact.summary.contextAlert?.scope, 'current');
    assert.equal(beforeCompact.summary.contextAlert?.formattedTokens, '260k');

    // Rewrite DB with compacted prompt tokens while keeping mtime in yesterday (before today's cutoffMs)
    rmSync(oldDbPath, { force: true });
    createConvDb(oldDbPath, {
      genMeta: [{ modelId: 1532, slug: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (High)' }],
      steps: [{
        idx: 1,
        stepType: 15,
        createdMs: yesterdayMs - 10000,
        firstTokenMs: yesterdayMs - 5000,
        genDoneMs: yesterdayMs,
        completedMs: yesterdayMs,
        modelId: 1532,
        usage: { modelId: 1532, inp: 10000, cache: 40000, out: 500 }
      }]
    });
    const yDate2 = new Date(yesterdayMs + 60000);
    utimesSync(oldDbPath, yDate2, yDate2);
    const afterCompact = store.getStats({ range: 'today', scope: 'all', conversationId: 'conv-compacted' });
    assert.equal(afterCompact.summary.contextAlert, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('codex review fixes: URL stripping in error classification, unknown model exclusion, and suppressCurrentContextAlert', () => {
  assert.deepEqual(classifySpeedError('Post https://api.internal/v1: EOF'), {
    category: 'network',
    label: '链路断连'
  });

  const nowMs = Date.UTC(2026, 11, 7, 16, 0, 0);
  const mkUnknown = (at, out, totalMs) => ({
    at,
    totalMs,
    ttftMs: 1000,
    streamMs: totalMs - 1000,
    out,
    inp: 1000,
    cache: 5000,
    think: 0,
    modelKey: 'unknown',
    modelLabel: '未知模型',
    stepIdx: 1,
    conversationId: 'c-unk'
  });

  const unkTrend = summarizeSpeedSamples({
    llm: [
      mkUnknown(nowMs - 4 * 3600000, 1000, 10000),
      mkUnknown(nowMs - 3.9 * 3600000, 1000, 10000),
      mkUnknown(nowMs - 3.8 * 3600000, 1000, 10000),
      mkUnknown(nowMs - 3.7 * 3600000, 1000, 10000),
      mkUnknown(nowMs - 3.6 * 3600000, 1000, 10000),
      mkUnknown(nowMs - 300000, 200, 10000),
      mkUnknown(nowMs - 200000, 200, 10000),
      mkUnknown(nowMs - 100000, 200, 10000)
    ],
    range: 'today',
    scope: 'all',
    nowMs
  });
  assert.doesNotMatch(unkTrend.summary.diagnosis, /同模型/);

  const suppressed = summarizeSpeedSamples({
    llm: [{
      at: nowMs - 5000,
      totalMs: 5000,
      ttftMs: 1000,
      streamMs: 4000,
      out: 200,
      inp: 10000,
      cache: 250000,
      think: 0,
      modelKey: 'gemini-4-neon-high',
      modelLabel: 'Gemini 4 Neon (High)',
      stepIdx: 1,
      conversationId: 'c-sup'
    }],
    range: 'all',
    scope: 'current',
    nowMs,
    suppressCurrentContextAlert: true
  });
  assert.equal(suppressed.summary.contextAlert, null);
});
