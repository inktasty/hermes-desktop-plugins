# Usage Kit for Hermes Desktop (`usage-kit`)

One unified native Hermes plugin package (`plugin.yaml` + FastAPI dashboard API + single-file desktop plugin) for [Hermes Agent](https://hermes-agent.nousresearch.com/docs) v1.0.4+. Combines **DeepSeek Rate** (`deepseek-rate`), **OpenCode Go Usage** (`opencode-usage`), and **Session Usage** (`session-usage`) into one package.

No `install.sh`, no path tokens, no copying scripts into `$HERMES_HOME/scripts/`, and no custom updater. Everything installs and updates through Hermes's built-in plugin system.

## What it adds

| Feature | Surface | What it does |
| --- | --- | --- |
| **DeepSeek Rate** (`deepseek-rate`) | Status-bar chip | Shown whenever the chip is enabled; coloured while a DeepSeek model is active for the focused session and neutral otherwise (the **Only show DeepSeek chip on DeepSeek models** setting hides it outside DeepSeek sessions). Shows whether DeepSeek is billing **Peak 2x** (01:00–04:00 & 06:00–10:00 UTC Mon–Fri) or **Off-peak** in your local clock. |
| **OpenCode Go Usage** (`opencode-usage`) | Status-bar chip + full page (`/usage-kit`) + palette commands | Live 5-hour, weekly, and monthly quota windows with usage-vs-elapsed gauges, pace projections, reset countdowns, multi-key credential-pool support (benched keys fold into one expandable line), a sortable/filterable models table (prices, caps, promotions, ZDR footnotes, release dates), and a **Settings** panel. Automatically hides its chip (with an explanation on the page) when no OpenCode Go key exists on the gateway, while still showing the public models and price table. |
| **Session Usage** (`session-usage`) | Status-bar chip + hover popover | Shows the focused session's cost (exact billed spend when available, otherwise an incremental token estimate via the gateway's `models_dev_cache.json`, including DeepSeek 2× peak doubling), plus tokens, cache-hit rate, API calls, context fill, model release date, per-1M-token rates, and visible error reasons if polling fails. |
| **Deer mode** | Settings & command palette | Deer mode |

## Install

### Local gateway (Hermes Desktop and gateway on the same machine)

Paste this prompt into your Hermes agent:

```text
Install and enable the native Hermes plugin package inktasty/hermes-desktop-plugins (usage-kit) using `hermes plugins install inktasty/hermes-desktop-plugins --enable`, then tell me to turn on the Usage Kit desktop half in Hermes Market (Capabilities in the classic layout) -> Plugins.
```

Or run the CLI command directly:

```bash
hermes plugins install inktasty/hermes-desktop-plugins --enable
```

Then in Hermes Desktop: open **Hermes Market** (called **Capabilities** in the classic layout) → **Plugins**, click **Rescan** if needed, and turn on the **Usage Kit** desktop switch (desktop halves ship opt-in).

### Remote gateway (Hermes Desktop on one machine, gateway on another)

Paste this prompt into your Hermes agent:

```text
Guide me through installing inktasty/hermes-desktop-plugins (usage-kit) against my remote gateway via Hermes Desktop's Hermes Market (Capabilities in the classic layout) -> Plugins -> Install from Git (the + button) so the agent half installs on the gateway and the desktop half clones locally, keeping the Desktop UI target checked, then confirm the Usage Kit desktop switch is enabled.
```

Steps by hand:

1. In Hermes Desktop, open **Hermes Market** (called **Capabilities** in the classic layout) → **Plugins** → **Install from Git** (the **+** button in the redesigned header; a text button in the classic layout).
2. Enter `inktasty/hermes-desktop-plugins`, review the probe, keep the **Desktop UI** target checked (the dialog's note says it installs into this app's local desktop-plugins folder), and click **Install**.
   - Hermes installs the agent + dashboard API half on the remote gateway.
   - Electron clones the desktop half (`desktop/plugin.js`) locally onto the app machine.
3. Turn on both the gateway plugin (if not auto-enabled) and the **Usage Kit** desktop switch.

> To reinstall an existing copy from the same dialog, open **Advanced** and turn on **Force reinstall (replace if already installed)**.
>
> Do not install *only* via `hermes plugins install` on the remote gateway: native Desktop reconciles only local homes, so a remote-only install shows the desktop half as unavailable until installed via **Hermes Market** (or **Capabilities** in the classic layout) → **Plugins** → **Install from Git** (the **+** button) with **Desktop UI** checked.

## Moving from the old `install.sh` version

Paste this prompt into your Hermes agent:

```text
Remove the old v1 install.sh copies of deepseek-rate, opencode-usage, and session-usage (desktop-plugins/{deepseek-rate,opencode-usage,session-usage} on the app machine and $HERMES_HOME/scripts/{opencode_go_usage.py,opencode_go_models.py,model_price_lookup.py} on the gateway), then install the unified v2 usage-kit package from inktasty/hermes-desktop-plugins.
```

Delete these old v1 paths by hand before or after installing v2:

