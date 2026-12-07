import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  analyzeConversationContext,
  decodeProtoFields,
  detectConversationModelAndLimit,
  findLatestConversationId,
  resolveModelContextLimit
} from '../lib/context-analyzer.mjs';

function encodeVarint(value) {
  let v = BigInt(value);
  const bytes = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

function encodeProtoFieldVarint(fieldNum, value) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(value)]);
}

function encodeProtoFieldBytes(fieldNum, buf) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(buf.length), buf]);
}

test('decodeProtoFields parses nested varints/bytes and tolerates truncated or malformed payloads', () => {
  const inner = encodeProtoFieldVarint(5, 512000);
  const mid = encodeProtoFieldBytes(2, inner);
  const root = encodeProtoFieldBytes(10, mid);

  const decodedRoot = decodeProtoFields(new Uint8Array(root));
  const decodedMid = decodeProtoFields(decodedRoot.get(10)[0]);
  const decodedInner = decodeProtoFields(decodedMid.get(2)[0]);
  assert.equal(decodedInner.get(5)[0], 512000);

  // Truncated varint & oversized length-delimited field should not throw
  assert.doesNotThrow(() => decodeProtoFields(new Uint8Array([0x80, 0x80])));
  assert.doesNotThrow(() => decodeProtoFields(new Uint8Array([0x12, 0xff, 0x01, 0xaa])));
  assert.equal(decodeProtoFields(new Uint8Array([])).size, 0);
});

test('resolveModelContextLimit maps model ceilings, explicit antigravity caps, and overflow guard', () => {
  const neon = resolveModelContextLimit('gemini-4-neon-high');
  assert.equal(neon.modelId, 'gemini-4-neon-high');
  assert.equal(neon.contextLimit, 512000);
  assert.equal(neon.modelMaxTokens, 1048576);
  assert.equal(neon.limitSource, 'antigravity-default');

  const orch = resolveModelContextLimit('gemini-pro-orchestrator');
  assert.equal(orch.contextLimit, 512000);

  const claude45 = resolveModelContextLimit('claude-sonnet-4-5');
  assert.equal(claude45.modelMaxTokens, 200000);
  assert.equal(claude45.contextLimit, 200000);

  const gptOss = resolveModelContextLimit('gpt-oss-120b-medium');
  assert.equal(gptOss.modelMaxTokens, 131072);
  assert.equal(gptOss.contextLimit, 131072);

  const explicit = resolveModelContextLimit('gemini-3.6-flash-high', 320000);
  assert.equal(explicit.contextLimit, 320000);
  assert.equal(explicit.limitSource, 'antigravity');

  const observed = resolveModelContextLimit('gemini-3.6-flash-high', 0, 290000);
  assert.equal(observed.contextLimit, 512000);
  assert.equal(observed.limitSource, 'antigravity-observed');
});

