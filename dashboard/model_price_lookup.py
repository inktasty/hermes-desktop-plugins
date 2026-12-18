"""Per-million-token rates for one provider/model, from Hermes's local models.dev cache.

Hermes' own usage estimator only prices providers in its bundled official-docs
table (plus OpenRouter). OpenCode Go is not in that table, so `session.usage`
reports no cost for it. The registry Hermes already caches locally does carry
the rates and release dates.

`released` is the matched registry entry's release_date, verbatim and
unformatted (None when the registry publishes none for it). `ok` is True as soon
as EITHER a cost card or a release date resolved. Never returns credentials.
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from pathlib import Path

LOG = logging.getLogger(__name__)

# Preference when the session's model is served by several catalog providers.
PROVIDER_PREFERENCE = ("opencode-go", "opencode-zen", "opencode", "openrouter", "deepseek", "nous")

# Hermes provider ids that are not models.dev catalog ids. A subscription route
# (e.g. ChatGPT/Codex OAuth) is priced at its vendor's own card, not at whichever
# reseller happens to rank first in PROVIDER_PREFERENCE. Hermes ships the
# authoritative table; this copy covers installs where it cannot be imported.
FALLBACK_PROVIDER_ALIASES = {
    "openai-api": "openai", "openai-codex": "openai", "opencode-zen": "opencode",
    "gemini": "google", "qwen-oauth": "alibaba", "minimax-oauth": "minimax",
    "kimi": "kimi-for-coding", "kimi-coding": "kimi-for-coding", "moonshot": "kimi-for-coding",
    "kimi-coding-cn": "kimi-for-coding", "ai-gateway": "vercel", "kilocode": "kilo",
    "fireworks": "fireworks-ai", "novita": "novita-ai",
}


# Model-family prefix -> maker, for installs where Hermes's own detector cannot be
# imported. Families, not routes: no provider, account or plan names belong here.
FALLBACK_VENDOR_PREFIXES = {
    "claude": "anthropic", "gpt": "openai", "o1": "openai", "o3": "openai", "o4": "openai",
    "gemini": "google", "gemma": "google", "deepseek": "deepseek", "glm": "zai",
    "kimi": "moonshotai", "minimax": "minimax", "grok": "xai", "qwen": "alibaba",
    "mistral": "mistral", "llama": "llama",
}


def catalog_provider(provider: str) -> str:
    """The models.dev catalog id for a Hermes provider id (identity when unmapped)."""
    try:
        from agent.models_dev import PROVIDER_TO_MODELS_DEV as table
    except Exception:  # noqa: BLE001 - outside the gateway, or Hermes moved it
        table = FALLBACK_PROVIDER_ALIASES
    return table.get(provider) or FALLBACK_PROVIDER_ALIASES.get(provider) or provider


def model_variants(model: str) -> list[str]:
    """The id without a bracketed variant tag (`name[1m]`), then also without a path prefix
    (`models/name`, `vendor/name`). The tagged id is never tried: catalogs carry no tags, and
    entry_for's snapshot matching would read `claude-opus-5-5[1m]` as `claude-opus-5`."""
    bare = re.sub(r"\[[^\]]*\]$", "", model).strip()
    out = [bare]
    if "/" in bare:
        out.append(bare.rsplit("/", 1)[1])
    return [m for i, m in enumerate(out) if m and m not in out[:i]]


def maker_catalogs(model: str) -> list[str]:
    """Catalog ids of the lab that MAKES this model, best guess first. A subscription or
    custom route carries no catalog of its own, so the maker's list price is the honest
    estimate; a reseller's card is only a last resort."""
    bare = model_variants(model)[-1]
    slugs: list[str] = []
    head = re.sub(r"\[[^\]]*\]$", "", model).split("/", 1)
    if len(head) == 2:
        slugs.append(head[0].lower())
    try:
        from hermes_cli.model_normalize import detect_vendor
        detected = detect_vendor(bare)
    except Exception:  # noqa: BLE001 - outside the gateway
        detected = None
    if detected:
        slugs.append(detected)
    lower = bare.lower()
    slugs.extend(v for k, v in FALLBACK_VENDOR_PREFIXES.items()
                 if lower.split("-")[0] == k or lower.startswith(k))
    out: list[str] = []
    for slug in slugs:
        for cand in (catalog_provider(slug), slug, slug.replace("-", ""), slug.removesuffix("ai")):
            if cand and cand not in out:
                out.append(cand)
    return out


def hermes_home() -> Path:
    """Resolve the active Hermes home (profile-aware inside the gateway)."""
    try:
        from hermes_constants import get_hermes_home
        return Path(get_hermes_home())
    except ImportError:
        pass
    override = os.environ.get("HERMES_HOME")
    if override:
        return Path(override)
    if sys.platform == "win32":
        local_appdata = os.environ.get("LOCALAPPDATA", "").strip()
        base = Path(local_appdata) if local_appdata else Path.home() / "AppData" / "Local"
        return base / "hermes"
    return Path.home() / ".hermes"


def cache_path() -> Path:
    return hermes_home() / "models_dev_cache.json"


def config_path() -> Path:
    return hermes_home() / "config.yaml"


