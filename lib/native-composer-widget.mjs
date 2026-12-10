import {
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  copyAgyText,
  createAgyEl,
  createAgySvg,
  extractAgyConversationId
} from './ui-tokens.mjs';

const WIDGET_STYLE_ID = 'agy-skill-guide-style';
const WIDGET_POPOVER_ID = 'agy-skill-guide-popover';
const BTN_WRAP_ATTR = 'data-agy-skill-guide-btn-wrap';

export const extractConversationIdFromPath = extractAgyConversationId;

function formatBusyStaleLabel(reason) {
  if (reason === 'subagent_conversation') return '子代理会话';
  if (reason === 'subagents_running' || reason === 'subagent_wakeup_pending') return '子代理运行中';
  if (reason === 'background_tasks_running') return '后台任务运行中';
  if (reason === 'running' || reason === 'turn_incomplete' || reason === 'settling') return '对话进行中';
  return '对话已推进';
}

function formatContextMetricsLine(metrics) {
  if (!metrics) return '';
  const parts = [];
  if (metrics.formattedTokens) parts.push(metrics.formattedTokens);
  if (metrics.userTurns > 0) parts.push(`${metrics.userTurns} 轮`);
  if (metrics.medianTtftMs >= 1000) parts.push(`首字 ${(metrics.medianTtftMs / 1000).toFixed(1)}s`);
  if (metrics.cacheHitRatio > 0) parts.push(`缓存 ${Math.round(metrics.cacheHitRatio)}%`);
  if (metrics.toolNoiseRatio >= 70 && metrics.largeToolOutputCount >= 3) parts.push(`噪声 ${metrics.toolNoiseRatio}%`);
  if (metrics.imageCount >= 2) parts.push(`图片 ${metrics.imageCount}`);
  if (metrics.compactCount >= 2) parts.push(`已压 ${metrics.compactCount} 次`);
  return parts.join(' · ');
}

function makeSparkIcon(size = 15) {
  return createAgySvg(size, [
    ['path', { d: 'M8 1.5l1.6 3.7 3.9 1.6-3.9 1.6L8 12.1 6.4 8.4 2.5 6.8l3.9-1.6L8 1.5z' }],
    ['circle', { cx: '12.5', cy: '12.5', r: '1.2', fill: 'currentColor', stroke: 'none' }]
  ], { viewBox: '0 0 16 16', strokeWidth: 1.5 });
}

function makeCloseIcon() {
  return createAgySvg(14, [
    'M18 6 6 18',
    'M6 6l12 12'
  ], { strokeWidth: 1.9 });
}

function makeStatusIcon(kind) {
  if (kind === 'handoff') {
    return createAgySvg(13, ['M7 17L17 7', 'M7 7h10v10'], { strokeWidth: 1.9 });
  }
  if (kind === 'compact') {
    return createAgySvg(13, ['M4 14h6v6', 'M20 10h-6V4', 'M14 10l7-7', 'M3 21l7-7'], { strokeWidth: 1.85 });
  }
  return createAgySvg(13, ['M20 6 9 17l-5-5'], { strokeWidth: 2 });
}

function makeEvalIcon(size = 13) {
  return createAgySvg(size, ['M22 12h-4l-3 9L9 3l-3 9H2'], { strokeWidth: 1.9 });
}

function makeSpinnerIcon(size = 13) {
  return createAgySvg(size, ['M21 12a9 9 0 1 1-6.219-8.56'], { strokeWidth: 2.1 });
}

function findComposerEditor(card) {
  return card?.querySelector?.(
    '[data-lexical-editor="true"], [data-testid="agent-input-box"] [contenteditable="true"], [contenteditable="true"]'
  ) || null;
}

function readComposerText(editor) {
  const le = editor?.__lexicalEditor;
  if (le && typeof le.getEditorState === 'function') {
    try {
      const st = le.getEditorState();
      if (typeof st?.read === 'function') {
        const val = st.read(() => st?._nodeMap?.get?.('root')?.getTextContent?.());
        if (typeof val === 'string') return val;
      }
    } catch {}
  }
  return String(editor?.textContent || '');
}