test('detectConversationModelAndLimit decodes executor_metadata protobuf from SQLite DB', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ctx-db-'));
  try {
    mkdirSync(join(dir, 'conversations'), { recursive: true });
    const convId = 'conv-sqlite-test-1';
    const dbPath = join(dir, 'conversations', `${convId}.db`);
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE executor_metadata (data BLOB);');
    const payload = encodeProtoFieldBytes(10, encodeProtoFieldBytes(2, encodeProtoFieldVarint(5, 512000)));
    db.prepare('INSERT INTO executor_metadata (data) VALUES (?)').run(payload);
    db.close();

    const detected = detectConversationModelAndLimit(dir, convId, 'gemini-4-neon-high');
    assert.equal(detected.agyMaxTokenLimit, 512000);
    assert.equal(detected.modelSlug, 'gemini-4-neon-high');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('analyzeConversationContext computes multi-turn tokens, compaction, heavy tools, deferred savings, and caching', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-ctx-e2e-'));
  try {
    const appDataDir = join(root, 'antigravity');
    const configDir = join(root, 'config');
    const wsDir = join(root, 'workspace');
    const convId = 'conv-e2e-1234';
    const logsDir = join(appDataDir, 'brain', convId, '.system_generated', 'logs');

    mkdirSync(logsDir, { recursive: true });
    mkdirSync(join(appDataDir, 'conversations'), { recursive: true });
    mkdirSync(join(wsDir, '.agents', 'skills', 'alpha'), { recursive: true });
    mkdirSync(join(wsDir, '.agents', 'skills', 'beta'), { recursive: true });
    mkdirSync(join(appDataDir, 'mcp', 'demo-mcp'), { recursive: true });

    const alphaSkillPath = join(wsDir, '.agents', 'skills', 'alpha', 'SKILL.md');
    const betaSkillPath = join(wsDir, '.agents', 'skills', 'beta', 'SKILL.md');
    writeFileSync(alphaSkillPath, '---\nname: alpha\ndescription: Alpha helper\n---\n' + 'alpha body '.repeat(60), 'utf8');
    writeFileSync(betaSkillPath, '---\nname: beta\ndescription: Beta helper\n---\n' + 'beta body '.repeat(120), 'utf8');
    writeFileSync(join(appDataDir, 'mcp', 'demo-mcp', 'tool_a.json'), JSON.stringify({ name: 'tool_a', schema: 'x'.repeat(800) }), 'utf8');

    // Write SQLite DB with explicit 512000 limit
    const db = new DatabaseSync(join(appDataDir, 'conversations', `${convId}.db`));
    db.exec('CREATE TABLE executor_metadata (data BLOB);');
    db.prepare('INSERT INTO executor_metadata (data) VALUES (?)').run(
      encodeProtoFieldBytes(10, encodeProtoFieldBytes(2, encodeProtoFieldVarint(5, 512000)))
    );
    db.close();

    // Missing / invalid conversationId checks
    assert.equal(analyzeConversationContext('', { appDataDir, configDir }).reason, 'no_conversation');
    assert.equal(analyzeConversationContext('../bad', { appDataDir, configDir }).reason, 'invalid_id');
    assert.equal(analyzeConversationContext('missing-conv-999', { appDataDir, configDir }).reason, 'not_found');

    const transcriptPath = join(logsDir, 'transcript_full.jsonl');
    const steps = [
      { step_index: 0, type: 'USER_INPUT', content: 'Please inspect alpha skill and summarize.', created_at: '2026-12-07T01:00:00Z' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        input_tokens: 20000,
        cache_read_tokens: 0,
        output_tokens: 500,
        thinking: 'Checking skill alpha.',
        tool_calls: [{ name: 'read_file', args: { Path: alphaSkillPath } }],
        created_at: '2026-12-07T01:00:02Z'
      },
      { step_index: 2, type: 'GENERIC', content: 'tool result '.repeat(400), created_at: '2026-12-07T01:00:03Z' },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        input_tokens: 8000,
        cache_read_tokens: 20000,
        output_tokens: 1000,
        content: 'Here is the summary.',
        created_at: '2026-12-07T01:00:05Z'
      },
      // Explicit checkpoint compaction dropping context
      {
        step_index: 4,
        type: 'CHECKPOINT',
        input_tokens: 29000,
        cache_read_tokens: 0,
        output_tokens: 600,
        content: 'Compacted summary',
        created_at: '2026-12-07T01:00:06Z'
      },
      {
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        input_tokens: 15000,
        cache_read_tokens: 0,
        output_tokens: 400,
        thinking: 'Continuing after checkpoint.',
        tool_calls: [{ name: 'read_file', args: { Path: alphaSkillPath } }],
        created_at: '2026-12-07T01:00:08Z'
      },
      { step_index: 6, type: 'GENERIC', content: 'heavy output '.repeat(900), created_at: '2026-12-07T01:00:09Z' },
      {
        step_index: 7,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        input_tokens: 4000,
        cache_read_tokens: 18000,
        output_tokens: 600,
        content: 'Done.',
        created_at: '2026-12-07T01:00:10Z'
      }
    ];
    writeFileSync(transcriptPath, steps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf8');

    const res1 = analyzeConversationContext(convId, {
      appDataDir,
      configDir,
      workspaceDirs: [wsDir]
    });

    assert.equal(res1.found, true);
    assert.equal(res1.exact, true);
    assert.equal(res1.model.id, 'gemini-4-neon-high');
    assert.equal(res1.contextLimit, 512000);
    assert.equal(res1.limitSource, 'antigravity');
    assert.equal(res1.usedTokens, 22600); // 4000 + 18000 + 600
    assert.equal(res1.freeTokens, 512000 - 22600);
    assert.equal(res1.level, 'normal');
    assert.equal(res1.compaction.count, 1);
    assert.equal(res1.compaction.totalSavedTokens, 14000); // 29000 - 15000
    assert.equal(res1.cache.cacheHitRatio, 81.8); // 18000 / 22000
    assert.ok(res1.categories.checkpointBuffer > 0);
    assert.ok(res1.details.heavyToolCalls.length >= 1);
    assert.match(res1.details.heavyToolCalls[0].label, /read_file: SKILL\.md/);
    assert.ok(res1.deferred.skills > 0);
    assert.ok(res1.deferred.mcp > 0);

    // Cache hit returns identical object reference when file mtime/size unchanged
    const resCached = analyzeConversationContext(convId, {
      appDataDir,
      configDir,
      workspaceDirs: [wsDir]
    });
    assert.equal(resCached, res1);

    // Implicit compaction (>12% drop without CHECKPOINT) + mtime bump invalidates cache
    const implicitStep = {
      step_index: 8,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon-high',
      input_tokens: 10000,
      cache_read_tokens: 0,
      output_tokens: 200,
      created_at: '2026-12-07T01:00:12Z'
    };
    writeFileSync(
      transcriptPath,
      [...steps, implicitStep].map(s => JSON.stringify(s)).join('\n') + '\n',
      'utf8'
    );
    const future = new Date(Date.now() + 5000);
    utimesSync(transcriptPath, future, future);

    const res2 = analyzeConversationContext(convId, {
      appDataDir,
      configDir,
      workspaceDirs: [wsDir]
    });
    assert.notEqual(res2, res1);
    assert.equal(res2.compaction.count, 2);
    assert.equal(res2.usedTokens, 10200);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('findLatestConversationId returns the conversation ID with newest transcript', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-ctx-latest-'));
  try {
    assert.equal(findLatestConversationId({ appDataDir: root }), '');

    const c1 = join(root, 'brain', 'conv-older', '.system_generated', 'logs');
    const c2 = join(root, 'brain', 'conv-newer', '.system_generated', 'logs');
    mkdirSync(c1, { recursive: true });
    mkdirSync(c2, { recursive: true });
    const p1 = join(c1, 'transcript.jsonl');
    const p2 = join(c2, 'transcript_full.jsonl');
    writeFileSync(p1, '{"type":"USER_INPUT"}\n', 'utf8');
    writeFileSync(p2, '{"type":"USER_INPUT"}\n', 'utf8');
    utimesSync(p1, new Date(1000000), new Date(1000000));
    utimesSync(p2, new Date(2000000), new Date(2000000));

    assert.equal(findLatestConversationId({ appDataDir: root }), 'conv-newer');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
