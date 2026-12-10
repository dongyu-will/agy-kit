# Agy Kit

English | [简体中文](./README.zh-CN.md)

**Agy Kit** is a zero-dependency Antigravity Desktop plugin (`Node.js >= 22.0.0`, `node:*` built-ins only) unifying **Agy Shell** workspace UI enhancements, **Skill Copilot** (next-step Skill predictions, Chinese guide cards, and Context Advisor), and **Runtime Speed Statistics** under a single sidecar, a single CDP connection, and a single native control panel.

---

## Highlights

- **Zero external dependencies**: Built exclusively with Node.js standard libraries (`node:http`, `node:sqlite`, `node:fs`, `node:child_process`, `node:crypto`). Injected browser widgets inherit Antigravity's light/dark theme tokens automatically.
- **Built for daily Antigravity workflows**: Restores a collapsible 48px sidebar rail, keeps empty workspaces accessible, unifies maximized side-panel tabs, adds responsive device presets to the built-in browser, and turns your installed skills and context health into actionable composer assistance.
- **Fast and restrained**: Clearly healthy or overloaded conversations resolve locally in milliseconds via a deterministic fast-path; next-step skill predictions calibrate against actual edit scale and skill weight instead of spamming heavyweight audit workflows on minor tweaks.
- **Two-tier hot reload**: Frontend widget edits re-inject on the fly; backend edits run a syntax gate before restarting the sidecar cleanly.

---

## Features

### 1. Native UI Enhancements (Agy Shell)

| Feature | Setting Key | Description |
| :--- | :--- | :--- |
| **48px Collapsed Sidebar Rail** | `sidebarHoverRail` | Keeps a 48px icon rail when collapsed and expands cleanly on hover. |
| **Keep Empty Workspaces** | `keepEmptyWorkspaces` | Keeps workspaces visible in the sidebar after all conversations are archived, with quick new-chat, pinning, and removal actions. |
| **Unified Top-Bar Tabs** | `topBarUnifiedTabs` | Surfaces unified conversation, files, review, and terminal tabs when the side panel is maximized. |
| **Browser Resolution Toolbar** | `browserToolbar` | Adds mobile, tablet, and desktop viewport presets plus orientation rotation next to the built-in browser address bar. |
| **Pi Terminal Conversations** | `terminalConversations` | Opens live Pi / shell terminal pages directly from workspaces and new-chat actions, keeping sessions alive in the background with auto titles and OSC status. |

### 2. Composer Assistant & Context Advisor (`skillCopilot`)

Mounts a lightweight button beside the composer model selector:

- **Context Health Advisor & One-Click Handoff**
  - **Model-tier adaptive thresholds**: Distinguishes Pro vs. Flash tiers and evaluates prompt tokens, turns since last compact, median TTFT, cache hit ratio, tool noise ratio, large tool outputs, image context count, and repeated compactions.
  - **Local fast-path + lightweight semantic check**: Clearly healthy (`keep`) and clearly overloaded/repeatedly-compacted (`handoff`) conversations resolve locally with zero LLM latency; only the middle warning zone invokes a lightweight model to judge whether the conversation is at a natural breakpoint.
  - **One-click actions**: Inserts a pre-focused `/compact` slash mention directly into the composer, or synthesizes a structured handoff brief (goal, confirmed facts, key files, next steps) and opens a fresh conversation inheriting the original `projectId`, `environmentId`, and model tier.
- **Proportional Next-Step Skill Prediction**
  - **Scope-aware filtering**: Resolves active skills in Antigravity loading order (`workspace > global > plugin > builtin`) and filters out passive/background rules and internal worker skills.
  - **Edit-scale & skill-weight matching**: Measures edit scope (`none` / `tiny` / `small` / `medium` / `large`, including batch `agy-fast` edits) alongside each skill's `taskWeight` (`light` / `standard` / `heavy`) and `whenNotToUse` boundary. Caps review/audit recommendations to at most one per turn, suppresses heavyweight gates on tiny edits, and lights up the composer indicator dot only on `high`-confidence recommendations or urgent context advice.
  - **Native slash mention insertion**: Clicking any prediction card inserts the prompt and `/command` using Antigravity's native typeahead mention node.
