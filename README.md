# Agy Kit

Zero-dependency Antigravity plugin unifying **Agy Shell** workspace UI enhancements and **Skill Copilot** composer assistant into a single sidecar, single CDP connection, and single control panel.

## Features

1. **48px Collapsed Sidebar Hover Rail** (`sidebarHoverRail`) — Keeps a 48px icon rail when collapsed and expands cleanly on hover.
2. **Unified Top-Bar Tabs** (`topBarUnifiedTabs`) — Surfaces unified main-chat and side-panel tabs when the side panel is maximized.
3. **Built-In Browser Resolution Toolbar** (`browserToolbar`) — Adds mobile/tablet/desktop presets and orientation rotation in the browser URL bar.
4. **Skill Copilot Composer Popover** (`skillCopilot`) — Mounts a `Skill` button next to the composer model selector with workspace-scoped skills, Chinese guide cards (`skills/skill-guide/SKILL.md`), next-step AI predictions, and usage stats.
5. **Conversation Context Meter** (`contextMeter`) — Displays live remaining context capacity next to the composer model selector, with bar/10×10 grid breakdown, prompt cache hit rates, compaction savings, and one-click `/compact` insertion.

## Installation

```bash
npm run install-plugin
npm run launch
```

## Development & Verification

- `npm test`: run full `node --test tests/*.test.mjs` suite
- `npm run check`: syntax check sidecar and CLI entrypoints
- `npm run sync-guides -- status`: inspect or generate Skill Copilot Chinese guide cards
- Set `AGY_KIT_HOT_RELOAD=1` to enable two-tier frontend/backend hot-reload.

## Data Storage & Legacy Migration

- Toggle settings: `~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot data (`guides.json`, `predictions.json`, `settings.json`, `usage-stats.json`): `~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
- Existing files under `~/.gemini/antigravity/plugin_data/agy-skill-guide/` are automatically copied on first use without deleting the source files.
