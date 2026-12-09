# Agy Kit

Zero-dependency Antigravity plugin (`node >= 22.0.0`, `node:*` built-ins only) unifying Agy Shell UI enhancements, Skill Copilot, and Runtime Speed Statistics under one sidecar, one CDP connection, and one control panel.

## Architecture (3-Layer Separation)

1. **Sidecar & Backend (`sidecars/kit/main.mjs`, `lib/*.mjs` except `native-*` / `ui-tokens`)**
   - Uses Node built-ins exclusively (`node:http`, `node:sqlite`, `node:fs`, `node:child_process`, `node:crypto`).
   - Owns persistent settings (`settings.json`), local SQLite/JSONL analyzers (`speed-stats.mjs`, `usage-stats.mjs`), Skill Copilot prediction/guides, auto-updater, hot-reload watcher, and the auxiliary Web UI (`lib/web-ui.mjs`).
2. **CDP Host & Client Runtime Bridge (`lib/cdp-host.mjs`, `lib/client-runtime.js`)**
   - `buildInjectedSource()` strips ESM `import`/`export` declarations from `lib/ui-tokens.mjs` and `lib/native-*.mjs` and wraps them with `lib/client-runtime.js` into a classic self-contained browser script.
   - Communicates with the sidecar exclusively through the `Runtime.addBinding` channel `__agyKitBridge` and `resolveBridge`.
3. **Native UI Widgets (`lib/ui-tokens.mjs`, `lib/native-*.mjs`)**
   - Pure browser DOM widgets mounted into Antigravity loopback `https:` hub pages (`127.0.0.1` / `localhost` / `[::1]`).
   - Each widget exposes `dispose({ preserveHotState })` so bundle hot-reload replaces UI cleanly without duplicating listeners or nodes.

## Native UI Injection & Styling Rules

- **Shared Tokens**: Generate theme CSS custom properties and scrollbars through `buildAgyThemeTokensCss()` and `buildAgyScrollbarCss()` in `lib/ui-tokens.mjs` so injected widgets adapt to host light/dark variables.
- **Stacking & Isolation**: Apply `isolation: isolate` on injected overlays/pages (such as `[data-agy-control-page="true"]`) and mark occlusion surfaces (`data-browser-occluder="true"`).
- **Sidebar Anchor Order**: Mount the Agy Kit navigation entry in `sidebar-navigation-items` right after the first available anchor in priority order: `a[href="/plugins"]` -> `a[href="/customizations"]` -> `a[href="/automations"]`.
- **Web UI Speed Card Classes**: Scope auxiliary Web UI speed-card selectors under `.sp-*` (`lib/web-ui.mjs`).

## macOS Process Detection & LaunchAgent Restart

- **Process Discovery**: In `scripts/launch-antigravity.sh` and `lib/debug-launcher.mjs`, detect Antigravity processes using `/bin/ps -axo pid=,args=` piped to `/usr/bin/awk` matching `$APP_PATH/Contents/` prefixes while excluding `$$`.
- **One-Shot Relaunch**: Relaunch Antigravity via a temporary LaunchAgent plist (`buildMacRelaunchPlist` + `launchctl bootstrap` with `AbandonProcessGroup` and self-bootout cleanup) outside Antigravity's launchd job.
- **Clean GUI Environment**: Always scrub sidecar/Node overrides (`ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `NODE_USE_ENV_PROXY`, `ANTIGRAVITY_LS_ADDRESS`, `ANTIGRAVITY_CSRF_TOKEN`, `ANTIGRAVITY_AGENTAPI_EXE`, `ANTIGRAVITY_SIDECAR_*`) via `buildCleanGuiEnv()` before spawning a fresh GUI instance.

## Verification Entrypoint

Run the single check and test gate before handoff:

```bash
npm run check && npm test
```

- `npm run check` (`scripts/check.mjs`) runs `node --check` across `sidecars/kit/*.mjs`, `scripts/*.mjs`, `lib/*.mjs`, `lib/*.js`, and `tests/*.mjs`, and verifies `buildInjectedSource()` compiles as a `vm.Script` with zero leftover `import`/`export` statements.
- `npm test` runs `node --test tests/*.test.mjs`.