- **Plain-Language Skill Guide Cards**
  - Works with [skills/skill-guide/SKILL.md](file:///Users/dongyu/Documents/agy/agy-kit/skills/skill-guide/SKILL.md) to incrementally generate readable Chinese titles, summaries, usage scenarios, `whenNotToUse` guardrails, `taskWeight` levels, and ready-to-send prompts.

### 3. Unified Native Control Panel & Local Observability

Adds an **Agy Kit** entry to the Antigravity sidebar (plus an auxiliary sidecar web UI) with 6 sections:

1. **Features & Maintenance**: Master switch (`enabled`), individual toggles and live mount status for all 6 modules (including `terminalConversations`), one-click relaunch into debug mode, and GitHub update checking/applying.
2. **Runtime Speed**: Zero-dependency read-only analyzer over Antigravity's local SQLite conversation databases and transcripts—reporting effective output throughput (`tok/s`), median/P90 TTFT, step latency, local tool execution time, hourly/daily trends, per-model comparisons, and API error/retry diagnostics.
3. **Skill Guide**: Browse and search active workspace-scoped skill cards by category, batch-generate missing guides, or copy/apply prompts.
4. **Usage Stats**: Track global and per-conversation invocation counts and recency for each skill.
5. **Run History**: Inspect every prediction, context evaluation, handoff, and guide generation run (trigger mode, channel/model, latency, token breakdown, and summary).
6. **Model Settings**:
   - **Built-in Antigravity models**: Choose `flash_lite` / `flash` / `pro` (context evaluations automatically route to `flash_lite` for speed; handoff synthesis has its own model selector).
   - **Direct API channels**: Configure **Gemini API** (with `thinkingBudget: 0` on non-handoff Gemini 2.5 Flash calls for sub-second responses) or any **OpenAI-compatible** endpoint, bypassing temporary conversation cold-start overhead.
   - **Automation toggles**: Independently toggle automatic next-step prediction and automatic context evaluation.

---

## Quick Start

### Prerequisites

- **Node.js** `>= 22.0.0` (uses built-in `node:sqlite`)
- **Antigravity Desktop** (macOS or Linux)

### Install & Launch

```bash
git clone git@github.com:dongyu-will/agy-kit.git
cd agy-kit

# 1. Symlink into ~/.gemini/config/plugins/agy-kit (pass --force to back up & replace an existing directory)
npm run install-plugin

# 2. Launch or restart Antigravity Desktop with --remote-debugging-port=0
npm run launch
```

### Uninstall

```bash
npm run uninstall-plugin
```

---

## Architecture

Agy Kit is structured into three clean layers:

1. **Sidecar & Analyzers** (`sidecars/kit/main.mjs`, backend `lib/*.mjs`) — Settings persistence, SQLite/JSONL analyzers (`speed-stats.mjs`, `usage-stats.mjs`), Skill Copilot predictor & Context Advisor (`predictor.mjs`, `context-advisor.mjs`), run history (`run-history.mjs`), auto-updater, hot-reload watcher, and auxiliary web UI (`web-ui.mjs`).
2. **CDP Host & Client Bridge** (`lib/cdp-host.mjs`, `lib/client-runtime.js`) — Strips ESM syntax from browser modules in `buildInjectedSource()`, injects them into local Antigravity `https:` loopback targets, and communicates over `Runtime.addBinding` (`__agyKitBridge`).
3. **Native UI Widgets** (`lib/ui-tokens.mjs`, `lib/native-*.mjs`) — Theme-adaptive DOM widgets implementing `dispose({ preserveHotState })` for clean hot-reload replacement.

---

## Local Data & Privacy

All state and analytics stay local on your machine (external requests occur only when you configure a direct API endpoint or check GitHub updates):

- Module toggles: `~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot & Context Advisor data: `~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
  - `guides.json` — curated Skill guide cards
  - `predictions.json` — per-conversation prediction cache
  - `context-advice.json` — per-conversation context evaluation cache
  - `run-history.json` — prediction, evaluation, handoff, and guide generation logs
  - `settings.json` — model channel & automation preferences
  - `usage-stats.json` — skill usage counters
- **Legacy migration**: Existing files under `~/.gemini/antigravity/plugin_data/agy-skill-guide/` are automatically copied on first use without modifying or deleting the source files.

---

## Development & Verification

```bash
# Syntax checks, injected bundle compilation check, and full node:test suite
npm run check && npm test

# Inspect or batch-generate Skill Copilot guide cards
npm run sync-guides -- status
```

- Set `AGY_KIT_HOT_RELOAD=0` to disable automatic frontend/backend hot-reload.

---

## License

[MIT](./LICENSE)