function insertRawTextIntoComposer(editor, payload, doc = globalThis.document, expectedNeedle = payload) {
  if (!editor || !payload) return false;
  const le = editor.__lexicalEditor;
  if (le && typeof le.update === 'function') {
    try {
      editor.focus?.();
      le.update(() => {
        const root = le.getEditorState?.()?._nodeMap?.get?.('root');
        root?.selectEnd?.()?.insertText?.(payload);
      }, { discrete: true });
      editor.focus?.();
      if (readComposerText(editor).includes(expectedNeedle) || String(editor.textContent || '').includes(expectedNeedle)) {
        return true;
      }
    } catch {}
  }

  try {
    editor.focus?.();
    const sel = doc?.getSelection?.() || globalThis.getSelection?.();
    if (sel && doc?.createRange) {
      const range = doc.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (typeof doc?.execCommand === 'function') {
      const ok = doc.execCommand('insertText', false, payload);
      if (ok || readComposerText(editor).includes(expectedNeedle) || String(editor.textContent || '').includes(expectedNeedle)) {
        return true;
      }
    }
  } catch {}

  return false;
}

/**
 * Insert text into an Antigravity composer card's Lexical or contenteditable editor.
 */
export function insertTextIntoComposer(card, text, doc = globalThis.document) {
  const cleanText = String(text || '');
  if (!card || !cleanText) return false;
  const editor = findComposerEditor(card);
  if (!editor) return false;

  const currentText = readComposerText(editor);
  const prefix = currentText && !/\s$/.test(currentText) ? ' ' : '';
  return insertRawTextIntoComposer(editor, prefix + cleanText, doc, cleanText);
}

const WIDGET_ZH_LEADIN_BEFORE_SLASH_RE = /(?:(?:请|帮我|麻烦|可以先|先|直接|再|顺便|可以|建议|不妨|尝试)\s*)*(?:使用|采用|利用|选用|调用|运行|执行|启动|开启|通过|借助|配合|试试|跑一下|跑个|(?<=^|[\s，,。：:；;！？!?、]|请|帮我|先|再|直接|可以|建议|顺便|不妨|并|后|前)用)$/;
const WIDGET_EN_LEADIN_BEFORE_SLASH_RE = /(?:^|(?<=[\s,;:]))(?:(?:please|let's|try\s+to)\s+)*(?:use|run|invoke|call|try)$/i;
const INLINE_SLASH_TOKEN_RE = /(?<![A-Za-z0-9_./\\:-])(?:`(\/[A-Za-z0-9_:-]+)`|'(\/[A-Za-z0-9_:-]+)'|"(\/[A-Za-z0-9_:-]+)"|「(\/[A-Za-z0-9_:-]+)」|(\/[A-Za-z0-9_:-]+))(?![A-Za-z0-9_./\\:-])/g;

/**
 * Normalize a skill prompt so any expected `/command` sits at the very start,
 * allowing Antigravity's composer typeahead to commit a real slash mention node.
 */
export function normalizeLeadingSlashPrompt(text, slashCommand) {
  const rawText = String(text || '').trim();
  const cmd = String(slashCommand || '').trim();
  if (!cmd || !/^\/[A-Za-z0-9_:-]+$/.test(cmd)) return rawText;
  if (!rawText) return cmd;

  const escapedCmd = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const leadingRe = new RegExp(`^${escapedCmd}(?![A-Za-z0-9_./\\\\:-])([\\s\\S]*)$`, 'i');
  const leadingMatch = leadingRe.exec(rawText);
  if (leadingMatch) {
    const tail = leadingMatch[1] || '';
    if (!tail) return cmd;
    if (tail.startsWith('\n')) return `${cmd}${tail}`;
    if (/^[ \t]+/.test(tail)) {
      const rest = tail.replace(/^[ \t]+/, '');
      return rest ? `${cmd} ${rest}` : cmd;
    }
    const rest = tail.replace(/^[：:，,、;；]\s*/, '');
    return rest ? `${cmd} ${rest}` : cmd;
  }

  const inlineRe = new RegExp(
    `(?<![A-Za-z0-9_./\\\\:-])(?:\`(${escapedCmd})\`|'(${escapedCmd})'|"(${escapedCmd})"|「(${escapedCmd})」|(${escapedCmd}))(?![A-Za-z0-9_./\\\\:-])`,
    'i'
  );
  const inlineMatch = inlineRe.exec(rawText);
  if (inlineMatch) {
    let before = rawText.slice(0, inlineMatch.index).replace(/[ \t]+$/, '');
    let after = rawText.slice(inlineMatch.index + inlineMatch[0].length).replace(/^[ \t]+/, '');

    const zhStripped = before.replace(WIDGET_ZH_LEADIN_BEFORE_SLASH_RE, '');
    if (zhStripped !== before) {
      before = zhStripped.replace(/[ \t]+$/, '');
    } else {
      const enStripped = before.replace(WIDGET_EN_LEADIN_BEFORE_SLASH_RE, '');
      if (enStripped !== before) {
        before = enStripped.replace(/[ \t]+$/, '');
        after = after.replace(/^to\s+/i, '');
      }
    }

    if (!before) {
      after = after.replace(/^[：:，,、;；]\s*/, '');
      const dupMatch = leadingRe.exec(after);
      if (dupMatch) {
        after = (dupMatch[1] || '').replace(/^[ \t：:，,、;；]+/, '');
      }
    }

    let rest = '';
    if (before && after) {
      const noGap = /[，,。：:；;！？!?、（(\[【「『]$/.test(before) || /^[，,。：:；;！？!?、）)\]】」』]/.test(after);
      rest = noGap ? `${before}${after}` : `${before} ${after}`;
    } else {
      rest = before || after;
    }
    return rest ? `${cmd} ${rest}` : cmd;
  }

  return `${cmd} ${rawText}`;
}

function parseLeadingSlashPrompt(text) {
  const match = /^\/([A-Za-z0-9_:-]+)(?:([ \t]+)([\s\S]*)|(\n[\s\S]*))?$/.exec(String(text || ''));
  if (!match) return null;
  const cmdName = match[1];
  return {
    cmdName,
    slashToken: `/${cmdName}`,
    spaceSep: match[2] || '',
    restAfterSpace: match[3] || '',
    newlineRest: match[4] || ''
  };
}

function getCurrentReactFiber(domEl) {
  if (!domEl || typeof domEl !== 'object') return null;
  const fk = Object.keys(domEl).find(k => k.startsWith('__reactFiber$'));
  const fiber = fk ? domEl[fk] : null;
  if (!fiber) return null;
  let root = fiber;
  let steps = 0;
  while (root.return && steps < 200) {
    root = root.return;
    steps += 1;
  }
  if (root.stateNode?.current && root.stateNode.current !== root && fiber.alternate) {
    return fiber.alternate;
  }
  return fiber;
}

/**
 * Locate Antigravity's built-in SPA router from mounted React fibers.
 */
export function findAntigravityRouter(doc = globalThis.document) {
  if (!doc) return null;
  const anchors = [
    doc.querySelector?.('[data-testid="conversation-list-sidebar"]'),
    doc.querySelector?.('[role="navigation"]'),
    doc.querySelector?.('.surface-composer-card'),
    doc.body?.firstElementChild
  ];
  const seen = new Set();
  for (const anchor of anchors) {
    if (!anchor || seen.has(anchor)) continue;
    seen.add(anchor);
    let cur = getCurrentReactFiber(anchor);
    for (let i = 0; i < 400 && cur; i += 1, cur = cur.return) {
      const props = cur.memoizedProps;
      if (props && typeof props === 'object') {
        if (props.value && typeof props.value.navigate === 'function') {
          return props.value;
        }
        if (props.router && typeof props.router.navigate === 'function') {
          return props.router;
        }
      }
      let dep = cur.dependencies?.firstContext;
      for (let j = 0; j < 20 && dep; j += 1, dep = dep.next) {
        const mv = dep.memoizedValue;
        if (mv && typeof mv === 'object' && typeof mv.navigate === 'function') {
          return mv;
        }
      }
    }
  }
  return null;
}

function findSlashTypeaheadFiber(editor) {
  let composer = getCurrentReactFiber(editor);
  let steps = 0;
  while (composer && steps < 25) {
    if (composer.memoizedProps && composer.memoizedProps.initialConfig) break;
    composer = composer.return;
    steps += 1;
  }
  if (!composer?.memoizedProps?.initialConfig) return null;

  const queue = [composer.child];
  const seen = new Set();
  let visited = 0;
  while (queue.length && visited < 400) {
    const node = queue.shift();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    visited += 1;
    const p = node.memoizedProps;
    if (
      p &&
      typeof p.onSelectOption === 'function' &&
      typeof p.onQueryChange === 'function' &&
      typeof p.triggerFn === 'function' &&
      Array.isArray(p.options)
    ) {
      const fnStr = String(p.triggerFn);
      if (fnStr.includes('"/"') || fnStr.includes("'/'")) {
        return node;
      }
    }
    if (node.child) queue.push(node.child);
    if (node.sibling) queue.push(node.sibling);
  }
  return null;
}

function getSlashOptionNames(opt) {
  if (!opt || typeof opt !== 'object') return [];
  const raw = [];
  const sc = opt.item?.scopeItem;
  if (sc && typeof sc === 'object') {
    if (sc.case === 'slashCommand') {
      if (sc.value?.info?.name) raw.push(sc.value.info.name);
      if (sc.value?.name) raw.push(sc.value.name);
    } else if (sc.case === 'recipe') {
      if (sc.value?.title) raw.push(sc.value.title);
      if (sc.value?.name) raw.push(sc.value.name);
    } else if (sc.case === 'mcpPrompt') {
      if (sc.value?.serverName && sc.value?.name) {
        raw.push(`mcp:${sc.value.serverName}:${sc.value.name}`);
      }
      if (sc.value?.name) raw.push(sc.value.name);
    }
  }
  for (const field of [opt.key, opt.name, opt.title, opt.label]) {
    if (typeof field === 'string' && field.trim()) {
      raw.push(field);
    }
  }
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const clean = String(entry || '').trim().replace(/^\//, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function findMatchingSlashOption(options, cmdName) {
  if (!Array.isArray(options) || !cmdName) return null;
  const target = String(cmdName).trim().replace(/^\//, '');
  if (!target) return null;
  let ciMatch = null;
  for (const opt of options) {
    const names = getSlashOptionNames(opt);
    if (names.includes(target)) return opt;
    if (!ciMatch && names.some(n => n.toLowerCase() === target.toLowerCase())) {
      ciMatch = opt;
    }
  }
  return ciMatch;
}

function findTypeaheadMenuController(pluginFiber) {
  if (!pluginFiber?.child) return null;
  const queue = [pluginFiber.child];
  const seen = new Set();
  let visited = 0;
  while (queue.length && visited < 120) {
    const node = queue.shift();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    visited += 1;
    const p = node.memoizedProps;
    if (p && typeof p === 'object') {
      const mp = p.menuProps && typeof p.menuProps === 'object' ? p.menuProps : p;
      if (typeof mp.selectOptionAndCleanUp === 'function' && Array.isArray(mp.options)) {
        return {
          options: mp.options,
          selectOptionAndCleanUp: mp.selectOptionAndCleanUp
        };
      }
    }
    if (node.child) queue.push(node.child);
    if (node.sibling) queue.push(node.sibling);
  }
  return null;
}

function commitSlashOptionDirectly(editor, pluginProps, matchedOption, cmdName) {
  const le = editor?.__lexicalEditor;
  if (!le || typeof le.update !== 'function' || typeof pluginProps?.onSelectOption !== 'function' || !matchedOption) {
    return false;
  }
  const needle = `/${String(cmdName || '').replace(/^\//, '')}`;
  const needleLower = needle.toLowerCase();
  let queryNode = null;
  let foundTarget = false;
  try {
    le.update(() => {
      const root = le.getEditorState?.()?._nodeMap?.get?.('root');
      const last = root?.getLastDescendant?.();
      if (!last || typeof last.getTextContent !== 'function') return;
      const text = String(last.getTextContent() || '');
      if (!text.toLowerCase().endsWith(needleLower)) return;
      const startIdx = text.length - needle.length;
      if (startIdx > 0) {
        if (typeof last.splitText !== 'function') return;
        const parts = last.splitText(startIdx);
        queryNode = Array.isArray(parts) ? parts[parts.length - 1] : null;
      } else {
        queryNode = last;
      }
      if (queryNode) foundTarget = true;
    }, { discrete: true });
    if (!foundTarget || !queryNode) return false;
    pluginProps.onSelectOption(matchedOption, queryNode, () => {
      pluginProps.onQueryChange?.(null);
    });
    return true;
  } catch {
    return false;
  }
}

function findInlineKnownSlashCommand(text, options) {
  if (!Array.isArray(options) || options.length === 0) return '';
  const raw = String(text || '');
  if (!raw) return '';
  INLINE_SLASH_TOKEN_RE.lastIndex = 0;
  let match = null;
  while ((match = INLINE_SLASH_TOKEN_RE.exec(raw)) !== null) {
    const token = match[1] || match[2] || match[3] || match[4] || match[5] || '';
    const cmdName = token.replace(/^\//, '');
    if (!cmdName) continue;
    const opt = findMatchingSlashOption(options, cmdName);
    if (opt) {
      const names = getSlashOptionNames(opt);
      const exact = names.find(n => n.toLowerCase() === cmdName.toLowerCase()) || cmdName;
      return `/${exact}`;
    }
  }
  return '';
}

/**
 * Insert a prompt into Antigravity's composer, triggering the native `/` typeahead
 * when a leading slash command or skill is present so Lexical commits a real mention node.
 */
export const insertPromptIntoComposer = async (
  card,
  text,
  doc = globalThis.document,
  { timeoutMs = 450, pollMs = 20, directFallbackMs = 120, slashCommand = '' } = {}
) => {
  const rawCleanText = String(text || '');
  if (!card || !rawCleanText) return false;
  const editor = findComposerEditor(card);
  if (!editor) return false;

  const normalizedSlashCmd = String(slashCommand || '').trim();
  let cleanText = normalizedSlashCmd
    ? normalizeLeadingSlashPrompt(rawCleanText, normalizedSlashCmd)
    : rawCleanText;

  let parsed = parseLeadingSlashPrompt(cleanText);
  const initialPluginFiber = findSlashTypeaheadFiber(editor);

  if (!parsed && !normalizedSlashCmd && initialPluginFiber) {
    const inlineSlashCmd = findInlineKnownSlashCommand(cleanText, initialPluginFiber.memoizedProps?.options);
    if (inlineSlashCmd) {
      cleanText = normalizeLeadingSlashPrompt(cleanText, inlineSlashCmd);
      parsed = parseLeadingSlashPrompt(cleanText);
    }
  }

  if (!parsed || !initialPluginFiber) {
    return insertTextIntoComposer(card, cleanText, doc);
  }

  if (!insertTextIntoComposer(card, parsed.slashToken, doc)) {
    return false;
  }

  let committed = false;
  let nudgedQuery = false;
  const startMs = Date.now();
  const maxTicks = Math.max(1, Math.ceil(timeoutMs / Math.max(1, pollMs)));

  for (let tick = 0; tick <= maxTicks; tick++) {
    const pluginFiber = findSlashTypeaheadFiber(editor);
    const props = pluginFiber?.memoizedProps;
    const ctrl = findTypeaheadMenuController(pluginFiber);
    if (ctrl) {
      const matched = findMatchingSlashOption(ctrl.options, parsed.cmdName);
      if (matched) {
        ctrl.selectOptionAndCleanUp(matched);
        committed = true;
        break;
      }
    }

    const elapsed = Date.now() - startMs;
    if (elapsed >= directFallbackMs && props && Array.isArray(props.options)) {
      const matched = findMatchingSlashOption(props.options, parsed.cmdName);
      if (matched && commitSlashOptionDirectly(editor, props, matched, parsed.cmdName)) {
        committed = true;
        break;
      }
    }

    if (tick === 2 && !nudgedQuery && props && typeof props.onQueryChange === 'function') {
      nudgedQuery = true;
      props.onQueryChange(parsed.cmdName);
    }

    if (elapsed >= timeoutMs || tick === maxTicks) break;
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }

  if (parsed.restAfterSpace || parsed.newlineRest) {
    if (committed) {
      await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, 16)));
      editor.focus?.();
    }
    if (parsed.newlineRest) {
      insertRawTextIntoComposer(editor, parsed.newlineRest, doc, parsed.newlineRest);
    } else if (committed) {
      const currentAfter = readComposerText(editor);
      const tail = /\s$/.test(currentAfter)
        ? parsed.restAfterSpace
        : `${parsed.spaceSep || ' '}${parsed.restAfterSpace}`;
      insertRawTextIntoComposer(editor, tail, doc, parsed.restAfterSpace);
    } else {
      const tail = `${parsed.spaceSep}${parsed.restAfterSpace}`;
      insertRawTextIntoComposer(editor, tail, doc, parsed.restAfterSpace);
    }
  }

  editor.focus?.();
  return true;
};

function buildWidgetCss() {
  return `
${buildAgyThemeTokensCss(`[${BTN_WRAP_ATTR}="true"], #${WIDGET_POPOVER_ID}`)}
    [${BTN_WRAP_ATTR}="true"],
    #${WIDGET_POPOVER_ID} {
      --sg-bg: var(--agy-popover);
      --sg-surface: var(--agy-surface);
      --sg-surface-hover: var(--agy-hover);
      --sg-inset: var(--agy-subtle);
      --sg-hairline: var(--agy-hairline);
      --sg-border: var(--agy-border);
      --sg-text: var(--agy-popover-text);
      --sg-muted: var(--agy-muted);
      --sg-accent: var(--agy-accent);
      --sg-accent-text: var(--agy-accent);
      --sg-accent-soft: var(--agy-accent-soft);
      --sg-warn: var(--agy-warn);
      --sg-warn-bg: var(--agy-warn-soft);
      --sg-err: var(--agy-err);
      --sg-err-bg: var(--agy-err-soft);
      --sg-shadow: var(--agy-shadow-popover);
    }
    [${BTN_WRAP_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      flex-shrink: 0;
    }
    .agy-sg-trigger {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border-radius: 9999px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--secondary-foreground, inherit));
      line-height: 1;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-trigger:hover {
        background: var(--secondary, var(--sg-surface-hover));
        color: var(--foreground, inherit);
      }
    }
    .agy-sg-trigger[aria-expanded="true"] {
      background: var(--secondary, var(--sg-accent-soft));
      color: var(--foreground, var(--sg-accent-text));
    }
    .agy-sg-trigger:focus-visible,
    #${WIDGET_POPOVER_ID} button:focus-visible,
    #${WIDGET_POPOVER_ID} input:focus-visible,
    #${WIDGET_POPOVER_ID} textarea:focus-visible,
    #${WIDGET_POPOVER_ID} select:focus-visible {
      outline: 2px solid var(--sg-accent);
      outline-offset: 2px;
    }
    .agy-sg-trigger-dot {
      position: absolute;
      top: 4px;
      right: 4px;
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--sg-accent);
      display: none;
    }
    .agy-sg-trigger.has-pred .agy-sg-trigger-dot {
      display: inline-block;
    }
    .agy-sg-trigger.has-ctx-warn .agy-sg-trigger-dot {
      display: inline-block;
      background: var(--sg-warn);
    }
    #${WIDGET_POPOVER_ID} {
      position: fixed;
      z-index: 2147483000;
      width: min(336px, calc(100vw - 24px));
      max-height: min(420px, calc(100vh - 104px));
      display: flex;
      flex-direction: column;
      border-radius: 10px;
      border: 1px solid var(--border, var(--agy-popover-border, var(--sg-border)));
      background: var(--popover, var(--sg-bg));
      color: var(--sg-text);
      box-shadow: var(--sg-shadow);
      font-family: var(--agy-font-sans);
      font-size: 12.5px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      overflow: hidden;
    }
    #${WIDGET_POPOVER_ID} *, #${WIDGET_POPOVER_ID} *::before, #${WIDGET_POPOVER_ID} *::after {
      box-sizing: border-box;
    }
    .agy-sg-icon-btn {
      min-inline-size: 26px;
      min-block-size: 26px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      background: transparent;
      color: var(--sg-muted);
      border-radius: 6px;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-icon-btn:hover:not(:disabled) { background: var(--sg-surface-hover); color: var(--sg-text); }
    }
    .agy-sg-icon-btn:disabled { opacity: 0.5; cursor: wait; }
    .agy-sg-pop-body {
      padding: 6px;
      overflow-y: auto;
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
      scroll-padding-block-start: 6px;
    }
