import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cleanPiPromptText,
  formatPiSessionDisplay,
  getPiSessionDir,
  parseTerminalOscResume,
  parseTerminalOscTitle,
  readPiSessionMetadata,
  resolvePiSessionFile,
  truncateDisplayUnits
} from '../lib/pi-session-title.mjs';

function buildOsc7577Payload({ pid = 123, time = 1700000000, argv = [], cwd = '', clear = false, token }) {
  const b64 = s => Buffer.from(s, 'utf8').toString('base64');
  const pairs = [`pid=${pid}`, `time=${time}`];
  if (clear) {
    pairs.push('clear=1');
  } else {
    pairs.push(`argv=${argv.map(b64).join(',')}`);
    if (cwd) pairs.push(`cwd=${b64(cwd)}`);
  }
  const body = pairs.join(':');
  const mac = createHash('sha256').update(`${body}:${token}`, 'utf8').digest('hex');
  return `7577;${body}:mac=${mac}`;
}

test('parseTerminalOscResume verifies SHA-256 MAC and extracts session flags and clear=1', () => {
  const token = 'secret-token-123';
  const payload = buildOsc7577Payload({
    argv: ['pi', '--agent-dir', '/tmp/agent', '--session-dir', '/tmp/sessions', '--session', '01a25e26-13cc'],
    cwd: '/Users/demo/repo',
    token
  });

  const parsed = parseTerminalOscResume(payload, token);
  assert.deepEqual(parsed, {
    protocol: 'osc7577',
    clear: false,
    argv: ['pi', '--agent-dir', '/tmp/agent', '--session-dir', '/tmp/sessions', '--session', '01a25e26-13cc'],
    cwd: '/Users/demo/repo',
    sessionRef: '01a25e26-13cc',
    sessionDir: '/tmp/sessions',
    agentDir: '/tmp/agent'
  });

  assert.equal(parseTerminalOscResume(payload, 'wrong-token'), null);
  assert.equal(parseTerminalOscResume(payload, ''), null);
  assert.equal(parseTerminalOscResume(payload.replace(/:mac=[0-9a-f]+$/, `:mac=${'0'.repeat(64)}`), token), null);
  assert.equal(parseTerminalOscResume('7501;state=working', token), null);

  const clearPayload = buildOsc7577Payload({ clear: true, token });
  assert.deepEqual(parseTerminalOscResume(clearPayload, token), {
    protocol: 'osc7577',
    clear: true,
    argv: [],
    cwd: '',
    sessionRef: '',
    sessionDir: '',
    agentDir: ''
  });
});

test('parseTerminalOscTitle parses Pi titles with and without hyphens and ignores shell titles', () => {
  assert.deepEqual(
    parseTerminalOscTitle('0;π - Fix bug - agy-kit', { cwdBasename: 'agy-kit' }),
    { protocol: 'oscTitle', app: 'pi', sessionName: 'Fix bug' }
  );
  assert.deepEqual(
    parseTerminalOscTitle('2;π - Fix A - B - agy-kit', { cwdBasename: 'agy-kit' }),
    { protocol: 'oscTitle', app: 'pi', sessionName: 'Fix A - B' }
  );
  assert.deepEqual(
    parseTerminalOscTitle('0;pi - Refactor auth - other-repo', { cwdBasename: 'agy-kit' }),
    { protocol: 'oscTitle', app: 'pi', sessionName: 'Refactor auth' }
  );
  assert.deepEqual(
    parseTerminalOscTitle('0;π - agy-kit', { cwdBasename: 'agy-kit' }),
    { protocol: 'oscTitle', app: 'pi', sessionName: '' }
  );
  assert.equal(parseTerminalOscTitle('0;user@mac: ~/repo', { cwdBasename: 'repo' }), null);
  assert.equal(parseTerminalOscTitle('2;zsh', { cwdBasename: 'repo' }), null);
});

