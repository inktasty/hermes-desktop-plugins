# Changelog

All notable changes to Usage Kit (`inktasty/hermes-desktop-plugins`) are documented in this file.

## [2.0.3] - 2026-12-18

### Fixed
- **Session cost on any route, not just mapped ones:** when the session's provider has no catalog of its own (subscription sign-ins, custom endpoints, proxies), the estimate now uses the model maker's list price (detected from the model family, e.g. `claude-*` -> Anthropic, `gpt-*` -> OpenAI, `gemini-*` -> Google) before any reseller. Resellers are only used when the maker's catalog has no price for that model.
- **Model ids with tags or prefixes:** `name[1m]`-style variant tags and `models/` or `vendor/` prefixes are stripped before matching. A tagged id could previously match an older model of the same family (`claude-opus-5-5[1m]` priced as `claude-opus-5`).

## [2.0.2] - 2026-12-18

### Fixed
- **Session cost on subscription routes:** a session served through a Hermes provider id that is not a models.dev catalog id (for example `openai-codex`, ChatGPT/Codex sign-in) is now priced at the vendor's own card (`openai`) using Hermes's provider map, instead of falling through to the first reseller in the preference list (`opencode`). The tooltip now names the right card.

## [2.0.1] - 2026-12-15

### Docs
- **Hermes Desktop v1.0.4 layout naming:** installation and update instructions now name **Hermes Market** (called **Capabilities** in the classic layout) -> **Plugins** -> **Install from Git** (the **+** button), and the in-app update banner points to the same path with **Advanced** -> **Force reinstall (replace if already installed)**.

## [2.0.0] - 2026-12-15

### Added
- **Unified native Hermes package (`usage-kit`):** ships `plugin.yaml`, `__init__.py`, `dashboard/manifest.json`, `dashboard/plugin_api.py`, and generated `desktop/plugin.js` so installation (`hermes plugins install inktasty/hermes-desktop-plugins --enable` or **Capabilities → Plugins → Install from Git**) and updates (`hermes plugins update` / `plugins.auto_apply`) work natively with no installer scripts.
- **In-process FastAPI dashboard backend (`dashboard/plugin_api.py`):** replaces all `shell.exec` subprocess calls, interpreter probing, and gzip/spool stdout transport with typed `ctx.rest` endpoints (`GET /meta`, `GET /opencode/usage`, `GET /opencode/models`, `GET /price`). Sibling modules load under Hermes's remount-tracked prefix so gateway updates reload them cleanly without a restart.
- **Unified Settings section on `/usage-kit`:** per-feature switches to enable or disable the DeepSeek chip, OpenCode Go chip and page, and Session cost chip, plus a DeepSeek-only visibility toggle (`Only show DeepSeek chip on DeepSeek models`, default off: the chip stays visible with a neutral badge outside DeepSeek sessions) and the other OpenCode Go display controls.
- **Auto-hide OpenCode Go chip when unconfigured:** hides the status-bar chip automatically when `/meta` reports no OpenCode Go API key on the gateway, with an explicit explanation on the Usage Kit page.
- **One-time v1 settings migration:** automatically imports legacy `opencode-usage` settings and cached model lists from `hermes.plugin.<old-id>.*` localStorage keys on first load.
- **Remote-app update nudge:** compares the desktop file's version against `/meta` and displays an unobtrusive update line on the page and in chip tooltips with **Open Plugins** and **Copy repo name** actions (or a gateway update hint if the gateway half is older).
- **Modular desktop source pipeline (`src/` + `tools/build-desktop.mjs`):** clean split into `shared.js`, `deepseek-rate.js`, `session-usage.js`, `opencode-usage.js`, and `index.js`, compiled into a single `desktop/plugin.js` with `--check` drift verification in CI.
- **Offline browser preview (`verify/preview.html`):** renders the real `desktop/plugin.js` in light and dark themes across normal, update-available, error, no-key, and session-popover states.
- **Deer mode**

### Changed
- **DeepSeek chip visibility:** the chip is visible by default with a neutral `muted` badge outside DeepSeek sessions; **Only show DeepSeek chip on DeepSeek models** (default off) restores hiding it outside DeepSeek sessions.
- **DeepSeek wording:** tooltips say **normal rate** and **2x rate** (previously half rate / Peak 2×), use `to` between clock hours, and the badge reads `Peak 2x`.
- **Quota percentages:** the big percentage and chip/tooltip figures round to whole numbers; small labels (`Quota left`, `Window time gone by`, the `% left` badge) keep one decimal.
- **No OpenCode Go key:** the OpenCode Go chip and usage windows stay hidden, but the public models and price table remains visible on the Usage Kit page.
- **Per-key failures:** each failed key shows a short plain reason (`API key rejected.`, `No Go subscription on this key.`, or `OpenCode did not answer.`) while the raw technical detail goes to `console.error`.
- **Plain error states:** screen errors are one plain sentence; HTTP codes, raw exception text, and cache paths are only logged to `console.error`.
- **Session cost chip:** unavailable cost shows `—`, estimates are prefixed `~`, the cost rows are labelled **Estimated cost** / **Billed cost**, and the chip drops `font-mono` and the hover title.
- **Hover-only details removed:** tier prices and warning badges that were only in hover tooltips now appear in visible rows and captions (the legend explains price dashes).
- **Settings labels:** the settings use the app's ToggleRow/ListRow components with labels **DeepSeek chip**, **OpenCode Go chip and page**, **Session cost chip**, **Chip shows**, **Show key number on the chip**, **Turn amber at**, **Show key names from Hermes**, and **Deer mode**; the page title is **Usage Kit**.
- **Models table:** headers are **Input**, **Output**, **Cache read**, **Monthly cap**, **Requests a month (est.)**, and **Data kept**; buttons are **OpenCode Go docs** and **OpenCode console**; data retention reads **None**, **30 days**, or **Kept**; sorting is **Sort by cost** / **Sort by release date** with a **Cost first** / **Release date first** swap control.
- **Session model polling:** the focused session's polled model (`session.stats` / `session.usage`) is authoritative and can lag a mid-session model switch by up to one poll interval (about 10 seconds).
- **Stale cached usage:** when OpenCode cannot be reached and the gateway serves its last good cached snapshot, the page shows that reading's real age, a warning dot, and **Showing the last good reading from `<time>`** instead of claiming it was updated just now.
- **Theme contrast:** plugin text uses `--ui-text-secondary` or stronger tokens, and the theme audit enforces a 3:1 floor plus required surfaces/chips and a minimum node count; theme tokens that remain below the bar are reported as theme-owned rather than overridden.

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
