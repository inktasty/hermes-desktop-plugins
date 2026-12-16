"""Usage Kit FastAPI router mounted at /api/plugins/usage-kit/*.

Sibling helper modules live inside `dashboard/` and are loaded by file path
under the plugin's remount-tracked module prefix (`hermes_dashboard_plugin_<name>_*`)
so Hermes's automatic API remount reloads them cleanly on plugin update.

All routes are plain `def` functions so FastAPI runs blocking file/HTTP work on
its worker threadpool rather than blocking the gateway's asyncio event loop.
No API key or secret is ever included in any response.
"""

from __future__ import annotations

import importlib.util
import logging
import re
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Query

LOG = logging.getLogger(__name__)

_DASHBOARD_DIR = Path(__file__).resolve().parent
_PACKAGE_DIR = _DASHBOARD_DIR.parent
_MANIFEST_PATH = _PACKAGE_DIR / "plugin.yaml"

# Match Hermes's own remount prefix (`hermes_dashboard_plugin_<name>`) so
# `web_server_plugin_remount.api_module_names()` evicts every helper on update.
_MOD_PREFIX = (
    __name__
    if __name__.startswith("hermes_dashboard_plugin_")
    else "hermes_dashboard_plugin_usage-kit"
)


def _load_sibling(stem: str):
    mod_name = f"{_MOD_PREFIX}_{stem}"
    existing = sys.modules.get(mod_name)
    if existing is not None:
        return existing
    path = _DASHBOARD_DIR / f"{stem}.py"
    spec = importlib.util.spec_from_file_location(mod_name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load sibling module {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(mod_name, None)
        raise
    return module


opencode_go_usage = _load_sibling("opencode_go_usage")
opencode_go_models = _load_sibling("opencode_go_models")
model_price_lookup = _load_sibling("model_price_lookup")


def read_package_version() -> str:
    """Read the package version from `plugin.yaml`."""
    try:
        text = _MANIFEST_PATH.read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return "0.0.0"
    try:
        import yaml
        parsed = yaml.safe_load(text)
        if isinstance(parsed, dict) and parsed.get("version"):
            return str(parsed["version"]).strip()
    except Exception:
        pass
    match = re.search(r"(?m)^version:\s*['\"]?([^'\"\s#]+)['\"]?", text)
    return match.group(1).strip() if match else "0.0.0"


router = APIRouter()


@router.get("/meta")
def get_meta() -> dict[str, Any]:
    """Package version and feature availability (never exposes secrets)."""
    try:
        key_count = int(opencode_go_usage.usable_key_count())
    except Exception:
        key_count = 0
    return {
        "ok": True,
        "name": "usage-kit",
        "version": read_package_version(),
        "features": {
            "deepseek_rate": True,
            "opencode_usage": True,
            "opencode_go_key_present": key_count > 0,
            "opencode_go_key_count": key_count,
            "session_usage": True,
        },
    }


def _route_failure(route: str, exc: Exception) -> dict[str, Any]:
    """Log the detail server-side and return a plain, path-free error."""
    LOG.error("usage-kit %s failed: %s", route, exc)
    reason = "could not read local data" if isinstance(exc, OSError) else "unexpected server error"
    return {"ok": False, "error": reason}


@router.get("/opencode/usage")
def get_opencode_usage() -> dict[str, Any]:
    """Return the current OpenCode Go quota snapshot across all configured keys."""
    try:
        return opencode_go_usage.get_usage_snapshot()
    except Exception as exc:
        return _route_failure("opencode/usage", exc)


@router.get("/opencode/models")
def get_opencode_models() -> dict[str, Any]:
    """Return the merged OpenCode Go model list, pricing, caps, and privacy metadata."""
    try:
        return opencode_go_models.get_models_payload()
    except Exception as exc:
        return _route_failure("opencode/models", exc)


@router.get("/price")
def get_model_price(
    model: str = Query(default="", description="Model identifier"),
    provider: str = Query(default="", description="Provider identifier"),
) -> dict[str, Any]:
    """Look up per-million-token pricing and release date from the local models.dev cache."""
    try:
        return model_price_lookup.lookup_price(model=model, provider=provider)
    except Exception as exc:
        return _route_failure("price", exc)