- **App machine (`desktop-plugins/` folder):**
  - Linux / macOS: `~/.hermes/desktop-plugins/deepseek-rate/`, `~/.hermes/desktop-plugins/opencode-usage/`, `~/.hermes/desktop-plugins/session-usage/`
  - Windows: `%LOCALAPPDATA%\hermes\desktop-plugins\deepseek-rate\`, `...\opencode-usage\`, `...\session-usage\`
- **Gateway machine (`$HERMES_HOME/scripts/`):**
  - `opencode_go_usage.py`
  - `opencode_go_models.py`
  - `model_price_lookup.py`

**Settings migration:** On first load, Usage Kit automatically copies your previous `opencode-usage` settings and cached model list from localStorage (`hermes.plugin.opencode-usage.*`) into its unified storage once, then marks migration complete.

## Updates

Paste this prompt into your Hermes agent:

```text
Check for Usage Kit plugin updates with `hermes plugins check-updates` and apply any available update with `hermes plugins update usage-kit`.
```

How updates flow:

- **Gateway half (`plugin_api.py` and backend logic):** updates natively through `hermes plugins check-updates`, `hermes plugins update usage-kit`, or Hermes's built-in `plugins.auto_apply`. Updated API routes remount automatically without restarting the gateway.
- **Local Desktop app:** reconciles the updated `desktop/plugin.js` from `~/.hermes/plugins/usage-kit/` on next root resolution, **Hermes Market** (or **Capabilities** in the classic layout) → **Plugins** → **Rescan**, or app restart.
- **Remote native Desktop app:** Electron cannot read the remote gateway's plugin directory, so the local `desktop/plugin.js` does not auto-follow gateway updates. Usage Kit checks `GET /api/plugins/usage-kit/meta` against its baked desktop version:
  - If the gateway half is **newer**, an unobtrusive **Update available** banner appears on the Usage Kit page (and in chip tooltips) with an **Open Plugins** button, a **Copy repo name** button, and the exact app wording (**In Hermes Market (Capabilities in the classic layout), open Plugins, reinstall `inktasty/hermes-desktop-plugins` with Install from Git (the + button), and turn on Force reinstall (replace if already installed) under Advanced.**).
  - If the gateway half is **older**, the page notes `hermes plugins update usage-kit`.
  - Nothing is ever triggered automatically.
- **Browser Webapp (served by the gateway):** automatically serves the gateway's reconciled desktop copy.

## Settings

Open the **Usage Kit** page from the sidebar (or Command Palette → `Usage Kit: Open usage and settings`). The **Settings** section stores every choice in `ctx.storage`:

- **DeepSeek chip** — show or hide the DeepSeek status-bar chip (default: on).
- **Only show DeepSeek chip on DeepSeek models** — when off (default), the chip stays visible and only turns coloured while a DeepSeek model is active, neutral otherwise; when on, it hides outside DeepSeek sessions.
- **OpenCode Go chip and page** — enable or disable the OpenCode Go chip and quota/models view (default: on; chip auto-hides if no Go key is configured on the gateway).
- **Session cost chip** — show or hide the session-cost chip and hover popover (default: on).
- **Chip shows** *(multi-key pools only)* — `Key in use`, `Combined` (pool mean), or a specific `Key N`.
- **Show key number on the chip** — toggles the `(2/2)` marker for multi-key pools.
- **Refresh every** — `30s`, `1m`, or `5m`.
- **Turn amber at** — `60%`, `75%`, or `85%` (red always starts at `85%`).
- **Show key names from Hermes** — optionally display raw credential labels/sources alongside `Key 1` / `Key 2`.
- **Deer mode** — renames subagents to deers throughout the English desktop UI and adds the deer chip glyph and palette entries (default: off).

## Requirements

- **Hermes Agent v1.0.4 or later** (`requires_hermes: ">=1.0.4"`).
- **For OpenCode Go quota tracking (optional):** an OpenCode Go API key on the gateway — either `OPENCODE_GO_API_KEY` (plus `_2`, `_3`, ... for extra keys) in `$HERMES_HOME/.env`, or entries under `credential_pool["opencode-go"]` in `$HERMES_HOME/auth.json`. If no key is present, the DeepSeek and Session Usage chips keep working, the OpenCode Go chip hides itself cleanly, and the public models/price table stays visible on the Usage Kit page.
- **For exact billed spend on Nous-routed sessions (optional):** set `HERMES_DEV_CREDITS=1` in the gateway `.env` and restart the gateway. Without it, Session Usage shows `Estimated cost` values and prefixes the chip estimate with `~`.

## Privacy

- API keys are read only inside the gateway process (`dashboard/opencode_go_usage.py` and `dashboard/opencode_go_models.py`) to call OpenCode's APIs; **no route ever returns a key, token, or secret**.
- Credential labels and source names (for example a pool entry's label, or `env:OPENCODE_GO_API_KEY`) are included in the authenticated `/api/plugins/usage-kit/opencode/usage` and `/opencode/models` responses so the optional **Show key names from Hermes** setting can display them. They are never key values; without that setting the page shows `Key 1`, `Key 2`, and so on.
- `GET /api/plugins/usage-kit/meta` returns only the package version and boolean/count feature availability.
- DeepSeek peak-rate detection is pure UTC clock math and makes zero outbound network calls.
- Session Usage price lookup reads only the gateway's local `models_dev_cache.json` file.
- Zero analytics or telemetry.

## FAQ & what it cannot do

### Frequently asked questions

- **Why is the OpenCode Go chip missing from my status bar?**
  Either **OpenCode Go chip and page** is switched off in Settings, or the gateway reported no `OPENCODE_GO_API_KEY` in `.env` or `auth.json`. Open the **Usage Kit** page to see the exact status.
- **Why does Session Usage show `—` for cost or release date?**
  Either no turns have run yet, the local `models_dev_cache.json` has no entry/cost card for that model, or polling failed (the popover displays the exact reason).
- **Why does a release date appear one day earlier west of UTC?**
  Registry dates (`YYYY-MM-DD`) are UTC calendar dates rendered at UTC midnight in your local timezone so they match when the release arrived on your clock.
- **Does Deer mode apply to non-English UI languages?**
  The Deer mode language overlay applies to English (`en`) only.

### What this plugin cannot do

- **Auto-update the desktop JS half on a remote native Desktop client.** Hermes v1.0.4 does not sync desktop halves from a remote gateway to native Electron; you must open **Hermes Market** (called **Capabilities** in the classic layout) → **Plugins**, click **Install from Git** (the **+** button), keep **Desktop UI** checked, and turn on **Force reinstall (replace if already installed)** under **Advanced** when the update banner notifies you of a newer desktop version.
- **Show OpenCode Go dollar spend or Zen balance.** OpenCode's API key usage endpoint returns percentage windows only; dollar spend and Zen balance require signing in to the OpenCode Console in a browser.
- **Guarantee exact billing on non-Nous providers.** Non-Nous session costs are estimates derived from cached `models.dev` rates (and DeepSeek's documented 2× UTC peak windows). If a provider changes pricing before the local cache refreshes, estimates can lag.
- **Override custom model pricing in the UI.** Rates come strictly from the gateway's `models_dev_cache.json`.

## Development

Edit the modular sources in `src/` and rebuild the single generated `desktop/plugin.js`:

```bash
node tools/build-desktop.mjs          # rebuild desktop/plugin.js from src/*.js
node tools/build-desktop.mjs --check  # fail if desktop/plugin.js is stale
node --check desktop/plugin.js        # syntax check
```

Run all offline verification checks:

```bash
# Python dashboard modules, FastAPI routes, and privacy checks
python3 -m unittest discover -s tests -v

