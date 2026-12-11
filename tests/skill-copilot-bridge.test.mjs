import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCdpHost } from '../lib/cdp-host.mjs';
import { createGuideStore } from '../lib/guide-store.mjs';
import { createKitBridgeHandler } from '../lib/kit-bridge.mjs';
import { createSkillCopilotBridge } from '../lib/skill-copilot-bridge.mjs';
import { createUsageStatsStore } from '../lib/usage-stats.mjs';

const VERIFIED_HUB_META = {
  trustedHub: true,
  clientOrigin: 'https://127.0.0.1:42000',
  verifyHub: async () => true
};

test('createSkillCopilotBridge routes Skill Copilot actions and rejects unknown actions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-kit-sc-bridge-'));
  try {
    const guideStore = createGuideStore(dir);
    const usageStore = createUsageStatsStore(dir, { appDataDir: dir });
    let clearedCount = 0;
    const adoptedArgs = [];
    const fakePredictor = {
      runHistoryStore: {
        query(opts) {
          return {
            summary: { totalRuns: 1, okRuns: 1, errorRuns: 0, autoRuns: 1, manualRuns: 0, totalDurationMs: 500, avgDurationMs: 500, totalInputTokens: 100, totalOutputTokens: 20, totalCachedTokens: 0, totalThinkingTokens: 0, totalTokens: 120, exactTokenRuns: 1, estimatedTokenRuns: 0, predictRuns: 1, predictWithHits: 1, predictAdopted: 0, adoptionRate: 0, byKind: { predict: 1, context_eval: 0, handoff: 0, guides: 0 } },
            runs: [{ id: 'run_1', kind: 'predict', scope: opts.scope }],
            totalMatched: 1,
            totalStored: 1
          };
        },
        markAdopted(args) {
          adoptedArgs.push(args);
          return { id: 'run_1', adopted: { skillId: args.skillId } };
        },
        clear() {
          clearedCount += 1;
          return { cleared: true };
        }
      },
      async getStatus({ conversationId, workspaces }) {
        return { readyForAutoPredict: false, conversationId, workspaces };
      },
      async predict() {
        return { skipped: true, reason: 'not_ready' };
      },
      updateSettings(patch) {
        return { autoPredict: Boolean(patch.autoPredict) };
      },
      async generateGuides() {
        return { generatedCount: 0, remainingPending: 0 };
      }
    };

    const bridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: fakePredictor,
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => [
        {
          id: 'workspace:demo',
          name: 'demo',
          description: 'Demo skill',
          source: 'workspace',
          workspaceName: 'ws-alpha',
          pluginName: '',
          enabled: true,
          triggerMode: 'both',
          slashCommand: '/demo',
          category: '开发与代码',
          contentHash: 'h1'
        }
      ]
    });

    assert.equal(bridge.handlesAction('skills.list'), true);
    assert.equal(bridge.handlesAction('usage.stats'), true);
    assert.equal(bridge.handlesAction('predict.status'), true);
    assert.equal(bridge.handlesAction('predict.history.list'), true);
    assert.equal(bridge.handlesAction('predict.history.adopt'), true);
    assert.equal(bridge.handlesAction('predict.history.clear'), true);
    assert.equal(bridge.handlesAction('emulation.status'), false);

    const listRes = await bridge.handleBridgeAction('skills.list', { conversationId: 'conv-1' });
    assert.equal(listRes.ok, true);
    assert.deepEqual(listRes.scope.workspaces, [{ path: '/tmp/ws-alpha', name: 'ws-alpha' }]);
    assert.equal(listRes.items.length, 1);
    assert.equal(listRes.items[0].name, 'demo');

    const statsRes = await bridge.handleBridgeAction('usage.stats', { conversationId: 'conv-1', range: '7d', scope: 'all' });
    assert.equal(statsRes.ok, true);

    const predRes = await bridge.handleBridgeAction('predict.status', { conversationId: 'conv-1' });
    assert.equal(predRes.ok, true);
    assert.equal(predRes.conversationId, 'conv-1');

    const histListRes = await bridge.handleBridgeAction('predict.history.list', { conversationId: 'conv-1', scope: 'current' });
    assert.equal(histListRes.ok, true);
    assert.equal(histListRes.summary.totalRuns, 1);
    assert.equal(histListRes.runs[0].scope, 'current');

    const histAdoptRes = await bridge.handleBridgeAction('predict.history.adopt', {
      conversationId: 'conv-1',
      runId: 'run_1',
      skillId: 'workspace:demo',
      skillName: 'Demo'
    }, VERIFIED_HUB_META);
    assert.equal(histAdoptRes.ok, true);
    assert.equal(histAdoptRes.adopted, true);
    assert.equal(adoptedArgs[0].skillId, 'workspace:demo');

    const histClearRes = await bridge.handleBridgeAction('predict.history.clear', {}, VERIFIED_HUB_META);
    assert.equal(histClearRes.ok, true);
    assert.equal(clearedCount, 1);

    const unknownRes = await bridge.handleBridgeAction('emulation.status', {});
    assert.equal(unknownRes.ok, false);
    assert.match(unknownRes.error, /Unknown action/);

    const createCalls = [];
    const fakeAdvisor = {
      async getStatus({ conversationId, workspaces }) {
        return { conversationId, workspaces, gate: { shouldAutoEvaluate: true }, cachedAdvice: null };
      },
      async evaluate({ conversationId, auto }) {
        return auto ? { skipped: true, reason: 'gate_not_triggered', gate: { shouldAutoEvaluate: false } } : { action: 'compact', shouldSurface: true };
      },
      async createHandoff({ conversationId, workspaces, model }) {
        createCalls.push({ conversationId, workspaces, model });
        return {
          sourceConversationId: conversationId,
          conversationId: 'conv-handoff-2',
          url: '/c/conv-handoff-2',
          title: '续接测试',
          prompt: '继续测试',
          projectId: 'proj-1',
          model: model || 'pro'
        };
      }
    };
    const ctxBridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: fakePredictor,
      contextAdvisor: fakeAdvisor,
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => []
    });

    assert.equal(ctxBridge.handlesAction('context.status'), true);
    assert.equal(ctxBridge.handlesAction('context.evaluate'), true);
    assert.equal(ctxBridge.handlesAction('context.handoff.create'), true);
    assert.equal(ctxBridge.handlesAction('context.handoff.draft'), false);

    const ctxStatus = await ctxBridge.handleBridgeAction('context.status', { conversationId: 'conv-1' });
    assert.equal(ctxStatus.ok, true);
    assert.equal(ctxStatus.workspaces[0].name, 'ws-alpha');

    const ctxSkip = await ctxBridge.handleBridgeAction('context.evaluate', { conversationId: 'conv-1', auto: true }, VERIFIED_HUB_META);
    assert.equal(ctxSkip.ok, true);
    assert.equal(ctxSkip.skipped, true);

    const ctxEval = await ctxBridge.handleBridgeAction('context.evaluate', { conversationId: 'conv-1', force: true }, VERIFIED_HUB_META);
    assert.equal(ctxEval.ok, true);
    assert.equal(ctxEval.advice.action, 'compact');

    const ctxCreate = await ctxBridge.handleBridgeAction(
      'context.handoff.create',
      { conversationId: 'conv-1', model: 'pro' },
      VERIFIED_HUB_META
    );
    assert.equal(ctxCreate.ok, true);
    assert.equal(ctxCreate.conversationId, 'conv-handoff-2');
    assert.equal(ctxCreate.url, '/c/conv-handoff-2');
    assert.equal(createCalls.length, 1);
    assert.equal(createCalls[0].workspaces[0].name, 'ws-alpha');

    const untrustedRes = await ctxBridge.handleBridgeAction(
      'context.handoff.create',
      { conversationId: 'conv-1' },
      { trustedHub: false, clientOrigin: 'https://127.0.0.1:42000', verifyHub: async () => true }
    );
    assert.equal(untrustedRes.ok, false);
    assert.match(untrustedRes.error, /受信任/);

    const badOriginRes = await ctxBridge.handleBridgeAction(
      'context.handoff.create',
      { conversationId: 'conv-1' },
      { trustedHub: true, clientOrigin: 'https://evil.example.com', verifyHub: async () => true }
    );
    assert.equal(badOriginRes.ok, false);
    assert.match(badOriginRes.error, /回环来源/);

    const missingCidRes = await ctxBridge.handleBridgeAction(
      'context.handoff.create',
      {},
      VERIFIED_HUB_META
    );
    assert.equal(missingCidRes.ok, false);
    assert.match(missingCidRes.error, /未检测到对话 ID/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createSkillCopilotBridge rejects unverified loopback callers for privileged actions while allowing read-only status calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-kit-sc-auth-'));
  try {
    const guideStore = createGuideStore(dir);
    const usageStore = createUsageStatsStore(dir, { appDataDir: dir });
    const sideEffects = [];
    const fakePredictor = {
      runHistoryStore: {
        query: () => ({ summary: {}, runs: [], totalMatched: 0, totalStored: 0 }),
        markAdopted: () => { sideEffects.push('adopt'); return { id: 'r1' }; },
        clear: () => { sideEffects.push('clear'); return { cleared: true }; }
      },
      async getStatus() { return { readyForAutoPredict: false }; },
      async predict() { sideEffects.push('predict'); return { skipped: false }; },
      updateSettings(patch) { sideEffects.push(['updateSettings', patch]); return { ...patch }; },
      async generateGuides() { sideEffects.push('generateGuides'); return { generatedCount: 1 }; }
    };
    const fakeAdvisor = {
      async getStatus() { return { gate: { shouldAutoEvaluate: false } }; },
      async evaluate() { sideEffects.push('evaluate'); return { action: 'none' }; },
      async createHandoff() { sideEffects.push('createHandoff'); return { conversationId: 'c-new' }; }
    };

    const bridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: fakePredictor,
      contextAdvisor: fakeAdvisor,
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => []
    });

    const unverifiedMetas = [
      {},
      { trustedHub: true, clientOrigin: 'https://127.0.0.1:9999', verifiedHub: false },
      { trustedHub: true, clientOrigin: 'https://127.0.0.1:9999', verifyHub: async () => false },
      { trustedHub: true, clientOrigin: 'https://127.0.0.1:9999', verifyHub: async () => { throw new Error('verify boom'); } }
    ];

    const privilegedCalls = [
      ['predict.settings.update', { patch: { autoPredict: true } }],
      ['predict.run', { conversationId: 'conv-1' }],
      ['predict.history.adopt', { conversationId: 'conv-1', runId: 'r1', skillId: 's1' }],
      ['predict.history.clear', {}],
      ['guides.generate', { conversationId: 'conv-1' }],
      ['context.evaluate', { conversationId: 'conv-1', force: true }],
      ['context.handoff.create', { conversationId: 'conv-1' }]
    ];

    for (const meta of unverifiedMetas) {
      for (const [action, params] of privilegedCalls) {
        const res = await bridge.handleBridgeAction(action, params, meta);
        assert.equal(res.ok, false, `${action} must be rejected for unverified meta`);
      }
    }
    assert.deepEqual(sideEffects, []);

    // Read-only calls still work before Hub verification
    const unverifiedLoopback = { trustedHub: true, clientOrigin: 'https://127.0.0.1:9999', verifyHub: async () => false };
    assert.equal((await bridge.handleBridgeAction('skills.list', { conversationId: 'conv-1' }, unverifiedLoopback)).ok, true);
    assert.equal((await bridge.handleBridgeAction('usage.stats', { conversationId: 'conv-1' }, unverifiedLoopback)).ok, true);
    assert.equal((await bridge.handleBridgeAction('predict.status', { conversationId: 'conv-1' }, unverifiedLoopback)).ok, true);
    assert.equal((await bridge.handleBridgeAction('predict.history.list', { conversationId: 'conv-1' }, unverifiedLoopback)).ok, true);
    assert.equal((await bridge.handleBridgeAction('context.status', { conversationId: 'conv-1' }, unverifiedLoopback)).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createKitBridgeHandler + startCdpHost rejects privileged actions from unverified loopback HTTPS pages before Hub pinning', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-kit-bridge-pin-'));
  let server = null;
  let host = null;
  const sockets = new Set();

  const encodeWsFrame = text => {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    const header = len < 126
      ? Buffer.from([0x81, len])
      : Buffer.from([0x81, 126, (len >> 8) & 0xff, len & 0xff]);
    return Buffer.concat([header, payload]);
  };
  const decodeWs = (buffer, onFrame) => {
    let offset = 0;
    while (offset + 2 <= buffer.length) {
      const first = buffer[offset];
      const second = buffer[offset + 1];
      const opcode = first & 0x0f;
      const masked = Boolean(second & 0x80);
      let len = second & 0x7f;
      let headerLen = 2;
      if (len === 126) {
        if (offset + 4 > buffer.length) break;
        len = buffer.readUInt16BE(offset + 2);
        headerLen = 4;
      } else if (len === 127) {
        if (offset + 10 > buffer.length) break;
        len = Number(buffer.readBigUInt64BE(offset + 2));
        headerLen = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (offset + headerLen + maskBytes + len > buffer.length) break;
      const start = offset + headerLen + maskBytes;
      const out = Buffer.alloc(len);
      if (masked) {
        const mask = buffer.subarray(offset + headerLen, start);
        for (let i = 0; i < len; i += 1) out[i] = buffer[start + i] ^ mask[i % 4];
      } else {
        buffer.copy(out, 0, start, start + len);
      }
      offset = start + len;
      onFrame({ opcode, text: out.toString('utf8') });
    }
    return buffer.subarray(offset);
  };

  try {
    const uiToken = 'kit-bridge-secret-token';
    let currentTargets = [];
    const actionsToSend = [
      { id: 'state', action: 'kit.state', params: {} },
      { id: 'relaunch', action: 'kit.relaunch', params: {} },
      { id: 'update-apply', action: 'kit.update.apply', params: {} },
      { id: 'settings-set', action: 'kit.settings.set', params: { enabled: false } },
      { id: 'reinject', action: 'kit.reinject', params: {} },
      { id: 'predict-settings', action: 'predict.settings.update', params: { patch: { autoPredict: true } } },
      { id: 'emulation-apply', action: 'emulation.apply', params: { width: 390, height: 844 } },
      { id: 'handoff', action: 'context.handoff.create', params: { conversationId: 'conv-1' } }
    ];
    const resolvedByPage = { 'page-fake': new Map(), 'page-hub': new Map() };

    server = createServer((req, res) => {
      if (req.url === '/json/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(currentTargets));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    server.on('upgrade', (req, socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      const key = req.headers['sec-websocket-key'];
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n'));

      const pageId = req.url?.includes('page-fake') ? 'page-fake' : 'page-hub';
      let buf = Buffer.alloc(0);
      socket.on('data', chunk => {
        buf = decodeWs(Buffer.concat([buf, chunk]), frame => {
          if (frame.opcode === 0x8) {
            socket.end();
            return;
          }
          if (frame.opcode !== 0x1) return;
          const msg = JSON.parse(frame.text);
          let result = {};
          if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
            result = { identifier: `script-${pageId}` };
          } else if (msg.method === 'Page.getFrameTree') {
            result = { frameTree: { frame: { id: `frame-${pageId}` } } };
          } else if (msg.method === 'Runtime.evaluate') {
            const expr = String(msg.params?.expression || '');
            if (expr.includes('__agyKit?.status?.()')) {
              result = { result: { value: { healthy: true, bundleHash: 'none' } } };
            } else if (expr.includes('sidebar-split')) {
              result = { result: { value: true } };
            } else if (expr.includes('resolveBridge')) {
              const m = expr.match(/resolveBridge\?\.\("([^"]+)",\s*(\{[\s\S]*\})\);$/);
              if (m) {
                resolvedByPage[pageId].set(m[1], JSON.parse(m[2]));
              }
            }
          }
          socket.write(encodeWsFrame(JSON.stringify({ id: msg.id, result })));

          if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('__agyKit?.status?.()')) {
            const origin = pageId === 'page-fake' ? 'https://127.0.0.1:9999' : 'https://127.0.0.1:55217';
            socket.write(encodeWsFrame(JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: { context: { id: 1, origin, auxData: { isDefault: true, frameId: `frame-${pageId}` } } }
            })));
            for (const item of actionsToSend) {
              socket.write(encodeWsFrame(JSON.stringify({
                method: 'Runtime.bindingCalled',
                params: {
                  name: '__agyKitBridge',
                  executionContextId: 1,
                  payload: JSON.stringify(item)
                }
              })));
            }
          }
        });
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, `${port}\n/devtools/browser/mock\n`, 'utf8');

    const executed = [];
    const guideStore = createGuideStore(dir);
    const usageStore = createUsageStatsStore(dir, { appDataDir: dir });
    const skillCopilotBridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: {
        updateSettings(patch) { executed.push('predict.settings.update'); return { ...patch }; }
      },
      contextAdvisor: {
        async createHandoff() { executed.push('context.handoff.create'); return { conversationId: 'conv-2', url: '/c/conv-2' }; }
      },
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => []
    });

    const handleBridgeRequest = createKitBridgeHandler({
      getState: () => ({ settings: { enabled: true }, health: { connected: true } }),
      settingsStore: { set(patch) { executed.push('kit.settings.set'); return { enabled: true, ...patch }; } },
      getCdpHost: () => ({
        async pushSettings() {},
        async reinjectAll() { executed.push('kit.reinject'); }
      }),
      debugLauncher: { async relaunchWithDebugPort() { executed.push('kit.relaunch'); return { ok: true }; } },
      updater: {
        async check() { executed.push('kit.update.check'); return { ok: true }; },
        async apply() { executed.push('kit.update.apply'); return { ok: true, updated: false }; }
      },
      devtoolsBridge: {
        async handleBridgeAction(action) { executed.push(action); return { ok: true }; }
      },
      skillCopilotBridge
    });

    // Phase 1: Unverified loopback HTTPS page matching /settings BEFORE Hub pinning
    currentTargets = [
      {
        id: 'page-fake',
        type: 'page',
        title: 'Local Dev App',
        url: 'https://127.0.0.1:9999/settings',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-fake`
      }
    ];

    host = startCdpHost({
      version: '0.2.1',
      portFile,
      pollIntervalMs: 60000,
      env: { ANTIGRAVITY_SIDECAR_UI_TOKEN: uiToken },
      onBridgeRequest: handleBridgeRequest
    });

    for (let i = 0; i < 60 && resolvedByPage['page-fake'].size < actionsToSend.length; i += 1) {
      await new Promise(r => setTimeout(r, 20));
    }

    assert.equal(resolvedByPage['page-fake'].get('state')?.ok, true);
    for (const id of ['relaunch', 'update-apply', 'settings-set', 'reinject', 'predict-settings', 'emulation-apply', 'handoff']) {
      assert.equal(resolvedByPage['page-fake'].get(id)?.ok, false, `unverified page must fail ${id}`);
    }
    assert.deepEqual(executed, []);

    // Phase 2: Pinned Antigravity Hub page carrying matching plugin:// iframe token succeeds
    currentTargets = [
      {
        id: 'page-hub',
        type: 'page',
        title: 'Antigravity',
        url: 'https://127.0.0.1:55217/c/conv-1',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-hub`
      },
      {
        id: 'iframe-kit',
        type: 'iframe',
        parentId: 'page-hub',
        url: `plugin://agy-kit--kit-60495/?token=${uiToken}`
      }
    ];
    await host.poll();
    for (let i = 0; i < 60 && resolvedByPage['page-hub'].size < actionsToSend.length; i += 1) {
      await new Promise(r => setTimeout(r, 20));
    }

    for (const item of actionsToSend) {
      assert.equal(resolvedByPage['page-hub'].get(item.id)?.ok, true, `verified Hub must succeed for ${item.action}`);
    }
    assert.deepEqual(
      new Set(executed),
      new Set(['kit.relaunch', 'kit.update.apply', 'kit.settings.set', 'kit.reinject', 'predict.settings.update', 'emulation.apply', 'context.handoff.create'])
    );
  } finally {
    if (host) await host.stop();
    for (const s of sockets) s.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