${buildAgyScrollbarCss('.agy-sg-pop-body')}
    .agy-sg-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .agy-sg-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .agy-sg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 26px;
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: inherit;
      border-radius: 6px;
      padding: 0 9px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.2;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-btn:hover:not(:disabled) { background: var(--sg-surface-hover); }
    }
    .agy-sg-btn.primary {
      background: var(--sg-accent);
      color: var(--agy-accent-fg);
      border-color: transparent;
      font-weight: 600;
    }
    @media (hover: hover) {
      .agy-sg-btn.primary:hover:not(:disabled) {
        background: var(--sg-accent);
        color: var(--agy-accent-fg);
        filter: brightness(1.08);
      }
    }
    .agy-sg-btn:disabled { opacity: 0.55; cursor: wait; }
    .agy-sg-btn.soft-accent {
      border-color: color-mix(in srgb, var(--sg-accent) 22%, transparent);
      background: var(--sg-accent-soft);
      color: var(--sg-accent-text);
      font-weight: 500;
    }
    @media (hover: hover) {
      .agy-sg-btn.soft-accent:hover:not(:disabled) {
        background: color-mix(in srgb, var(--sg-accent) 18%, transparent);
        border-color: color-mix(in srgb, var(--sg-accent) 34%, transparent);
      }
    }
    .agy-sg-btn.ghost {
      border-color: transparent;
      background: transparent;
      color: var(--sg-muted);
      height: 24px;
      padding: 0 6px;
      font-size: 11.5px;
    }
    @media (hover: hover) {
      .agy-sg-btn.ghost:hover:not(:disabled) { background: var(--sg-surface-hover); color: var(--sg-text); }
    }
    .agy-sg-btn.danger {
      border-color: color-mix(in srgb, var(--sg-err) 35%, transparent);
      background: var(--sg-err-bg);
      color: var(--sg-err);
    }
    @media (hover: hover) {
      .agy-sg-btn.danger:hover:not(:disabled) {
        background: color-mix(in srgb, var(--sg-err) 16%, transparent);
      }
    }
    .agy-sg-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--sg-muted);
      cursor: pointer;
      user-select: none;
    }
    .agy-sg-check input[type="checkbox"] {
      appearance: none;
      -webkit-appearance: none;
      position: relative;
      width: 26px;
      height: 15px;
      margin: 0;
      border-radius: 999px;
      background: var(--sg-border);
      cursor: pointer;
      flex-shrink: 0;
    }
    .agy-sg-check input[type="checkbox"]::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 11px;
      height: 11px;
      border-radius: 999px;
      background: var(--background, #ffffff);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
    }
    .agy-sg-check input[type="checkbox"]:checked {
      background: var(--sg-accent);
    }
    .agy-sg-check input[type="checkbox"]:checked::after {
      transform: translateX(11px);
    }
    .agy-sg-predict-bar {
      padding: 2px 4px;
      min-height: 28px;
      flex-wrap: nowrap;
    }
    .agy-sg-predict-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1 1 auto;
    }
    .agy-sg-predict-left .agy-sg-check {
      flex-shrink: 0;
    }
    .agy-sg-predict-left .agy-sg-tag {
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .agy-sg-predict-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .agy-sg-bar-sep {
      width: 1px;
      height: 14px;
      margin: 0 3px;
      background: var(--sg-hairline);
      flex-shrink: 0;
    }
    .agy-sg-predict-bar .agy-sg-btn {
      height: 26px;
      padding: 0 9px;
      border-radius: 7px;
      font-size: 12px;
      gap: 4px;
      white-space: nowrap;
    }
    .agy-sg-predict-bar .agy-sg-btn.ghost {
      padding: 0 7px;
      font-size: 12px;
      font-weight: 500;
    }
    .agy-sg-card {
      width: 100%;
      text-align: left;
      border: none;
      border-radius: 7px;
      padding: 6px 8px;
      background: transparent;
      color: var(--agy-card-text);
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 2px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-card:hover { background: var(--secondary, var(--sg-surface-hover)); }
      .agy-sg-card:hover .agy-sg-prompt-hint { opacity: 1; color: var(--sg-accent-text); }
    }
    .agy-sg-card-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; min-width: 0; }
    .agy-sg-card-main { display: flex; align-items: baseline; gap: 6px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
    .agy-sg-card-title { font-weight: 600; font-size: 12.5px; line-height: 1.3; white-space: nowrap; flex-shrink: 0; }
    .agy-sg-card-sub {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--sg-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .agy-sg-tag {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 999px;
      white-space: nowrap;
      border: none;
      color: var(--sg-muted);
      background: var(--sg-inset);
    }
    .agy-sg-tag.high {
      color: var(--sg-accent-text);
      background: var(--sg-accent-soft);
    }
    .agy-sg-tag.warn {
      color: var(--sg-warn);
      background: var(--sg-warn-bg);
    }
    .agy-sg-reason {
      font-size: 11.5px;
      line-height: 1.35;
      color: var(--sg-muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .agy-sg-prompt-hint {
      font-size: 11px;
      color: var(--sg-muted);
      opacity: 0.45;
      flex-shrink: 0;
      font-weight: 600;
      white-space: nowrap;
    }
    .agy-sg-empty {
      font-size: 12px;
      color: var(--sg-muted);
      padding: 12px 4px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    .agy-sg-err {
      font-size: 12px;
      color: var(--sg-err);
      padding: 10px 12px;
      border-radius: var(--agy-radius-card);
      background: var(--sg-err-bg);
      border: 1px solid color-mix(in srgb, var(--sg-err) 28%, transparent);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-sg-ctx-card {
      border: 1px solid var(--sg-hairline);
      border-radius: var(--agy-radius-card);
      padding: 8px 10px;
      background: var(--sg-inset);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-sg-ctx-card .agy-sg-reason {
      display: block;
      -webkit-line-clamp: unset;
      overflow: visible;
      line-height: 1.45;
    }
    .agy-sg-ctx-card.is-compact {
      background: var(--sg-warn-bg);
      border-color: color-mix(in srgb, var(--sg-warn) 34%, transparent);
    }
    .agy-sg-ctx-card.is-handoff {
      background: var(--sg-err-bg);
      border-color: color-mix(in srgb, var(--sg-err) 34%, transparent);
    }
    .agy-sg-ctx-card.is-quiet {
      border: none;
      border-radius: 0;
      border-bottom: 1px solid var(--sg-hairline);
      background: transparent;
      padding: 3px 6px 6px;
      gap: 3px;
    }
    .agy-sg-ctx-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .agy-sg-ctx-summary {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
    }
    .agy-sg-ctx-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: var(--sg-muted);
    }
    .agy-sg-ctx-dot.is-ok { background: var(--agy-ok); }
    .agy-sg-ctx-dot.is-warn { background: var(--sg-warn); }
    .agy-sg-ctx-dot.is-idle { background: var(--sg-muted); opacity: 0.7; }
    .agy-sg-ctx-inline-metrics {
      font-size: 11px;
      color: var(--sg-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      min-width: 0;
    }
    .agy-sg-ctx-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .agy-sg-ctx-title {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .agy-sg-ctx-card.is-compact .agy-sg-ctx-title {
      color: var(--sg-warn);
    }
    .agy-sg-ctx-card.is-handoff .agy-sg-ctx-title {
      color: var(--sg-err);
    }
    .agy-sg-ctx-metrics {
      font-size: 11px;
      color: var(--sg-muted);
      font-variant-numeric: tabular-nums;
      line-height: 1.35;
    }
    .agy-sg-ctx-focus {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--sg-muted);
      padding: 4px 7px;
      border-radius: 6px;
      background: color-mix(in srgb, var(--sg-surface) 75%, transparent);
      border: 1px solid var(--sg-hairline);
      word-break: break-word;
    }
    .agy-sg-ctx-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 2px;
    }
    .agy-sg-toast {
      position: fixed;
      z-index: 2147483100;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      padding: 7px 14px;
      border-radius: var(--agy-radius-pill);
      background: var(--agy-popover);
      color: var(--agy-popover-text);
      border: 1px solid var(--agy-border);
      font-family: var(--agy-font-sans);
      font-size: 12px;
      box-shadow: var(--agy-shadow-popover);
      pointer-events: none;
    }
    @keyframes agy-sg-spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: no-preference) {
      .agy-sg-trigger,
      .agy-sg-icon-btn,
      .agy-sg-btn,
      .agy-sg-card,
      .agy-sg-check input[type="checkbox"],
      .agy-sg-check input[type="checkbox"]::after {
        transition: background-color 150ms ease-out, border-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out, filter 150ms ease-out;
      }
      .agy-sg-spin svg {
        animation: agy-sg-spin 0.8s linear infinite;
      }
    }
  `;
}

/**
 * Mount the composer "Skill" button and floating popover inside Antigravity hub pages.
 */
export function createComposerSkillWidget({
  version = '0.1.0',
  bundleHash = '',
  bridgeCall,
  callBridge,
  onOpenControlPage = null
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      version,
      bundleHash,
      status: () => ({ healthy: false, mountedButtons: 0 }),
      resolveBridge: () => {},
      dispose: () => {}
    };
  }

  let disposed = false;
  const pendingBridge = new Map();
  let reqSeq = 0;

  const callHost = (action, params = {}, timeoutMs = 35000) => {
    if (disposed) {
      return Promise.reject(new Error('Disposed'));
    }
    if (typeof callBridge === 'function') {
      return Promise.resolve(callBridge(action, params, timeoutMs));
    }
    if (typeof bridgeCall !== 'function') {
      return Promise.reject(new Error('Bridge unavailable'));
    }
    const id = `sg-${++reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingBridge.delete(id);
        reject(new Error('请求超时'));
      }, timeoutMs);
      pendingBridge.set(id, { resolve, reject, timer });
      try {
        bridgeCall(JSON.stringify({ id, action, params }));
      } catch (err) {
        clearTimeout(timer);
        pendingBridge.delete(id);
        reject(err);
      }
    });
  };

  const resolveBridge = (id, result) => {
    const entry = pendingBridge.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingBridge.delete(id);
    entry.resolve(result);
  };

  const state = {
    open: false,
    activeCard: null,
    activeTrigger: null,
    conversationId: extractConversationIdFromPath(location.pathname),
    predictStatus: null,
    predictSettings: null,
    predictResult: null,
    predictLoading: false,
    predictError: '',
    lastAutoSig: '',
    lastAutoAt: 0,
    contextStatus: null,
    contextAdvice: null,
    contextLoading: false,
    contextError: '',
    contextDismissedSig: '',
    lastContextAutoSig: '',
    lastContextAutoAt: 0,
    handoffLoading: false,
    handoffError: ''
  };

  let predictReqSeq = 0;
  let contextReqSeq = 0;
  let handoffCreateSeq = 0;
  let pollTick = 0;
  const mountedWraps = new Set();

  let styleEl = document.getElementById?.(WIDGET_STYLE_ID) || null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = WIDGET_STYLE_ID;
    styleEl.textContent = buildWidgetCss();
    document.head?.appendChild?.(styleEl);
  }

  let popoverEl = null;
  let lastRenderedViewKey = '';

  const showToast = msg => {
    const toast = createAgyEl('div', { cls: 'agy-sg-toast', text: msg });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 1800);
  };

  const copyText = async text => {
    if (await copyAgyText(text, document)) {
      showToast('已复制到剪贴板');
      return true;
    }
    return false;
  };

  const applyPromptToComposer = async (text, { slashCommand = '' } = {}) => {
    const cleanSlashCmd = String(slashCommand || '').trim();
    const effectiveText = cleanSlashCmd
      ? normalizeLeadingSlashPrompt(text, cleanSlashCmd)
      : String(text || '');
    const card = state.activeCard;
    if (card) {
      closePopover();
      if (await insertPromptIntoComposer(card, effectiveText, document, { slashCommand: cleanSlashCmd })) {
        return;
      }
    }
    await copyText(effectiveText);
  };

  const applyCompactToComposer = async text => {
    const card = state.activeCard;
    const editor = findComposerEditor(card);
    if (editor && readComposerText(editor).trim()) {
      const copied = await copyText(text);
      showToast(copied ? '输入框已有草稿，已复制 /compact 命令（请清空后发送）' : `输入框已有草稿，请清空后手动输入 ${text}`);
      return;
    }
    await applyPromptToComposer(text);
  };

  const isContextAdviceStale = (advice = state.contextAdvice) => {
    if (!advice) return false;
    const statusSig = state.contextStatus?.transcriptSignature || '';
    if (statusSig && advice.transcriptSignature && advice.transcriptSignature !== statusSig) {
      return true;
    }
    return Boolean(state.contextStatus?.stale && state.contextStatus?.cachedAdvice?.transcriptSignature === advice.transcriptSignature);
  };

  const hasActiveContextAction = () => {
    const advice = state.contextAdvice;
    if (!advice || !advice.shouldSurface || isContextAdviceStale(advice)) return false;
    if (advice.action !== 'compact' && advice.action !== 'handoff') return false;
    if (advice.transcriptSignature && advice.transcriptSignature === state.contextDismissedSig) return false;
    return true;
  };

  const updateTriggerDots = () => {
    const preds = Array.isArray(state.predictResult?.predictions)
      ? state.predictResult.predictions
      : [];
    const hasPred = preds.some(p => p && p.confidence === 'high');
    const hasCtxWarn = hasActiveContextAction();
    const title = hasCtxWarn
      ? (state.contextAdvice?.action === 'handoff'
          ? 'Skill Copilot · 建议新开窗口交接任务'
          : 'Skill Copilot · 建议 /compact 压缩上下文')
      : 'Skill Copilot · 预测下一步与中文说明';
    for (const btn of document.querySelectorAll('.agy-sg-trigger')) {
      btn.classList.toggle('has-pred', hasPred);
      btn.classList.toggle('has-ctx-warn', hasCtxWarn);
      btn.title = title;
      btn.setAttribute('aria-expanded', state.open && btn === state.activeTrigger ? 'true' : 'false');
    }
  };

  const positionPopover = () => {
    if (!popoverEl || !state.open) return;
    const anchor = state.activeCard || state.activeTrigger;
    if (!anchor || !anchor.isConnected) return;
    const rect = anchor.getBoundingClientRect();
    const popWidth = Math.min(336, window.innerWidth - 24);
    let left = rect.left;
    if (left + popWidth > window.innerWidth - 12) {
      left = window.innerWidth - popWidth - 12;
    }
    if (left < 12) left = 12;
    const bottomOffset = Math.max(12, window.innerHeight - rect.top + 8);
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.bottom = `${Math.round(bottomOffset)}px`;
    popoverEl.style.maxHeight = `${Math.max(240, Math.min(560, rect.top - 24))}px`;
  };

  const closePopover = () => {
    state.open = false;
    lastRenderedViewKey = '';
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    updateTriggerDots();
  };

  const resetConversationState = nextCid => {
    state.conversationId = nextCid;
    state.predictResult = null;
    state.predictStatus = null;
    state.predictLoading = false;
    state.predictError = '';
    state.lastAutoSig = '';
    state.lastAutoAt = 0;
    state.contextStatus = null;
    state.contextAdvice = null;
    state.contextLoading = false;
    state.contextError = '';
    state.contextDismissedSig = '';
    state.lastContextAutoSig = '';
    state.lastContextAutoAt = 0;
    state.handoffLoading = false;
    state.handoffError = '';
    predictReqSeq += 1;
    contextReqSeq += 1;
    handoffCreateSeq += 1;
  };

  const syncPredictAutoCheckbox = () => {
    const chk = popoverEl?.querySelector?.('[data-sg-auto-predict="true"]');
    if (chk) chk.checked = Boolean(state.predictSettings?.autoPredict);
  };

  const getPredictViewSignature = () => {
    const stale = Boolean(state.predictStatus?.stale);
    const res = state.predictResult;
    const predictions = Array.isArray(res?.predictions)
      ? res.predictions.map(p => ({
          name: p.name || '',
          displayTitle: p.displayTitle || '',
          slashCommand: p.slashCommand || '',
          confidence: p.confidence || '',
          reason: p.reason || '',
          prompt: p.prompt || ''
        }))
      : null;
    const ctxAdvice = state.contextAdvice;
    const ctxMetrics = state.contextStatus?.gate?.metrics || ctxAdvice?.metrics || null;
    return JSON.stringify({
      cid: state.conversationId,
      loading: state.predictLoading,
      error: state.predictError,
      autoPredict: Boolean(state.predictSettings?.autoPredict),
      autoContextAdvice: Boolean(state.predictSettings?.autoContextAdvice),
      stale,
      busyLabel: stale ? formatBusyStaleLabel(state.predictStatus?.busyReason) : '',
      isSubagent: Boolean(state.predictStatus?.isSubagentConversation),
      stage: res?.stage || '',
      predictions,
      ctxLoading: state.contextLoading,
      ctxError: state.contextError,
      ctxDismissed: state.contextDismissedSig,
      ctxStale: isContextAdviceStale(ctxAdvice),
      ctxMetrics: ctxMetrics
        ? `${ctxMetrics.formattedTokens || ''}:${ctxMetrics.userTurns || 0}:${ctxMetrics.medianTtftMs || 0}:${ctxMetrics.cacheHitRatio || 0}:${ctxMetrics.toolNoiseRatio || 0}:${ctxMetrics.imageCount || 0}:${ctxMetrics.compactCount || 0}:${ctxMetrics.modelTier || ''}`
        : '',
      ctxAdvice: ctxAdvice ? {
        action: ctxAdvice.action,
        timing: ctxAdvice.timing,
        confidence: ctxAdvice.confidence,
        reason: ctxAdvice.reason,
        compactFocus: ctxAdvice.compactFocus,
        sig: ctxAdvice.transcriptSignature
      } : null
    });
  };

  const runPrediction = async (force = true, { auto = false } = {}) => {
    if (state.predictLoading) return;
    const cid = state.conversationId;
    if (!cid) return;
    const seq = ++predictReqSeq;
    state.predictLoading = true;
    state.predictError = '';
    if (state.open) renderPopover();
    try {
      const res = await callHost('predict.run', {
        conversationId: cid,
        force,
        auto: Boolean(auto)
      }, 40000);
      if (disposed || seq !== predictReqSeq || cid !== state.conversationId) return;
      if (res?.ok && res.skipped) {
        state.lastAutoSig = '';
        state.lastAutoAt = 0;
        return;
      }
      if (res?.ok && res.prediction) {
        state.predictResult = res.prediction;
        state.lastAutoSig = res.prediction.transcriptSignature || state.lastAutoSig;
        if (state.predictStatus) state.predictStatus.stale = false;
      } else {
        state.predictError = res?.error || '预测失败';
      }
    } catch (err) {
      if (disposed || seq !== predictReqSeq || cid !== state.conversationId) return;
      state.predictError = err?.message || '预测失败';
    } finally {
      if (!disposed && seq === predictReqSeq) {
        state.predictLoading = false;
        updateTriggerDots();
        if (state.open) renderPopover();
      }
    }
  };

  const runContextEvaluate = async (force = true, { auto = false } = {}) => {
    if (state.contextLoading) return;
    const cid = state.conversationId;
    if (!cid) return;
    const seq = ++contextReqSeq;
    state.contextLoading = true;
    state.contextError = '';
    if (force) state.contextDismissedSig = '';
    if (state.open) renderPopover();
    try {
      const res = await callHost('context.evaluate', {
        conversationId: cid,
        force: Boolean(force),
        auto: Boolean(auto)
      }, 40000);
      if (disposed || seq !== contextReqSeq || cid !== state.conversationId) return;
      if (res?.ok && res.skipped) {
        if (auto) {
          state.lastContextAutoSig = '';
          state.lastContextAutoAt = 0;
        }
        return;
      }
      if (res?.ok && res.advice) {
        state.contextAdvice = res.advice;
        state.lastContextAutoSig = res.advice.transcriptSignature || state.lastContextAutoSig;
        if (!auto && res.advice.action === 'keep') {
          showToast('上下文健康，暂无需压缩');
        }
      } else {
        state.contextError = res?.error || '上下文评估失败';
      }
    } catch (err) {
      if (disposed || seq !== contextReqSeq || cid !== state.conversationId) return;
      state.contextError = err?.message || '上下文评估失败';
    } finally {
      if (!disposed && seq === contextReqSeq) {
        state.contextLoading = false;
        updateTriggerDots();
        if (state.open) renderPopover();
      }
    }
  };

  const syncContextStatus = async (allowAutoTrigger = false) => {
    const cid = state.conversationId;
    if (!cid) return;
    try {
      const res = await callHost('context.status', { conversationId: cid });
      if (disposed || !res?.ok || cid !== state.conversationId) return;
      const prevSig = getPredictViewSignature();
      state.contextStatus = res;
      if (res.cachedAdvice && (!state.contextAdvice || !state.contextAdvice.updatedAt || res.cachedAdvice.updatedAt >= state.contextAdvice.updatedAt)) {
        state.contextAdvice = res.cachedAdvice;
      }
      updateTriggerDots();
      if (state.open && getPredictViewSignature() !== prevSig) {
        renderPopover();
      }
      if (
        allowAutoTrigger &&
        res.autoContextAdvice === true &&
        res.hasTranscript &&
        res.readyForAutoEvaluate &&
        res.gate?.shouldAutoEvaluate &&
        !state.contextLoading &&
        res.transcriptSignature &&
        res.transcriptSignature !== state.lastContextAutoSig &&
        Date.now() - state.lastContextAutoAt >= 20000
      ) {
        state.lastContextAutoSig = res.transcriptSignature;
        state.lastContextAutoAt = Date.now();
        void runContextEvaluate(false, { auto: true });
      }
    } catch {}
  };

  const navigateToConversation = newId => {
    if (!newId) return;
    const safeSelectorId = String(newId).replace(/["\\]/g, '\\$&');
    const sidebarLink = document.querySelector?.(`a[href="/c/${safeSelectorId}"]`);
    if (sidebarLink && typeof sidebarLink.click === 'function') {
      sidebarLink.click();
      return;
    }
    const targetUrl = `/c/${encodeURIComponent(newId)}`;
    const win = globalThis.window || globalThis;
    const loc = win?.location || globalThis.location;

    const hardNavigate = () => {
      if (typeof loc?.assign === 'function') {
        loc.assign(targetUrl);
      } else if (loc) {
        loc.href = targetUrl;
      }
    };

    const historyNavigate = () => {
      try {
        const PopStateCtor = win?.PopStateEvent || globalThis.PopStateEvent;
        if (
          typeof win?.history?.pushState === 'function' &&
          typeof win?.dispatchEvent === 'function' &&
          typeof PopStateCtor === 'function'
        ) {
          win.history.pushState(null, '', targetUrl);
          win.dispatchEvent(new PopStateCtor('popstate'));
          return true;
        }
      } catch {}
      return false;
    };

    const fallbackNavigate = () => {
      if (historyNavigate()) return;
      hardNavigate();
    };

    const router = findAntigravityRouter(document);
    if (typeof router?.navigate === 'function') {
      const hasCascadeRoute = Boolean(
        router.routesByPath &&
        Object.prototype.hasOwnProperty.call(router.routesByPath, '/c/$cascadeId')
      );
      const navTarget = hasCascadeRoute
        ? { to: '/c/$cascadeId', params: { cascadeId: String(newId) } }
        : { to: targetUrl };
      const tryRouterHistoryOrFallback = () => {
        try {
          if (typeof router?.history?.push === 'function') {
            router.history.push(targetUrl);
            return;
          }
        } catch {}
        fallbackNavigate();
      };
      try {
        const maybePromise = router.navigate(navTarget);
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => tryRouterHistoryOrFallback());
        }
        return;
      } catch {
        tryRouterHistoryOrFallback();
        return;
      }
    }

    if (typeof router?.history?.push === 'function') {
      try {
        router.history.push(targetUrl);
        return;
      } catch {}
    }

    fallbackNavigate();
  };

  const runHandoffCreate = async () => {
    if (state.handoffLoading || !state.conversationId) return;
    const cid = state.conversationId;
    const seq = ++handoffCreateSeq;
    state.handoffLoading = true;
    state.handoffError = '';
    if (state.open) renderPopover();
    try {
      const res = await callHost('context.handoff.create', { conversationId: cid }, 80000);
      if (
        disposed ||
        seq !== handoffCreateSeq ||
        cid !== state.conversationId ||
        extractConversationIdFromPath(location.pathname) !== cid
      ) {
        return;
      }
      if (res?.ok && res.conversationId) {
        if (state.open) closePopover();
        showToast('已新建交接对话，正在跳转…');
        navigateToConversation(res.conversationId);
        return;
      }
      state.handoffError = res?.error || '新建交接对话失败';
      if (!state.open) showToast(state.handoffError);
    } catch (err) {
      if (
        disposed ||
        seq !== handoffCreateSeq ||
        cid !== state.conversationId ||
        extractConversationIdFromPath(location.pathname) !== cid
      ) {
        return;
      }
      state.handoffError = err?.message || '新建交接对话失败';
      if (!state.open) showToast(state.handoffError);
    } finally {
      if (!disposed && seq === handoffCreateSeq) {
        state.handoffLoading = false;
        if (state.open) renderPopover();
      }
    }
  };

  const syncPredictStatus = async (allowAutoTrigger = false) => {
    const cid = state.conversationId;
    if (!cid) return;
    try {
      const res = await callHost('predict.status', { conversationId: cid });
      if (disposed || !res?.ok || cid !== state.conversationId) return;
      const prevSig = getPredictViewSignature();
      state.predictStatus = res;
      state.predictSettings = res.settings || state.predictSettings;
      if (res.cachedPrediction && (!state.predictResult || !state.predictResult.updatedAt || res.cachedPrediction.updatedAt >= state.predictResult.updatedAt)) {
        state.predictResult = res.cachedPrediction;
      }
      updateTriggerDots();
      if (state.open) {
        if (getPredictViewSignature() !== prevSig) renderPopover();
        else syncPredictAutoCheckbox();
      }
      if (!state.contextStatus && state.predictSettings?.autoContextAdvice === true) {
        void syncContextStatus(false);
      }
      const ready = typeof res.readyForAutoPredict === 'boolean'
        ? res.readyForAutoPredict
        : res.runState === 'RUN_STATE_IDLE';
      if (
        allowAutoTrigger &&
        state.predictSettings?.autoPredict &&
        res.hasTranscript &&
        ready &&
        !state.predictLoading &&
        res.transcriptSignature &&
        res.transcriptSignature !== state.lastAutoSig &&
        (!res.cachedPrediction || res.cachedPrediction.transcriptSignature !== res.transcriptSignature) &&
        Date.now() - state.lastAutoAt >= 15000
      ) {
        state.lastAutoSig = res.transcriptSignature;
        state.lastAutoAt = Date.now();
        void runPrediction(false, { auto: true });
      }
    } catch {}
  };

  const renderContextAdvisorCard = body => {
    if (!state.conversationId) return;

    const metrics = state.contextStatus?.gate?.metrics || state.contextAdvice?.metrics || null;
    const metricsLine = formatContextMetricsLine(metrics);
    const advice = state.contextAdvice;
    const isStale = isContextAdviceStale(advice);
    const activeSig = advice?.transcriptSignature || state.contextStatus?.transcriptSignature || '';
    const isDismissed = Boolean(activeSig && activeSig === state.contextDismissedSig);

    if (state.contextLoading && !advice) {
      body.appendChild(createAgyEl('div', {
        cls: 'agy-sg-ctx-card is-quiet',
        attrs: { 'data-sg-context-card': 'true', 'data-context-action': 'loading' }
      },
        createAgyEl('div', { cls: 'agy-sg-ctx-row' },
          createAgyEl('div', { cls: 'agy-sg-ctx-summary' },
            createAgyEl('span', { cls: 'agy-sg-ctx-dot is-warn' }),
            createAgyEl('span', { cls: 'agy-sg-ctx-title', text: '评估中…' }),
            metricsLine ? createAgyEl('span', { cls: 'agy-sg-ctx-inline-metrics', title: metricsLine, text: metricsLine }) : null
          )
        )
      ));
      return;
    }

    if (state.contextError) {
      body.appendChild(createAgyEl('div', {
        cls: 'agy-sg-err',
        attrs: { 'data-sg-context-card': 'true', 'data-context-action': 'error' }
      },
        createAgyEl('span', { text: state.contextError }),
        createAgyEl('div', { cls: 'agy-sg-row' },
          createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-btn',
            attrs: { 'data-sg-context-eval': 'true' },
            text: '重试',
            on: { click: () => { void runContextEvaluate(true); } }
          })
        )
      ));
      return;
    }

    if (advice && (advice.action === 'compact' || advice.action === 'handoff') && !isDismissed && !isStale) {
      const isHandoff = advice.action === 'handoff';
      const compactCmd = advice.compactFocus ? `/compact ${advice.compactFocus}` : '/compact';

      body.appendChild(createAgyEl('div', {
        cls: `agy-sg-ctx-card ${isHandoff ? 'is-handoff' : 'is-compact'}`,
        attrs: { 'data-sg-context-card': 'true', 'data-context-action': advice.action }
      },
        createAgyEl('div', { cls: 'agy-sg-ctx-head' },
          createAgyEl('div', { cls: 'agy-sg-row' },
            createAgyEl('span', { cls: 'agy-sg-ctx-title' },
              makeStatusIcon(isHandoff ? 'handoff' : 'compact'),
              isHandoff ? '建议新开交接' : '建议压缩上下文'
            ),
            createAgyEl('span', {
              cls: `agy-sg-tag${advice.timing === 'now' ? ' warn' : ''}`,
              text: advice.timing === 'now' ? '最佳断点' : '当前步后'
            })
          ),
          createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-icon-btn',
            title: '忽略',
            attrs: { 'data-sg-context-dismiss': 'true', 'aria-label': '忽略' },
            on: {
              click: () => {
                state.contextDismissedSig = activeSig || '__dismissed__';
                updateTriggerDots();
                renderPopover();
              }
            }
          }, makeCloseIcon())
        ),
        metricsLine ? createAgyEl('div', { cls: 'agy-sg-ctx-metrics', text: metricsLine }) : null,
        advice.reason ? createAgyEl('div', { cls: 'agy-sg-reason', text: advice.reason }) : null,
        (!isHandoff && advice.compactFocus)
          ? createAgyEl('div', { cls: 'agy-sg-ctx-focus', text: `/compact ${advice.compactFocus}` })
          : null,
        createAgyEl('div', { cls: 'agy-sg-ctx-actions' },
          isHandoff
            ? [
                createAgyEl('button', {
                  type: 'button',
                  cls: 'agy-sg-btn primary',
                  disabled: state.handoffLoading,
                  attrs: { 'data-sg-context-handoff': 'true' },
                  text: state.handoffLoading ? '创建中…' : '新建交接',
                  on: { click: () => { void runHandoffCreate(); } }
                }),
                createAgyEl('button', {
                  type: 'button',
                  cls: 'agy-sg-btn',
                  disabled: state.handoffLoading,
                  attrs: { 'data-sg-context-compact': 'true' },
                  text: '/compact',
                  on: { click: () => { void applyCompactToComposer('/compact'); } }
                })
              ]
            : [
                createAgyEl('button', {
                  type: 'button',
                  cls: 'agy-sg-btn primary',
                  disabled: state.handoffLoading,
                  attrs: { 'data-sg-context-compact': 'true' },
                  text: '填入 /compact',
                  on: { click: () => { void applyCompactToComposer(compactCmd); } }
                }),
                createAgyEl('button', {
                  type: 'button',
                  cls: 'agy-sg-btn',
                  disabled: state.handoffLoading,
                  attrs: { 'data-sg-context-handoff': 'true' },
                  text: state.handoffLoading ? '创建中…' : '交接',
                  on: { click: () => { void runHandoffCreate(); } }
                })
              ],
          createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-btn ghost',
            disabled: state.contextLoading || state.handoffLoading,
            attrs: { 'data-sg-context-eval': 'true' },
            text: state.contextLoading ? '评估中…' : '重评',
            on: { click: () => { void runContextEvaluate(true); } }
          })
        ),
        state.handoffError
          ? createAgyEl('div', { cls: 'agy-sg-err', attrs: { 'data-sg-handoff-error': 'true' }, text: state.handoffError })
          : null
      ));
    }
  };

  const renderPredictTab = body => {
    renderContextAdvisorCard(body);

    const urgentContextActive = hasActiveContextAction();
    const autoChk = createAgyEl('input', {
      type: 'checkbox',
      checked: Boolean(state.predictSettings?.autoPredict),
      attrs: { 'data-sg-auto-predict': 'true' },
      on: {
        change: async () => {
          const nextVal = autoChk.checked;
          try {
            const res = await callHost('predict.settings.update', { patch: { autoPredict: nextVal } });
            if (disposed) return;
            if (res?.ok) {
              state.predictSettings = res.settings;
              syncPredictAutoCheckbox();
              if (nextVal) void syncPredictStatus(true);
              return;
            }
          } catch {}
          if (!disposed) {
            syncPredictAutoCheckbox();
          }
        }
      }
    });

    const staleLabel = (state.predictResult && state.predictStatus?.stale)
      ? formatBusyStaleLabel(state.predictStatus?.busyReason)
      : '';

    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar agy-sg-predict-bar' },
      createAgyEl('div', { cls: 'agy-sg-predict-left' },
        createAgyEl('label', { cls: 'agy-sg-check' }, autoChk, '自动'),
        staleLabel
          ? createAgyEl('span', { cls: 'agy-sg-tag warn', title: staleLabel, text: staleLabel })
          : null
      ),
      createAgyEl('div', { cls: 'agy-sg-predict-actions' },
        (state.conversationId && !urgentContextActive)
          ? createAgyEl('button', {
              type: 'button',
              cls: `agy-sg-btn ghost${state.contextLoading ? ' agy-sg-spin' : ''}`,
              disabled: state.contextLoading,
              title: state.contextLoading ? '评估上下文中…' : '评估上下文',
              attrs: {
                'data-sg-context-eval': 'true',
                'aria-label': '评估上下文',
                'aria-busy': state.contextLoading ? 'true' : 'false'
              },
              on: { click: () => { void runContextEvaluate(true); } }
            }, state.contextLoading ? makeSpinnerIcon(13) : makeEvalIcon(13), '评估')
          : null,
        (state.conversationId && !urgentContextActive)
          ? createAgyEl('span', { cls: 'agy-sg-bar-sep', attrs: { 'aria-hidden': 'true' } })
          : null,
        createAgyEl('button', {
          type: 'button',
          cls: `${urgentContextActive ? 'agy-sg-btn' : 'agy-sg-btn soft-accent'}${state.predictLoading ? ' agy-sg-spin' : ''}`,
          disabled: state.predictLoading || !state.conversationId,
          title: state.predictLoading ? '预测中…' : '预测下一步可用 Skill',
          attrs: {
            'data-sg-predict-run': 'true',
            'aria-label': '预测下一步',
            'aria-busy': state.predictLoading ? 'true' : 'false'
          },
          on: { click: () => { void runPrediction(true); } }
        }, state.predictLoading ? makeSpinnerIcon(13) : makeSparkIcon(13), '预测')
      )
    ));

    if (state.predictLoading && !state.predictResult) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '分析中…' }));
      return;
    }

    if (state.predictError) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-err' },
        createAgyEl('span', { text: state.predictError }),
        createAgyEl('div', { cls: 'agy-sg-row' },
          createAgyEl('button', { type: 'button', cls: 'agy-sg-btn', text: '重试', on: { click: () => { void runPrediction(true); } } }),
          typeof onOpenControlPage === 'function'
            ? createAgyEl('button', {
                type: 'button',
                cls: 'agy-sg-btn',
                text: '设置',
                attrs: { 'data-sg-error-settings': 'true' },
                on: {
                  click: () => {
                    closePopover();
                    onOpenControlPage('settings');
                  }
                }
              })
            : null
        )
      ));
      return;
    }

    const res = state.predictResult;
    if (!res) {
      if (!state.conversationId || state.predictStatus?.isSubagentConversation) {
        body.appendChild(createAgyEl('div', {
          cls: 'agy-sg-empty',
          text: state.conversationId ? '子代理会话需手动预测' : '进入对话后可用'
        }));
      }
      return;
    }

    const preds = Array.isArray(res.predictions) ? res.predictions : [];

    if (!preds.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '暂无需推荐 Skill' }));
      return;
    }

    for (const p of preds) {
      const effectivePrompt = p.slashCommand
        ? normalizeLeadingSlashPrompt(p.prompt, p.slashCommand)
        : (p.prompt || '');
      body.appendChild(createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-card',
        title: effectivePrompt,
        on: {
          click: () => {
            void callHost('predict.history.adopt', {
              runId: res?.runId || '',
              conversationId: state.conversationId,
              skillId: p.id || '',
              skillName: p.displayTitle || p.name || ''
            }).catch(() => {});
            void applyPromptToComposer(effectivePrompt, { slashCommand: p.slashCommand });
          }
        }
      },
        createAgyEl('div', { cls: 'agy-sg-card-head' },
          createAgyEl('div', { cls: 'agy-sg-card-main' },
            createAgyEl('span', { cls: 'agy-sg-card-title', text: p.displayTitle || p.name }),
            createAgyEl('span', { cls: 'agy-sg-card-sub', text: p.slashCommand || p.name })
          ),
          createAgyEl('div', { cls: 'agy-sg-row' },
            p.confidence === 'high' ? createAgyEl('span', { cls: 'agy-sg-tag high', text: '强推' }) : null,
            createAgyEl('span', { cls: 'agy-sg-prompt-hint', text: '↵' })
          )
        ),
        (p.reason || effectivePrompt) ? createAgyEl('div', { cls: 'agy-sg-reason', text: p.reason || effectivePrompt }) : null
      ));
    }
  };

  const renderPopover = ({ resetScroll = false } = {}) => {
    if (!state.open) return;
    if (!popoverEl) {
      popoverEl = createAgyEl('div', {
        id: WIDGET_POPOVER_ID,
        attrs: { 'data-browser-occluder': 'true' }
      });
      document.body.appendChild(popoverEl);
    }
    const viewKey = String(state.conversationId || '');
    const prevBody = popoverEl?.querySelector?.('.agy-sg-pop-body') || null;
    const sameView = !resetScroll && Boolean(prevBody) && lastRenderedViewKey === viewKey;
    const savedScrollTop = sameView ? Number(prevBody.scrollTop || 0) : 0;

    popoverEl.textContent = '';
    const body = createAgyEl('div', { cls: 'agy-sg-pop-body' });
    renderPredictTab(body);

    popoverEl.appendChild(body);
    positionPopover();
    lastRenderedViewKey = viewKey;
    if (savedScrollTop > 0) {
      body.scrollTop = savedScrollTop;
    }
  };

  const togglePopover = (card, btn) => {
    if (state.open && state.activeTrigger === btn) {
      closePopover();
      return;
    }
    const nextCid = extractConversationIdFromPath(location.pathname);
    if (nextCid !== state.conversationId) {
      resetConversationState(nextCid);
    }
    state.activeCard = card;
    state.activeTrigger = btn;
    state.open = true;
    renderPopover();
    updateTriggerDots();
    void syncPredictStatus(false);
    void syncContextStatus(false);
  };

  const mountButtons = () => {
    if (disposed) return;
    for (const w of mountedWraps) {
      if (!w.isConnected) mountedWraps.delete(w);
    }
    let mountedNew = 0;
    const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
    for (const model of triggers) {
      const card = model.closest('.surface-composer-card');
      if (!card) continue;
      const existing = card.querySelector(`[${BTN_WRAP_ATTR}="true"]`);
      if (existing) {
        mountedWraps.add(existing);
        continue;
      }

      let anchor = model;
      while (anchor.parentElement && getComputedStyle(anchor.parentElement).display !== 'flex') {
        anchor = anchor.parentElement;
      }
      if (!anchor.parentElement) continue;

      const btn = createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-trigger',
        title: 'Skill 助手',
        attrs: { 'aria-expanded': 'false', 'aria-label': 'Skill 助手' },
        on: {
          click: e => {
            e.stopPropagation();
            togglePopover(card, btn);
          }
        }
      },
        makeSparkIcon(),
        createAgyEl('span', { cls: 'agy-sg-trigger-dot' })
      );
      const wrap = createAgyEl('span', { attrs: { [BTN_WRAP_ATTR]: 'true' } }, btn);
      anchor.parentElement.insertBefore(wrap, anchor.nextSibling);
      mountedWraps.add(wrap);
      mountedNew += 1;
    }
    if (mountedNew > 0) updateTriggerDots();
  };

  let mountTimer = null;
  let mountTimerDueAt = 0;
  const scheduleMount = (delayMs = 60) => {
    if (disposed) return;
    const due = Date.now() + delayMs;
    if (mountTimer) {
      if (due >= mountTimerDueAt) return;
      clearTimeout(mountTimer);
    }
    mountTimerDueAt = due;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      mountTimerDueAt = 0;
      mountButtons();
    }, delayMs);
  };

  const getTargetEl = target => (typeof target?.closest === 'function' ? target : target?.parentElement || null);
  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver(mutations => {
        if (disposed) return;
        let disconnected = false;
        for (const w of mountedWraps) {
          if (!w.isConnected) {
            mountedWraps.delete(w);
            disconnected = true;
          }
        }
        if (disconnected) {
          scheduleMount(60);
          return;
        }
        const hasMounted = mountedWraps.size > 0;
        let lastTargetEl = null;
        let lastIgnored = false;
        let lastInMainBody = false;
        for (const m of mutations) {
          if (!m.addedNodes || m.addedNodes.length === 0) continue;
          const targetEl = getTargetEl(m.target);
          if (targetEl !== lastTargetEl) {
            lastTargetEl = targetEl;
            lastIgnored = Boolean(
              (popoverEl && targetEl && popoverEl.contains?.(targetEl)) ||
              targetEl?.closest?.('[role="navigation"], [data-side-panel-body], [data-agy-terminal-page], [data-agy-control-page]')
            );
            lastInMainBody = !lastIgnored && hasMounted && Boolean(targetEl?.closest?.('[data-main-content-body]'));
          }
          if (lastIgnored) continue;
          if (!hasMounted) {
            for (const node of m.addedNodes) {
              if (node?.nodeType === 1) {
                scheduleMount(60);
                return;
              }
            }
            continue;
          }
          for (const node of m.addedNodes) {
            if (node?.nodeType !== 1) continue;
            if (node.matches?.('.surface-composer-card, [data-testid="model-selector-trigger"]')) {
              scheduleMount(200);
              return;
            }
            if (!lastInMainBody && node.querySelector?.('[data-testid="model-selector-trigger"]')) {
              scheduleMount(200);
              return;
            }
          }
        }
      })
    : null;
  observer?.observe?.(document.body, { childList: true, subtree: true });

  const onDocClick = e => {
    if (!state.open) return;
    const target = e.target;
    if (popoverEl && popoverEl.contains(target)) return;
    if (target?.closest?.(`[${BTN_WRAP_ATTR}="true"]`)) return;
    closePopover();
  };

  const onKeyDown = e => {
    if (e.key === 'Escape' && state.open) {
      closePopover();
    }
  };

  const onResize = () => {
    if (state.open) positionPopover();
  };

  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize);

  const pollTimer = setInterval(() => {
    if (disposed) return;
    pollTick += 1;
    const nextCid = extractConversationIdFromPath(location.pathname);
    if (nextCid !== state.conversationId) {
      resetConversationState(nextCid);
      updateTriggerDots();
      if (state.open) {
        renderPopover();
      }
      if (nextCid) {
        void syncPredictStatus(false);
        if (state.open || Boolean(state.predictSettings?.autoContextAdvice)) {
          void syncContextStatus(false);
        }
      }
    } else if (document.visibilityState === 'visible' && nextCid) {
      if (state.open || !state.predictSettings || Boolean(state.predictSettings.autoPredict)) {
        void syncPredictStatus(true);
      }
      if (state.open || (Boolean(state.predictSettings?.autoContextAdvice) && pollTick % 2 === 0)) {
        void syncContextStatus(true);
      }
    }
    mountButtons();
  }, 5000);

  mountButtons();
  try {
    const hot = globalThis.__agySkillGuideHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agySkillGuideHotState;
      if (hot.open) {
        const btn = document.querySelector(`[${BTN_WRAP_ATTR}="true"] .agy-sg-trigger`);
        const card = btn?.closest?.('.surface-composer-card');
        if (card && btn) {
          togglePopover(card, btn);
        }
      }
    }
  } catch {}
  if (state.conversationId) {
    void syncPredictStatus(false);
  }

  return {
    version,
    bundleHash,
    status() {
      return {
        healthy: !disposed,
        bundleHash,
        conversationId: state.conversationId,
        mountedButtons: document.querySelectorAll?.(`[${BTN_WRAP_ATTR}="true"]`)?.length || 0,
        popoverOpen: state.open
      };
    },
    resolveBridge,
    syncPredictSettings(nextSettings) {
      if (disposed || !nextSettings || typeof nextSettings !== 'object') return;
      state.predictSettings = { ...(state.predictSettings || {}), ...nextSettings };
      syncPredictAutoCheckbox();
      if (state.conversationId) {
        if (state.predictSettings.autoPredict) void syncPredictStatus(true);
        if (state.predictSettings.autoContextAdvice) void syncContextStatus(true);
      }
    },
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      observer?.disconnect?.();
      mountedWraps.clear();
      if (mountTimer) clearTimeout(mountTimer);
      clearInterval(pollTimer);
      document.removeEventListener?.('click', onDocClick, true);
      document.removeEventListener?.('keydown', onKeyDown, true);
      window.removeEventListener?.('resize', onResize);
      try {
        if (preserveHotState) {
          globalThis.__agySkillGuideHotState = {
            open: state.open,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agySkillGuideHotState;
        }
      } catch {}
      closePopover();
      for (const el of document.querySelectorAll?.(`[${BTN_WRAP_ATTR}="true"]`) || []) {
        el.remove();
      }
      styleEl?.remove?.();
      for (const entry of pendingBridge.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Disposed'));
      }
      pendingBridge.clear();
      try { delete globalThis.__agySkillGuide; } catch {}
    }
  };
}