def config_model_provider() -> tuple[str, str]:
    """Read `model.default` and `model.provider` from config.yaml."""
    model = provider = ""
    try:
        text = config_path().read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return model, provider
    match = re.search(r"(?m)^model:[ \t]*$", text)
    if not match:
        return model, provider
    for line in text[match.end():].splitlines():
        if line.strip() and not line.startswith((" ", "\t")):
            break
        stripped = line.strip()
        if stripped.startswith("default:") and not model:
            model = stripped.split(":", 1)[1].strip().strip("'\"")
        elif stripped.startswith("provider:") and not provider:
            provider = stripped.split(":", 1)[1].strip().strip("'\"")
    return model, provider


def entry_for(cache: dict, provider: str, model: str):
    """The registry ENTRY for this model under `provider`, or None."""
    section = cache.get(provider)
    models = section.get("models") if isinstance(section, dict) else None
    if not isinstance(models, dict):
        return None
    if model in models:
        hit = models[model]
    else:
        requested = model.lower()
        exact = sorted(k for k in models if k.lower() == requested)
        snapshots = [k for k in models if requested.startswith(k.lower())
                     and requested[len(k):len(k) + 1] in "-_.:@/"
                     and len(k) < len(requested)]
        reverse = [k for k in models if k.lower().startswith(requested)
                   and k[len(model):len(model) + 1] in "-_.:@/"
                   and len(model) < len(k)]
        candidates = (exact or sorted(snapshots, key=lambda k: (-len(k), k))
                      or sorted(reverse, key=lambda k: (len(k), k)))
        if not candidates:
            return None
        hit = models[candidates[0]]
    return hit if isinstance(hit, dict) else None


def rates_of(hit) -> dict[str, float]:
    """The cost keys of one registry entry, {} when it publishes none."""
    cost = hit.get("cost") if isinstance(hit, dict) else None
    if not isinstance(cost, dict):
        return {}
    out: dict[str, float] = {}
    for key, aliases in (
        ("input", ("input", "input_tokens", "prompt")),
        ("output", ("output", "output_tokens", "completion")),
        ("cache_read", ("cache_read", "cache_read_tokens", "input_cache_read")),
        ("cache_write", ("cache_write", "cache_write_tokens")),
    ):
        for alias in aliases:
            value = cost.get(alias)
            if isinstance(value, (int, float)):
                out[key] = float(value)
                break
    return out


def released_of(hit):
    """The entry's release_date verbatim as the registry publishes it, or None."""
    value = hit.get("release_date") if isinstance(hit, dict) else None
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value or None


def rates_for(cache: dict, provider: str, model: str) -> dict[str, float]:
    return rates_of(entry_for(cache, provider, model))


def resolve_lookup(cache: dict, provider: str, model: str) -> tuple[dict, str | None, str]:
    """(rates, released, provider_used) for one model."""
    variants = model_variants(model)

    def first_priced(catalogs):
        """First (catalog, entry) with a cost card, else the first entry at all."""
        found = [(c, e) for c in catalogs for v in variants
                 if (e := entry_for(cache, c, v)) is not None]
        return next((pair for pair in found if rates_of(pair[1])), found[0] if found else None)

    # 1. the route's own catalog (as given, then via Hermes's provider map),
    # 2. the model maker's catalog, 3. resellers in PROVIDER_PREFERENCE order.
    own = [provider, catalog_provider(provider)] if provider else []
    chosen = first_priced(dict.fromkeys(own))
    if chosen is None or not rates_of(chosen[1]):
        maker = first_priced([c for c in maker_catalogs(model) if c not in own])
        if maker and (chosen is None or rates_of(maker[1])):
            chosen = maker
    hit, used = (chosen[1], chosen[0]) if chosen else (None, provider)
    if hit is None or not rates_of(hit):
        ranked = sorted(
            (k for k in cache if isinstance(cache.get(k), dict)),
            key=lambda k: (PROVIDER_PREFERENCE.index(k) if k in PROVIDER_PREFERENCE else len(PROVIDER_PREFERENCE), k),
        )
        resold = first_priced([k for k in ranked if k not in own])
        if resold and (hit is None or rates_of(resold[1])):
            used, hit = resold
    if hit is None:
        return {}, None, provider
    return rates_of(hit), released_of(hit), used


def lookup_price(model: str = "", provider: str = "") -> dict:
    """Resolve pricing and release date for (model, provider) from the local registry cache."""
    model = str(model or "").strip().strip("'\"")
    provider = str(provider or "").strip().strip("'\"")
    if not (model and provider):
        cfg_model, cfg_provider = config_model_provider()
        model = model or cfg_model
        provider = provider or cfg_provider
    if not (model and provider):
        return {"ok": False, "error": "no model/provider given and none resolvable from config.yaml"}

    cache_file = cache_path()
    if not cache_file.exists():
        return {"ok": False, "error": "registry cache missing (models_dev_cache.json)"}
    try:
        cache = json.loads(cache_file.read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError) as exc:
        LOG.error("cannot read registry cache %s: %s", cache_file, exc)
        return {"ok": False, "error": "cannot read registry cache"}

    rates, released, used = resolve_lookup(cache, provider, model)
    if not rates and released is None:
        return {
            "ok": False,
            "error": f"no registry entry for {model} (tried provider {provider!r} and the rest of the registry)",
        }
    return {
        "ok": True,
        "provider": used,
        "requested_provider": provider,
        "model": model,
        "unit": "usd_per_million_tokens",
        "source": "models.dev registry cache",
        "released": released,
        **rates,
    }
