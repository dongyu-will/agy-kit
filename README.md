# Agy Kit

Zero-dependency Antigravity plugin unifying **Agy Shell** workspace UI enhancements and **Skill Copilot** composer assistant into a single sidecar, single CDP connection, and single control panel.

## Features

1. **48px Collapsed Sidebar Hover Rail** (`sidebarHoverRail`) — Keeps a 48px icon rail when collapsed and expands cleanly on hover.
2. **Keep Empty Workspaces** (`keepEmptyWorkspaces`) — Keeps workspaces visible in the sidebar even after all of their conversations are archived, with quick new-chat, pinning, and delete actions.
3. **Unified Top-Bar Tabs** (`topBarUnifiedTabs`) — Surfaces unified main-chat and side-panel tabs when the side panel is maximized.
4. **Built-In Browser Resolution Toolbar** (`browserToolbar`) — Adds mobile/tablet/desktop presets and orientation rotation in the browser URL bar.
5. **Skill Copilot Composer Popover** (`skillCopilot`) — Mounts a `Skill` button next to the composer model selector with workspace-scoped skills, Chinese guide cards (`skills/skill-guide/SKILL.md`), next-step AI predictions, and usage stats.
6. **Runtime Speed Statistics** (`speedStats`) — Zero-dependency local analyzer reading Antigravity's on-disk conversation SQLite databases and transcripts to show effective output throughput (`tok/s`), TTFT, step latency (median / P90), local tool execution time, hourly/daily trends, per-model comparisons, and API error/retry diagnostics across the composer quick-glance widget, control page, and sidecar web UI.

## Installation

```bash
npm run install-plugin
npm run launch
```

## Development & Verification

- `npm test`: run full `node --test tests/*.test.mjs` suite
- `npm run check`: syntax check sidecar and CLI entrypoints
- `npm run sync-guides -- status`: inspect or generate Skill Copilot Chinese guide cards
- Two-tier frontend/backend hot-reload is enabled by default (set `AGY_KIT_HOT_RELOAD=0` to disable).

## Data Storage & Legacy Migration

- Toggle settings: `~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot data (`guides.json`, `predictions.json`, `settings.json`, `usage-stats.json`): `~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
- Existing files under `~/.gemini/antigravity/plugin_data/agy-skill-guide/` are automatically copied on first use without deleting the source files.
