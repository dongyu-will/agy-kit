import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_ORDER = Object.freeze({
  workspace: 0,
  global: 1,
  plugin: 2,
  builtin: 3
});

const DOT_DIRS = Object.freeze(['.agents', '.agent', '_agents', '_agent']);

function unquoteScalar(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return trimmed
        .slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  return trimmed;
}

/**
 * Parse YAML frontmatter and markdown body from a SKILL.md string without external dependencies.
 */
export function parseSkillFrontmatter(raw) {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  const match = text.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: text };
  }

  const lines = match[1].split('\n');
  const body = match[2] || '';
  const frontmatter = {};
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }

    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      i += 1;
      continue;
    }

    const key = kv[1];
    const rest = kv[2].trim();

    if (rest === '>' || rest === '>-' || rest === '>+' || rest === '|' || rest === '|-' || rest === '|+') {
      const isFolded = rest.startsWith('>');
      const blockLines = [];
      let baseIndent = null;
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push('');
          i += 1;
          continue;
        }
        const indent = nextLine.match(/^(\s*)/)[1].length;
        if (indent === 0) break;
        if (baseIndent === null) baseIndent = indent;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indent)));
        i += 1;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      if (isFolded) {
        const paragraphs = [];
        let buf = [];
        for (const bl of blockLines) {
          if (bl === '') {
            if (buf.length) {
              paragraphs.push(buf.join(' '));
              buf = [];
            }
          } else {
            buf.push(bl.trim());
          }
        }
        if (buf.length) paragraphs.push(buf.join(' '));
        frontmatter[key] = paragraphs.join('\n').trim();
      } else {
        frontmatter[key] = blockLines.join('\n').trimEnd();
      }
      continue;
    }

    if (rest === '') {
      const nested = {};
      const contLines = [];
      let isNestedMap = false;
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          i += 1;
          continue;
        }
        const indent = nextLine.match(/^(\s*)/)[1].length;
        if (indent === 0) break;
        const subKv = nextLine.trim().match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
        if (subKv) {
          isNestedMap = true;
          nested[subKv[1]] = unquoteScalar(subKv[2]);
        } else {
          contLines.push(nextLine.trim());
        }
        i += 1;
      }
      frontmatter[key] = isNestedMap ? nested : contLines.join(' ').trim();
      continue;
    }

    const parts = [rest];
    if (!rest.startsWith('"') && !rest.startsWith("'") && rest !== 'true' && rest !== 'false') {
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          i += 1;
          continue;
        }
        const indent = nextLine.match(/^(\s*)/)[1].length;
        if (indent === 0) break;
        parts.push(nextLine.trim());
        i += 1;
      }
      frontmatter[key] = unquoteScalar(parts.join(' '));
      continue;
    }

    frontmatter[key] = unquoteScalar(rest);
    i += 1;
  }

  return { frontmatter, body };
}

/**
 * Read explicit plugin enabled overrides from ~/.gemini/config/config.json.
 * Only stores entries with an explicit boolean `enabled` property.
 */
