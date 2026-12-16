# Changelog

All notable changes to Usage Kit (`inktasty/hermes-desktop-plugins`) are documented in this file.

## [2.0.0] - 2026-12-15

### Added
- **Unified native Hermes package (`usage-kit`):** ships `plugin.yaml`, `__init__.py`, `dashboard/manifest.json`, `dashboard/plugin_api.py`, and generated `desktop/plugin.js` so installation (`hermes plugins install inktasty/hermes-desktop-plugins --enable` or **Capabilities → Plugins → Install from Git**) and updates (`hermes plugins update` / `plugins.auto_apply`) work natively with no installer scripts.
- **In-process FastAPI dashboard backend (`dashboard/plugin_api.py`):** replaces all `shell.exec` subprocess calls, interpreter probing, and gzip/spool stdout transport with typed `ctx.rest` endpoints (`GET /meta`, `GET /opencode/usage`, `GET /opencode/models`, `GET /price`). Sibling modules load under Hermes's remount-tracked prefix so gateway updates reload them cleanly without a restart.
- **Unified Settings section on `/usage-kit`:** per-feature switches to enable or disable the DeepSeek chip, OpenCode Go chip and page, and Session cost chip, plus a DeepSeek-only visibility toggle (`Only show DeepSeek chip on DeepSeek models`, default off: the chip stays visible with a neutral badge outside DeepSeek sessions) and the other OpenCode Go display controls.
- **Auto-hide OpenCode Go chip when unconfigured:** hides the status-bar chip automatically when `/meta` reports no OpenCode Go API key on the gateway, with an explicit explanation on the Usage Kit page.
- **One-time v1 settings migration:** automatically imports legacy `opencode-usage` settings and cached model lists from `hermes.plugin.<old-id>.*` localStorage keys on first load.
- **Remote-app update nudge:** compares the desktop file's version against `/meta` and displays an unobtrusive update line on the page and in chip tooltips with **Open Plugins** and **Copy repo** actions (or a gateway update hint if the gateway half is older).
- **Modular desktop source pipeline (`src/` + `tools/build-desktop.mjs`):** clean split into `shared.js`, `deepseek-rate.js`, `session-usage.js`, `opencode-usage.js`, and `index.js`, compiled into a single `desktop/plugin.js` with `--check` drift verification in CI.
- **Offline browser preview (`verify/preview.html`):** renders the real `desktop/plugin.js` in light and dark themes across normal, update-available, error, no-key, and session-popover states.
- **Deer mode**

### Fixed
- **All-benched credential pool fallback:** when every OpenCode Go key in the pool is benched, key `0` (highest priority) is now selected as the active fallback instead of the last key.
- **Visible Session Usage poll errors:** failed `session.stats` / `session.usage` polls now surface a visible reason line inside the popover while keeping the status-bar chip mounted.
- **Zero React 19 key warnings:** passed `key` as the third argument to `jsx()`/`jsxs()` across all list elements, enforced by a zero-warning gate in `verify/react-tier`.
- **Dead Tailwind responsive classes removed:** replaced uncompiled `sm:border-s` / `sm:border-(--ui-stroke-tertiary)` / `sm:ps-6` classes on quota columns with an inline hairline border, emptying `verify/class-audit-allow.txt`.
- **Explicit `ctx.storage.get` fallbacks:** every storage read now passes an explicit fallback value matching the v1.0.4 SDK contract.
- **Authoritative session model polling:** `session.stats` / `session.usage` polling takes precedence over the untyped `focusedUsage.model` field.
- **Updated import scanner:** ported v1.0.4 `runtime-loader.ts` `codeRanges` / `rewriteSpecifiers` / `unsupportedImports` logic into `verify/harness.mjs`.

### Removed
- Removed `install.sh`, `uninstall.sh`, `deploy-windows.ps1`, `gateway-scripts/`, `desktop-plugins/`, shell quoting/interpreter probing, gzip/base64/spool transport, and unreferenced scratch scripts under `verify/`.