# Privacy scanner (tracked files)
python3 verify/privacy.py

# Offline harness across multiple timezones
cd verify && TZ=UTC node harness.mjs
cd verify && TZ=America/Los_Angeles node harness.mjs
cd verify && TZ=Australia/Sydney node harness.mjs

# Tailwind class audit & Deer overlay key check against Hermes Desktop v1.0.4 sources
cd verify && DESKTOP_SRC=/path/to/hermes-agent/apps/desktop/src node class-audit.mjs --strict
cd verify && DESKTOP_SRC=/path/to/hermes-agent/apps/desktop/src node deer-overlay-check.mjs

# Real React 19 lifecycle tier (zero warnings gate) + mutation proof
cd verify/react-tier && npm ci && TZ=UTC node run.mjs && TZ=UTC node mutation-proof.mjs

# Tear property-based tests against src/
cd tests/tear && npm ci && TZ=UTC npm run test:tear

# Hermes native package validation
hermes plugins validate .
hermes plugins doctor . --ci
```

### Theme contrast audit (every installed theme)

Prerequisite: headless Chromium or Google Chrome (set `CHROMIUM_PATH` if it is not on a common path) and the React preview runtime (`cd verify/react-tier && npm ci`). The audit renders the real `desktop/plugin.js` page, update banner, error state and chips in all 15 light/dark theme variants and measures every text node's computed contrast. It fails on any plugin-chosen text fainter than the theme's own `--ui-text-tertiary`, on any plugin text under the 3:1 hard floor that is fainter than the required baseline (tertiary normally, secondary when the theme's own tertiary is under 3:1), and on missing surfaces/chips or too few rendered nodes. Failing nodes that use the required baseline when the theme's own token is under the bar are reported as theme-owned rather than overridden.

```bash
cd verify && npm run test:contrast
# Optional re-extract from a Hermes Desktop v1.0.4 checkout:
HERMES_AGENT_DIR=/path/to/hermes-agent npm run test:themes
```

Screenshots and `audit.json` are written to `verify/out/` by default (set `CONTRAST_OUT_DIR=/path` to choose another directory); the audit never reads a secrets file and only takes the browser path from `CHROMIUM_PATH` or common system paths.

### Local browser preview

Serve the repo root and open `verify/preview.html` (requires `verify/react-tier/node_modules` from `npm ci` above):

```bash
python3 -m http.server 8765
# Open http://127.0.0.1:8765/verify/preview.html?theme=dark&mode=normal
# Modes: normal | update | error | session | nokey | deer | stale | deepseek-off | deepseek-on
# Themes: dark | light
```

## License

MIT.