function readPluginStates(configPath) {
  if (!configPath || !existsSync(configPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    const plugins = parsed?.plugins;
    if (!plugins || typeof plugins !== 'object') return {};
    const out = {};
    for (const [key, value] of Object.entries(plugins)) {
      if (typeof value?.enabled === 'boolean') {
        out[key] = value.enabled;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Determine how a skill can be triggered from its frontmatter flags.
 */
export function inferTriggerMode(frontmatter = {}) {
  if (frontmatter['disable-model-invocation'] === true) return 'manual';
  if (frontmatter['disable-slash-command'] === true || frontmatter['user-invocable'] === false) return 'auto';
  return 'both';
}

/**
 * Infer whether a skill is an actionable user-facing move ('action') or passive background
 * guidance/internal mechanism ('background').
 */
export function inferDefaultCopilotRole({
  name = '',
  source = '',
  triggerMode,
  description = '',
  frontmatter = {},
  ruleEnforced = false,
  internalOnly = false,
  isRetrievalDoc = false,
  isPlatformDocBundle = false
} = {}) {
  if (triggerMode === 'manual') return 'action';
  if (triggerMode === 'auto') return 'background';
  const rawOverride = typeof frontmatter['copilot-role'] === 'string'
    ? frontmatter['copilot-role'].trim().toLowerCase()
    : '';
  if (rawOverride === 'action' || rawOverride === 'background') {
    return rawOverride;
  }
  if (ruleEnforced || internalOnly) return 'background';
  if (String(name || '').trim().toLowerCase() === 'skill-guide') return 'background';
  if (isPlatformDocBundle || isRetrievalDoc) return 'background';
  const desc = String(description || '');
  if (
    /\bmandatory:\s*execute\s+first\b/i.test(desc) ||
    /\bread\s+this\s+skill\s+by\s+default\b/i.test(desc) ||
    /\bonly\s+for\s+the\s+(?:native-swarm\s+)?(?:worker|coordinator|monitor|narrator)\b/i.test(desc) ||
    /\boutside\s+\/[a-z0-9_-]+,\s*do\s+not\s+load\s+this\b/i.test(desc) ||
    /\bcomprehensive\s+guide\b/i.test(desc) ||
    /\bguidelines?\s+for\s+interacting\s+with\b/i.test(desc) ||
    /\buse\s+this\s+skill\s+when\s+you\s+want\s+to\s+show\s+the\s+user\b/i.test(desc) ||
    (/\bwith\s+the\s+`[a-z0-9_]+`\s+tool\b/i.test(desc) && !/\/[a-z][a-z0-9_-]{1,}/.test(desc))
  ) {
    return 'background';
  }
  return 'action';
}

const VALID_TASK_WEIGHTS = new Set(['light', 'standard', 'heavy']);
const HEAVY_SKILL_NAME_RE = /^(?:swarm|afk|run-workflow|nightly-release-ship|interface-review|better-interface|project-docs-triad|upskill|break|variant|state-machine)$/;
const HEAVY_PSTACK_NAME_RE = /^pstack-(?:mode|interrogate|blast-radius|architect|arena|fanout|figure-it-out|formal-verify|statechart|benchmark|verify-gen|correct)$/;
const HEAVY_SUFFIX_NAME_RE = /(?:-audit|-review|-ship|-benchmark|-interrogate|-blast-radius)$/;
const HEAVY_TEXT_EN_RE = /\b(?:adversarial|hostile|blast[- ]radius|formal(?:ly)?\s+verif|tla\+|lean\s*4|multi[- ]agent|swarm|parallel\s+slice|fan[- ]?out|competing\s+solutions|large[- ]scale\s+migration|multi[- ]phase|multiple\s+repos|autonomous\s+exploration|stress[- ]?test|full\s+(?:audit|review)|cross[- ]module|end[- ]to[- ]end\s+verification)\b/i;
const HEAVY_TEXT_ZH_RE = /(?:对抗性|敌意|连锁破坏|影响范围|形式化验证|多智能体|多代理|并行分片|竞技场|自主攻坚|离线自主|极限压测|多仓库|全面体检|全面排查|全面审计|跨模块|重大修改|大型迁移|多阶段任务|严谨工程模式)/;
const LIGHT_SKILL_NAME_RE = /^(?:better-(?:writing|ui|colors|layout|motion|typography)|branch-session|explain-interface|toy|rxs-ops|pstack-(?:unslop|no-comments|ketchup|recall|reframe|sharpen|why|help))$/;

function normalizeTaskWeight(raw) {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_TASK_WEIGHTS.has(value) ? value : '';
}

/**
 * Infer whether a skill is a lightweight single-point action ('light'), standard ('standard'),
 * or heavyweight workflow/audit/multi-agent gate ('heavy').
 */
export function inferDefaultTaskWeight({
  name = '',
  description = '',
  frontmatter = {},
  headings = []
} = {}) {
  const override = normalizeTaskWeight(frontmatter['task-weight'] || frontmatter['copilot-weight']);
  if (override) return override;

  const cleanName = String(name || '').trim().toLowerCase();
  if (
    HEAVY_SKILL_NAME_RE.test(cleanName) ||
    HEAVY_PSTACK_NAME_RE.test(cleanName) ||
    HEAVY_SUFFIX_NAME_RE.test(cleanName)
  ) {
    return 'heavy';
  }

  const text = `${String(description || '')} ${Array.isArray(headings) ? headings.join(' ') : ''}`;
  if (HEAVY_TEXT_EN_RE.test(text) || HEAVY_TEXT_ZH_RE.test(text)) {
    return 'heavy';
  }

  if (LIGHT_SKILL_NAME_RE.test(cleanName)) {
    return 'light';
  }

  return 'standard';
}

/**
 * Heuristic fallback category when no curated Chinese guide card exists yet.
 */
function inferDefaultCategory(skill) {
  const hay = `${skill?.name || ''} ${skill?.pluginDir || ''} ${skill?.description || ''}`.toLowerCase();
  if (/(\bui\b|\bcolor|\btypography|\blayout|\bmotion|\binterface|\bdesign|\bfigma|\bwriting|\bvariant|better-|frontend-design)/.test(hay)) {
    return '界面与设计';
  }
  if (/(\bbrowser|\bchrome|extension|\bweb\b|\bhtml\b|\bcss\b|\bdom\b|context7|ego-browser|cloudflare|modern-web)/.test(hay)) {
    return '前端与浏览器';
  }
  if (/(\bgemini|\bgenie|\bomni\b|\blive\b|\bimage|\bvideo|\bspeech|\bmusic|\btts\b)/.test(hay)) {
    return 'AI 与媒体';
  }
  if (/(\bautomation|\bworkflow|\bswarm|\bafk\b|\bbreak\b|pstack|state-machine|upskill)/.test(hay)) {
    return '自动化与工作流';
  }
  if (/(\bplugin|customization|antigravity|conversation|branch-session|\bmigrate|skill-guide)/.test(hay)) {
    return 'Antigravity 管理';
  }
  if (/(\bcode\b|codegraph|\bgit\b|github|android|\btest|\bverify|\bdebug|\bbench|\breview|\barchitect)/.test(hay)) {
    return '开发与代码';
  }
  return '其他';
}

function isDir(targetPath) {
  try {
    return statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function isFile(targetPath) {
  try {
    return statSync(targetPath).isFile();
  } catch {
    return false;
  }
}

function safeRealpath(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolve(targetPath);
  }
}

/**
 * Convert a local path or file:// URI into a verified existing directory path.
 */
function resolveWorkspacePath(input) {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  let fsPath = trimmed;
  if (/^file:\/\//i.test(trimmed)) {
    try {
      fsPath = fileURLToPath(trimmed);
    } catch {
      return '';
    }
  } else if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(trimmed)) {
    return '';
  }
  const resolved = resolve(fsPath);
  return isDir(resolved) ? resolved : '';
}

/**
 * Normalize single and multiple workspace paths/URIs into unique existing directory paths.
 */
export function normalizeWorkspaceDirs(workspaceDir = '', workspaceDirs = []) {
  const candidates = [];
  if (typeof workspaceDir === 'string' && workspaceDir.trim()) {
    candidates.push(workspaceDir);
  }
  if (Array.isArray(workspaceDirs)) {
    for (const item of workspaceDirs) {
      if (typeof item === 'string' && item.trim()) {
        candidates.push(item);
      }
    }
  }
  const out = [];
  const seen = new Set();
  for (const raw of candidates) {
    const resolved = resolveWorkspacePath(raw);
    if (!resolved) continue;
    const canonical = safeRealpath(resolved);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    out.push(resolved);
  }
  return out;
}

/**
 * Resolve workspace directory paths associated with an Antigravity projectId
 * by reading ~/.gemini/config/projects/<projectId>.json.
 */
export function resolveProjectWorkspaceDirs(
  projectId,
  { home = homedir(), configDir = join(home, '.gemini', 'config') } = {}
) {
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9._-]+$/.test(projectId)) {
    return [];
  }
  const projectFile = join(configDir, 'projects', `${projectId}.json`);
  if (!isFile(projectFile)) return [];
  try {
    const parsed = JSON.parse(readFileSync(projectFile, 'utf8'));
    const resources = parsed?.projectResources?.resources;
    if (!Array.isArray(resources)) return [];
    const uris = resources
      .map(r => (typeof r?.folderUri === 'string' ? r.folderUri : ''))
      .filter(Boolean);
    return normalizeWorkspaceDirs('', uris);
  } catch {
    return [];
  }
}

function makeWorkspaceScopeKey(wsRoot) {
  const name = basename(wsRoot) || 'workspace';
  const digest = createHash('sha256').update(safeRealpath(wsRoot)).digest('hex').slice(0, 6);
  return `${name}-${digest}`;
}

function collectWorkspaceHierarchy(wsDir) {
  const chain = [];
  let current = resolve(wsDir);
  while (true) {
    chain.push(current);
    if (existsSync(join(current, '.git'))) {
      return chain;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return [resolve(wsDir)];
}

function extractHeadings(body) {
  const out = [];
  for (const line of String(body || '').split('\n')) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      out.push(m[1].replace(/[*`]/g, '').trim());
      if (out.length >= 8) break;
    }
  }
  return out;
}

const MAX_RULE_FILE_BYTES = 128 * 1024;
const scanHintsMap = new WeakMap();

function collectSkillRefsFromRulesDir(rulesDir, targetSet) {
  if (!isDir(rulesDir)) return;
  for (const entryName of listDirEntries(rulesDir)) {
    const lowerName = entryName.toLowerCase();
    if (!lowerName.endsWith('.md') && !lowerName.endsWith('.mdc')) continue;
    const filePath = join(rulesDir, entryName);
    try {
      const st = statSync(filePath);
      if (!st.isFile() || st.size > MAX_RULE_FILE_BYTES) continue;
      const content = readFileSync(filePath, 'utf8');
      for (const m of content.matchAll(/([a-zA-Z0-9_-]+)[/\\]SKILL\.md/g)) {
        if (m[1]) targetSet.add(m[1].toLowerCase());
      }
    } catch {}
  }
}

function collectRuleEnforcedSkills(configDir, workspaceContexts, pluginStates) {
  const enforced = new Set();
  collectSkillRefsFromRulesDir(join(configDir, 'rules'), enforced);

  const pluginsDir = join(configDir, 'plugins');
  for (const pluginDir of listDirEntries(pluginsDir)) {
    const pluginPath = join(pluginsDir, pluginDir);
    if (!isDir(pluginPath)) continue;
    if (!isPluginEnabled(pluginPath, pluginDir, pluginStates)) continue;
    collectSkillRefsFromRulesDir(join(pluginPath, 'rules'), enforced);
  }

  for (const ctx of workspaceContexts) {
    for (const dir of ctx.hierarchy) {
      for (const dot of DOT_DIRS) {
        collectSkillRefsFromRulesDir(join(dir, dot, 'rules'), enforced);
      }
    }
  }
  return enforced;
}

function loadSkillEntry(filePath, meta) {
  let raw = '';
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  const { frontmatter, body } = parseSkillFrontmatter(raw);
  const dirName = basename(join(filePath, '..'));
  const name = typeof frontmatter.name === 'string' && frontmatter.name.trim()
    ? frontmatter.name.trim()
    : dirName;
  const description = typeof frontmatter.description === 'string'
    ? frontmatter.description.replace(/\s+/g, ' ').trim()
    : '';
  const triggerMode = inferTriggerMode(frontmatter);
  const ruleEnforced = Boolean(meta.ruleEnforcedSkills?.has(name.toLowerCase()));
  const explicitOverride = typeof frontmatter['copilot-role'] === 'string'
    ? frontmatter['copilot-role'].trim().toLowerCase()
    : '';
  const explicitCopilotRole = explicitOverride === 'action' || explicitOverride === 'background'
    ? explicitOverride
    : '';
  const explicitTaskWeight = normalizeTaskWeight(frontmatter['task-weight'] || frontmatter['copilot-weight']);
  const headings = extractHeadings(body);
  const taskWeight = inferDefaultTaskWeight({
    name,
    description,
    frontmatter,
    headings
  });
  const internalOnly = (
    /\bonly\s+for\s+the\s+(?:native-swarm\s+)?(?:worker|coordinator|monitor|narrator)\b/i.test(description) ||
    /\boutside\s+\/[a-z0-9_-]+,\s*do\s+not\s+load\s+this\b/i.test(description)
  );
  const bodyHead = body.slice(0, 2000);
  const isRetrievalDoc = (
    /\bprefer\s+retrieval\s+over\s+pre-training\b/i.test(bodyHead) ||
    /^##\s+retrieval\s+sources\b/im.test(bodyHead)
  );
  const copilotRole = inferDefaultCopilotRole({
    name,
    source: meta.source,
    triggerMode,
    description,
    frontmatter,
    ruleEnforced,
    internalOnly,
    isRetrievalDoc,
    isPlatformDocBundle: false
  });
  const contentHash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const skillDir = join(filePath, '..');
  const hasReferences = isDir(join(skillDir, 'references')) || isDir(join(skillDir, 'docs'));

  const pluginSegment = meta.pluginDir ? `${meta.pluginDir}/` : '';
  const id = meta.source === 'workspace' && meta.workspaceScopeKey
    ? `workspace:${meta.workspaceScopeKey}/${pluginSegment}${name}`
    : `${meta.source}:${pluginSegment}${name}`;

  const baseSkill = {
    id,
    name,
    description,
    source: meta.source,
    pluginDir: meta.pluginDir || '',
    pluginName: meta.pluginName || '',
    workspaceRoot: meta.workspaceRoot || '',
    workspaceName: meta.workspaceName || '',
    enabled: meta.enabled !== false,
    triggerMode,
    ruleEnforced,
    internalOnly,
    explicitCopilotRole,
    copilotRole,
    explicitTaskWeight,
    taskWeight,
    slashCommand: triggerMode === 'auto' ? '' : `/${name}`,
    filePath,
    contentHash,
    headings,
    hasReferences
  };
  scanHintsMap.set(baseSkill, {
    isRetrievalDoc,
    pluginHasMcp: Boolean(meta.pluginHasMcp)
  });
  baseSkill.category = inferDefaultCategory(baseSkill);
  return baseSkill;
}

function readPluginManifest(pluginPath) {
  const candidates = [
    join(pluginPath, 'plugin.json'),
    join(pluginPath, '.antigravity-plugin', 'plugin.json'),
    join(pluginPath, '.gemini-plugin', 'plugin.json')
  ];
  for (const manifestPath of candidates) {
    if (!isFile(manifestPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function isPluginEnabled(pluginPath, pluginDir, pluginStates) {
  if (Object.prototype.hasOwnProperty.call(pluginStates, pluginDir)) {
    return pluginStates[pluginDir];
  }
  const manifest = readPluginManifest(pluginPath);
  if (manifest?.disabled === true) {
    return false;
  }
  return true;
}

function readPluginDisplayName(pluginPath, fallbackDir) {
  const manifest = readPluginManifest(pluginPath);
  return String(manifest?.displayName || manifest?.name || fallbackDir).trim() || fallbackDir;
}

function listDirEntries(dirPath) {
  if (!isDir(dirPath)) return [];
  try {
    return readdirSync(dirPath).sort();
  } catch {
    return [];
  }
}

function compileFilterPatterns(patterns) {
  if (!Array.isArray(patterns) || patterns.length === 0) return [];
  return patterns
    .filter(p => typeof p === 'string' && p.trim())
    .map(p => {
      try {
        return new RegExp(`^(?:${p})$`);
      } catch {
        return p;
      }
    });
}

function matchesPatternList(name, compiled) {
  return compiled.some(matcher => (
    matcher instanceof RegExp ? matcher.test(name) : matcher === name
  ));
}

function matchesFilter(name, includeOnly = [], exclude = []) {
  if (includeOnly.length > 0 && !matchesPatternList(name, includeOnly)) {
    return false;
  }
  if (exclude.length > 0 && matchesPatternList(name, exclude)) {
    return false;
  }
  return true;
}

function resolveConfigPath(rawPath, currentBaseDir, fallbackRoot, home) {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return resolve(trimmed);
  }
  if (trimmed === '~') {
    return resolve(home);
  }
  if (trimmed.startsWith('~/')) {
    return resolve(home, trimmed.slice(2));
  }
  const primary = resolve(currentBaseDir, trimmed);
  if (existsSync(primary) || !fallbackRoot) {
    return primary;
  }
  const fallback = resolve(fallbackRoot, trimmed);
  return existsSync(fallback) ? fallback : primary;
}

function loadDeclaredEntries(
  configFilePath,
  { home, baseDir, fallbackRoot, visited = new Set(), inheritedInclude = [], inheritedExclude = [] }
) {
  if (!isFile(configFilePath)) return [];
  const canonical = safeRealpath(configFilePath);
  if (visited.has(canonical)) return [];
  visited.add(canonical);

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(configFilePath, 'utf8'));
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object') return [];

  const results = [];
  if (Array.isArray(parsed.inherits)) {
    for (const inh of parsed.inherits) {
      const inhPath = resolveConfigPath(inh?.path, baseDir, fallbackRoot, home);
      if (!inhPath) continue;
      const nextInclude = inh?.include_only?.length ? compileFilterPatterns(inh.include_only) : inheritedInclude;
      const nextExclude = [...inheritedExclude, ...compileFilterPatterns(inh?.exclude)];
      results.push(...loadDeclaredEntries(inhPath, {
        home,
        baseDir: dirname(inhPath),
        fallbackRoot,
        visited,
        inheritedInclude: nextInclude,
        inheritedExclude: nextExclude
      }));
    }
  }

  if (Array.isArray(parsed.entries)) {
    for (const entry of parsed.entries) {
      const dirPath = resolveConfigPath(entry?.path, baseDir, fallbackRoot, home);
      if (!dirPath || !isDir(dirPath)) continue;
      results.push({
        dirPath,
        includeOnly: entry?.include_only?.length ? compileFilterPatterns(entry.include_only) : inheritedInclude,
        exclude: [...inheritedExclude, ...compileFilterPatterns(entry?.exclude)]
      });
    }
  }

  return results;
}

function scanSkillsFromDir(skillsDir, meta, pushSkill, { includeOnly = [], exclude = [] } = {}) {
  for (const entryName of listDirEntries(skillsDir)) {
    if (!matchesFilter(entryName, includeOnly, exclude)) continue;
    const entryPath = join(skillsDir, entryName);
    if (!isDir(entryPath)) continue;
    const skillMd = join(entryPath, 'SKILL.md');
    if (isFile(skillMd)) {
      pushSkill(loadSkillEntry(skillMd, meta));
    }
  }
}

function scanPluginsFromDir(pluginsDir, metaBase, pluginStates, includeDisabled, pushSkill, { includeOnly = [], exclude = [] } = {}) {
  for (const pluginDir of listDirEntries(pluginsDir)) {
    if (!matchesFilter(pluginDir, includeOnly, exclude)) continue;
    const pluginPath = join(pluginsDir, pluginDir);
    if (!isDir(pluginPath)) continue;
    const skillsDir = join(pluginPath, 'skills');
    if (!isDir(skillsDir)) continue;
    const enabled = isPluginEnabled(pluginPath, pluginDir, pluginStates);
    if (!includeDisabled && !enabled) continue;
    const pluginName = readPluginDisplayName(pluginPath, pluginDir);
    const pluginHasMcp = isFile(join(pluginPath, 'mcp.json')) || isFile(join(pluginPath, 'mcp_config.json'));
    for (const skillDir of listDirEntries(skillsDir)) {
      const skillMd = join(skillsDir, skillDir, 'SKILL.md');
      if (isFile(skillMd)) {
        pushSkill(loadSkillEntry(skillMd, {
          ...metaBase,
          pluginDir,
          pluginName,
          pluginHasMcp,
          enabled
        }));
      }
    }
  }
}

function scanWorkspaceDotDirs(workspaceContexts, pluginStates, includeDisabled, pushSkill) {
  for (const ctx of workspaceContexts) {
    for (const dir of ctx.hierarchy) {
      for (const dot of DOT_DIRS) {
        const dotPath = join(dir, dot);
        scanSkillsFromDir(join(dotPath, 'skills'), ctx.wsMeta, pushSkill);
        scanPluginsFromDir(join(dotPath, 'plugins'), ctx.wsMeta, pluginStates, includeDisabled, pushSkill);
      }
    }
  }
}

function scanWorkspaceDeclaredConfigs(workspaceContexts, home, pluginStates, includeDisabled, pushSkill) {
  for (const ctx of workspaceContexts) {
    for (const dir of ctx.hierarchy) {
      for (const dot of DOT_DIRS) {
        const dotPath = join(dir, dot);
        for (const decl of loadDeclaredEntries(join(dotPath, 'skills.json'), {
          home,
          baseDir: dir,
          fallbackRoot: ctx.repoRoot
        })) {
          scanSkillsFromDir(decl.dirPath, ctx.wsMeta, pushSkill, decl);
        }
        for (const decl of loadDeclaredEntries(join(dotPath, 'plugins.json'), {
          home,
          baseDir: dir,
          fallbackRoot: ctx.repoRoot
        })) {
          scanPluginsFromDir(decl.dirPath, ctx.wsMeta, pluginStates, includeDisabled, pushSkill, decl);
        }
      }
    }
  }
}

function scanGlobalDiscovery(configDir, pluginStates, includeDisabled, pushSkill) {
  const globalSkillsDir = join(configDir, 'skills');
  for (const entryName of listDirEntries(globalSkillsDir)) {
    const entryPath = join(globalSkillsDir, entryName);
    if (!isDir(entryPath)) continue;
    const directMd = join(entryPath, 'SKILL.md');
    if (isFile(directMd)) {
      pushSkill(loadSkillEntry(directMd, { source: 'global', enabled: true }));
    } else {
      for (const subName of listDirEntries(entryPath)) {
        const subMd = join(entryPath, subName, 'SKILL.md');
        if (isFile(subMd)) {
          pushSkill(loadSkillEntry(subMd, { source: 'global', enabled: true }));
        }
      }
    }
  }
  scanPluginsFromDir(join(configDir, 'plugins'), { source: 'plugin' }, pluginStates, includeDisabled, pushSkill);
}

function scanBuiltinCustomizations(appDataDir, pluginStates, includeDisabled, pushSkill) {
  scanSkillsFromDir(join(appDataDir, 'builtin', 'skills'), { source: 'builtin', enabled: true }, pushSkill);
  scanPluginsFromDir(join(appDataDir, 'builtin', 'plugins'), { source: 'builtin' }, pluginStates, includeDisabled, pushSkill);
}

function scanGlobalDeclaredConfigs(configDir, home, pluginStates, includeDisabled, pushSkill) {
  for (const decl of loadDeclaredEntries(join(configDir, 'skills.json'), {
    home,
    baseDir: configDir,
    fallbackRoot: configDir
  })) {
    scanSkillsFromDir(decl.dirPath, { source: 'global', enabled: true }, pushSkill, decl);
  }
  for (const decl of loadDeclaredEntries(join(configDir, 'plugins.json'), {
    home,
    baseDir: configDir,
    fallbackRoot: configDir
  })) {
    scanPluginsFromDir(decl.dirPath, { source: 'plugin' }, pluginStates, includeDisabled, pushSkill, decl);
  }
}

/**
 * Scan active workspace, global, plugin, and built-in skills in Antigravity loading priority order.
 * By default returns only active/enabled skills deduplicated by skill name (highest priority wins).
 */
export function scanSkills({
  home = homedir(),
  env = process.env,
  configDir = join(home, '.gemini', 'config'),
  appDataDir = env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity'),
  workspaceDir = '',
  workspaceDirs = [],
  includeDisabled = false
} = {}) {
  const pluginStates = readPluginStates(join(configDir, 'config.json'));
  const normalizedWorkspaces = normalizeWorkspaceDirs(workspaceDir, workspaceDirs);
  const results = [];
  const seenRealPaths = new Set();
  const activeByName = new Map();
  const seenDisabledIds = new Set();

  const pushSkill = entry => {
    if (!entry) return;
    if (!includeDisabled && !entry.enabled) return;

    const realFile = safeRealpath(entry.filePath);
    if (seenRealPaths.has(realFile)) return;
    seenRealPaths.add(realFile);

    if (entry.enabled) {
      const existing = activeByName.get(entry.name);
      if (existing) {
        existing.overriddenSources.push({
          id: entry.id,
          source: entry.source,
          pluginName: entry.pluginName,
          workspaceName: entry.workspaceName || '',
          filePath: entry.filePath
        });
        return;
      }
      entry.overriddenSources = [];
      activeByName.set(entry.name, entry);
      results.push(entry);
      return;
    }

    if (seenDisabledIds.has(entry.id)) return;
    seenDisabledIds.add(entry.id);
    entry.overriddenSources = [];
    results.push(entry);
  };

  const workspaceContexts = normalizedWorkspaces.map(wsDir => {
    const hierarchy = collectWorkspaceHierarchy(wsDir);
    const repoRoot = hierarchy[hierarchy.length - 1];
    const scopeKey = makeWorkspaceScopeKey(repoRoot);
    const workspaceName = basename(repoRoot) || repoRoot;
    return {
      hierarchy,
      repoRoot,
      wsMeta: {
        source: 'workspace',
        enabled: true,
        workspaceRoot: repoRoot,
        workspaceName,
        workspaceScopeKey: scopeKey
      }
    };
  });

  scanWorkspaceDotDirs(workspaceContexts, pluginStates, includeDisabled, pushSkill);
  scanWorkspaceDeclaredConfigs(workspaceContexts, home, pluginStates, includeDisabled, pushSkill);
  scanGlobalDiscovery(configDir, pluginStates, includeDisabled, pushSkill);
  scanBuiltinCustomizations(appDataDir, pluginStates, includeDisabled, pushSkill);
  scanGlobalDeclaredConfigs(configDir, home, pluginStates, includeDisabled, pushSkill);

  const ruleEnforcedSkills = collectRuleEnforcedSkills(configDir, workspaceContexts, pluginStates);
  const pluginBothRefCounts = new Map();
  for (const entry of results) {
    if (entry.source === 'plugin' && entry.pluginDir && entry.triggerMode === 'both' && entry.hasReferences) {
      pluginBothRefCounts.set(entry.pluginDir, (pluginBothRefCounts.get(entry.pluginDir) || 0) + 1);
    }
  }
  for (const entry of results) {
    const hints = scanHintsMap.get(entry) || {};
    const isPlatformDocBundle = Boolean(
      entry.source === 'plugin' &&
      entry.hasReferences &&
      (hints.pluginHasMcp || (entry.pluginDir && (pluginBothRefCounts.get(entry.pluginDir) || 0) >= 4))
    );
    entry.ruleEnforced = ruleEnforcedSkills.has(entry.name.toLowerCase());
    entry.copilotRole = inferDefaultCopilotRole({
      name: entry.name,
      source: entry.source,
      triggerMode: entry.triggerMode,
      description: entry.description,
      frontmatter: entry.explicitCopilotRole ? { 'copilot-role': entry.explicitCopilotRole } : {},
      ruleEnforced: entry.ruleEnforced,
      internalOnly: entry.internalOnly,
      isRetrievalDoc: Boolean(hints.isRetrievalDoc),
      isPlatformDocBundle
    });
  }

  results.sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    const sa = SOURCE_ORDER[a.source] ?? 9;
    const sb = SOURCE_ORDER[b.source] ?? 9;
    if (sa !== sb) return sa - sb;
    const pa = a.pluginName.localeCompare(b.pluginName);
    if (pa !== 0) return pa;
    return a.name.localeCompare(b.name);
  });

  return results;
}