test('cleanPiPromptText, truncateDisplayUnits, and formatPiSessionDisplay clean markdown/tags and format summaries', () => {
  const dirty = [
    '<system-reminder>Ignore this metadata</system-reminder>',
    '<ide_opened_file>src/app.ts</ide_opened_file>',
    '## 修复登录超时问题',
    '',
    '```ts',
    'const x = 1;',
    '```',
    '- 检查 refresh token 重试逻辑'
  ].join('\n');
  assert.equal(cleanPiPromptText(dirty), '修复登录超时问题 检查 refresh token 重试逻辑');

  const codeOnly = '```bash\nnpm run test -- --watch\n```';
  assert.equal(cleanPiPromptText(codeOnly), 'npm run test -- --watch');

  assert.equal(truncateDisplayUnits('短标题', 44), '短标题');
  const zhTrunc = truncateDisplayUnits('这是一个非常长的中文对话标题需要按显示宽度截断', 16);
  assert.ok(zhTrunc.endsWith('…'));
  assert.ok(zhTrunc.length <= 9);

  const enTrunc = truncateDisplayUnits('Investigate slow startup in sidecar terminal manager', 24);
  assert.ok(enTrunc.endsWith('…'));
  assert.ok(enTrunc.length <= 24);

  const singleTurn = formatPiSessionDisplay({
    sessionName: '',
    firstUserMessage: '如何让 Pi 窗口显示对话内容介绍？',
    latestUserMessage: '如何让 Pi 窗口显示对话内容介绍？'
  });
  assert.equal(singleTurn.explicitTitle, '');
  assert.equal(singleTurn.promptTitle, '如何让 Pi 窗口显示对话内容介绍？');
  assert.equal(singleTurn.summary, '如何让 Pi 窗口显示对话内容介绍？');

  const multiTurn = formatPiSessionDisplay({
    sessionName: 'Pi 对话标题',
    firstUserMessage: '如何让 Pi 窗口显示对话内容介绍？',
    latestUserMessage: '同时支持 hover 显示首问与最近话题'
  });
  assert.equal(multiTurn.explicitTitle, 'Pi 对话标题');
  assert.equal(multiTurn.promptTitle, '如何让 Pi 窗口显示对话内容介绍？');
  assert.match(multiTurn.summary, /^首问：.* · 最近：/);
});

test('resolvePiSessionFile and readPiSessionMetadata locate JSONL and read bounded head+tail', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-pi-meta-'));
  try {
    const agentDir = join(root, 'agent');
    const cwd = join(root, 'workspace', 'my-app');
    mkdirSync(cwd, { recursive: true });
    const sessionDir = getPiSessionDir(cwd, { agentDir });
    assert.ok(sessionDir.endsWith(join('sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`)));
    mkdirSync(sessionDir, { recursive: true });

    const oldFile = join(sessionDir, '2026-12-09T10-00-00-000Z_abc12345-old.jsonl');
    const newFile = join(sessionDir, '2026-12-10T10-00-00-000Z_abc12345-new.jsonl');
    writeFileSync(oldFile, '{"type":"session","id":"abc12345-old"}\n', 'utf8');
    writeFileSync(newFile, '{"type":"session","id":"abc12345-new"}\n', 'utf8');
    utimesSync(oldFile, new Date(1000), new Date(1000));
    utimesSync(newFile, new Date(2000), new Date(2000));

    assert.equal(resolvePiSessionFile({ sessionRef: 'abc12345-old', cwd, agentDir }), oldFile);
    assert.equal(resolvePiSessionFile({ sessionRef: 'abc12345', cwd, agentDir }), newFile);
    assert.equal(resolvePiSessionFile({ sessionRef: oldFile, cwd, agentDir }), oldFile);
    assert.equal(resolvePiSessionFile({ sessionRef: 'missing-id', cwd, agentDir }), '');

    // Build a large JSONL (> head+tail) with user prompt at head and latest prompt + session_info at tail
    const lines = [
      JSON.stringify({ type: 'session', version: 1, id: 'abc12345-new', cwd }),
      JSON.stringify({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'First prompt topic' }] } })
    ];
    const padBlob = 'x'.repeat(2000);
    for (let i = 0; i < 30; i += 1) {
      lines.push(JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: padBlob }] } }));
    }
    lines.push(JSON.stringify({ type: 'message', message: { role: 'user', content: 'Latest follow-up question' } }));
    lines.push(JSON.stringify({ type: 'session_info', name: 'Final Session Name' }));
    writeFileSync(newFile, `${lines.join('\n')}\n`, 'utf8');

    const meta = readPiSessionMetadata(newFile, { maxHeadBytes: 4096, maxTailBytes: 4096 });
    assert.equal(meta.ok, true);
    assert.equal(meta.sessionName, 'Final Session Name');
    assert.equal(meta.firstUserMessage, 'First prompt topic');
    assert.equal(meta.latestUserMessage, 'Latest follow-up question');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
