"""OpenCode Go model list, prices, and monthly caps for the Usage Kit dashboard API.

Four sources, merged into one JSON-serializable dict:

  1. GET {GO_BASE}/models          -- the documented model list API
     (https://opencode.ai/inference/go/v1/models): every Go model with its prices,
     long-context and peak-hour pricing, monthly usage limit per plan, and training/ZDR
     flags. With a key it lists the models that key's workspace can use; without one,
     every public Go model.
  2. https://opencode.ai/v2/docs/console/go -- the data-retention table and its per-model
     notes, the window share rules, and any per-model tables the page still carries.
  3. https://models.opencode.ai/api.json -- the live catalog, used to cross-check the
     prices and to price models when (1) is unreachable. Cached on disk with a 12h TTL and
     ETag revalidation; falls back to the stale cache, then to the models.dev registry cache.
  4. the local models.dev registry cache (HERMES_HOME/models_dev_cache.json), which
     supplies each model's release_date for the table's Released column.

Never returns credentials. Always returns a structured dict, even on partial failure.
"""

from __future__ import annotations

import datetime as dt
import importlib.util
import json
import logging
import os
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait as futures_wait
from pathlib import Path

LOG = logging.getLogger(__name__)

DEFAULT_GO_BASE = "https://opencode.ai/inference/go/v1"
BASE_ENV = "OPENCODE_GO_MODELS_BASE_URL"
DOCS_URL = "https://opencode.ai/v2/docs/console/go"
DOCS_ACCEPT = "text/markdown, text/plain;q=0.9, */*;q=0.8"
CATALOG_URL = "https://models.opencode.ai/api.json"
CATALOG_TTL_S = 12 * 3600
HTTP_TIMEOUT = 8
CATALOG_TIMEOUT = 12
MODELS_BUDGET_S = 20.0
USER_AGENT = "hermes-desktop-plugin/2.0 (+https://hermes-agent.nousresearch.com)"


def _shared_bench():
    """Load the shared bench-rule helper under the same remount prefix."""
    stem = "_opencode_go_models"
    prefix = __name__[:-len(stem)] if __name__.endswith(stem) else __name__
    mod_name = prefix + "_credential_bench"
    existing = sys.modules.get(mod_name)
    if existing is not None:
        return existing
    path = Path(__file__).resolve().with_name("credential_bench.py")
    spec = importlib.util.spec_from_file_location(mod_name, path)
    if spec is None or spec.loader is None:
        raise ImportError("cannot load credential_bench helper")
    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(mod_name, None)
        raise
    return module


_bench = _shared_bench()
bench_info = _bench.bench_info

# Caps and offers OpenCode announces on X before putting them in docs.
ANNOUNCEMENTS = [
    {
        "match": "omen-alpha",
        "cap_usd": 100.0,
        "note": "Go-only stealth model: $100 of usage on the $10 plan",
        "source": "https://x.com/opencode/status/2095746098522452093",
        "date": "2026-09-04",
    },
    {
        "match": "mimo-v2.6-flash",
        "cap_usd": None,
        "note": "Free for one week",
        "source": "https://x.com/opencode/status/2102145730999730611",
        "date": "2026-09-21",
        "ends": "2026-09-28",
    },
]

TAG_RE = re.compile(r"<[^>]+>")
SMALL_RE = re.compile(r"<small>(.*?)</small>", re.S)
LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]*\)")
GO_SECTION = "opencode-go"
PRICE_FIELDS = ("input", "output", "cache_read", "cache_write")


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


def env_file() -> Path:
    return hermes_home() / ".env"


def catalog_cache_path() -> Path:
    return hermes_home() / "cache" / "opencode_go_catalog.json"


def registry_cache_path() -> Path:
    return hermes_home() / "models_dev_cache.json"


def payload_cache_path() -> Path:
    return hermes_home() / "cache" / "opencode_go_models_payload.json"


# ---------------------------------------------------------------- plumbing ---

def env_value(name: str) -> str:
    """Read one key out of the process env or gateway .env."""
    value = os.environ.get(name)
    if value:
        return value.strip()
    try:
        for line in env_file().read_text(encoding="utf-8-sig", errors="replace").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, raw = line.split("=", 1)
            key = key.strip()
            if key.startswith("export "):
                key = key[7:].strip()
            if key == name:
                value = raw.strip().strip("'\"")
                if not raw.strip().startswith(("'", '"')):
                    value = value.split(" #", 1)[0].strip()
                return value
    except OSError:
        return ""
    return ""


def gateway_key() -> str:
    """The Go key to authenticate with: the highest-priority credential-pool row
    the gateway has not benched, else the plain .env variable."""
    try:
        data = json.loads((hermes_home() / "auth.json").read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        data = {}
    pools = (data or {}).get("credential_pool") or {}
    rows = []
    if isinstance(pools, dict):
        candidate = pools.get("opencode-go")
        if not isinstance(candidate, list):
            for name, value in pools.items():
                if isinstance(value, list) and str(name).lower().replace("-", "").replace("_", "") == "opencodego":
                    candidate = value
                    break
        if isinstance(candidate, list):
            rows = [row for row in candidate if isinstance(row, dict)]

    now = dt.datetime.now(dt.timezone.utc)
    ranked = []
    for index, row in enumerate(rows):
        token = ""
        for field in ("access_token", "secret"):
            candidate = row.get(field)
            if isinstance(candidate, str) and candidate.strip():
                token = candidate.strip()
                break
        if not token:
            source = str(row.get("source") or "")
            if source.startswith("env:"):
                token = env_value(source[4:])
        if not token:
            continue
        view = {
            "pool_status": row.get("last_status"),
            "failure_reason": row.get("failure_reason"),
            "last_error_reset_at": row.get("last_error_reset_at"),
        }
        benched_now, _until = bench_info(view, now)
        rank = 1 if benched_now else 0
        priority = row.get("priority")
        ranked.append((rank, priority if isinstance(priority, (int, float)) else index, index, token))
    ranked.sort()
    return ranked[0][3] if ranked else env_value("OPENCODE_GO_API_KEY")


def http_get(url: str, headers=None, timeout=HTTP_TIMEOUT):
    merged = {"User-Agent": USER_AGENT, "Accept": "application/json, text/markdown;q=0.9, */*;q=0.8"}
    merged.update(headers or {})
    request = urllib.request.Request(url, headers=merged)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read(), response.headers.get("ETag")


def text_of(response: bytes) -> str:
    return response.decode("utf-8", errors="replace")


def strip_tags(value) -> str:
    plain = TAG_RE.sub(" ", value or "")
    plain = LINK_RE.sub(r"\1", plain)
    return re.sub(r"\s+", " ", plain).strip()


def norm(name) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(name or "").lower()).strip("-")


def norm_id(value) -> str:
    return re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def registry_index() -> dict:
    """{normalized id: [(provider, id, release_date), ...]} from the registry cache."""
    try:
        cache = json.loads(registry_cache_path().read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        return {}
    if not isinstance(cache, dict):
        return {}
    index: dict = {}
    for provider, section in cache.items():
        models = (section or {}).get("models") if isinstance(section, dict) else None
        if not isinstance(models, dict):
            continue
        for model_id, spec in models.items():
            date = (spec or {}).get("release_date") if isinstance(spec, dict) else None
            if not isinstance(date, str) or not date.strip():
                continue
            key = norm_id(model_id)
            if not key:
                continue
            index.setdefault(key, []).append((provider, model_id, date.strip()))
    return index


def release_for(model_id: str, index: dict):
    candidates = index.get(norm_id(model_id)) or []
    if not candidates:
        return None
    ranked = sorted(candidates, key=lambda c: (
        0 if c[0] == GO_SECTION else 1,
        0 if c[1] == model_id else 1,
        c[2],
    ))
    return ranked[0][2]


def as_float(raw):
    try:
        return float(str(raw).replace(",", "").replace("$", "").strip())
    except (TypeError, ValueError):
        return None


def as_int(raw):
    try:
        return int(str(raw).replace(",", "").replace("$", "").strip())
    except (TypeError, ValueError):
        return None


def cell_value(raw):
    if not raw:
        return None
    bold = re.search(r"\*\*\s*\$?([\d.,]+)\s*\*\*", raw)
    if bold:
        return as_float(bold.group(1))
    plain = re.search(r"\$([\d.,]+)", raw)
    if plain:
        return as_float(plain.group(1))
    return as_float(strip_tags(raw))


def struck_value(raw):
    match = re.search(r"~~\s*\$?([\d.,]+)\s*~~", raw)
    return as_float(match.group(1)) if match else None


def promo_label(raw):
    match = SMALL_RE.search(raw or "")
    return strip_tags(match.group(1)) if match else None


# ------------------------------------------------------------- API + catalog ---

def api_models():
    """{id: endpoint_entry} from the Go model list API, plus base URL, error, authed."""
    base = (env_value(BASE_ENV) or DEFAULT_GO_BASE).rstrip("/")
    key = gateway_key()
    error = None
    attempts = ([{"Authorization": "Bearer " + key}] if key else []) + [{}]
    for headers in attempts:
        try:
            raw, _ = http_get(base + "/models", headers)
            payload = json.loads(text_of(raw))
        except (urllib.error.URLError, OSError, ValueError) as exc:
            error = "model list request failed: " + str(exc)
            continue
        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list):
            error = "model list response had no data array"
            continue
        entries = {
            str(item["id"]): endpoint_entry(item)
            for item in data
            if isinstance(item, dict) and item.get("id")
        }
        if not entries:
            error = "model list was empty"
            continue
        return dict(sorted(entries.items())), base, error, bool(headers)
    return None, base, error, False


def _cache_price(cache, field: str):
    value = (cache or {}).get(field)
    if isinstance(value, dict):
        value = next(iter(value.values()), None)
    return as_float(value) if value is not None else None


def describe_when(when) -> str:
    when = when if isinstance(when, dict) else {}
    context = (when.get("context") or {}).get("gt") if isinstance(when.get("context"), dict) else None
    if isinstance(context, (int, float)):
        return "> %gK tokens" % (context / 1000) if context >= 1000 else "> %g tokens" % context
    date = when.get("date") if isinstance(when.get("date"), dict) else None
    if date and date.get("gte"):
        return "from " + str(date["gte"])
    if "utc_days" in when or "utc_hours" in when or "any" in when:
        return "peak hours"
    return "conditional"


def _scaled(prices: dict, factor: float) -> dict:
    return {field: (prices[field] * factor if prices.get(field) is not None else None) for field in PRICE_FIELDS}


def _scheduled_start(when):
    if isinstance(when, dict) and set(when) == {"date"} and isinstance(when["date"], dict):
        start = str(when["date"].get("gte") or "")[:10]
        return start or None
    return None


def endpoint_entry(item: dict, today=None) -> dict:
    cost = item.get("cost") if isinstance(item.get("cost"), dict) else {}
    text = cost.get("text") if isinstance(cost.get("text"), dict) else {}
    inp = text.get("input") if isinstance(text.get("input"), dict) else {}
    out = text.get("output") if isinstance(text.get("output"), dict) else {}
    base = {
        "input": as_float(inp.get("price")) if inp.get("price") is not None else None,
        "output": as_float(out.get("price")) if out.get("price") is not None else None,
        "cache_read": _cache_price(inp.get("cache"), "read"),
        "cache_write": _cache_price(inp.get("cache"), "write"),
    }

    tiers = []
    out_overrides = [o for o in (out.get("overrides") or []) if isinstance(o, dict)]
    for index, override in enumerate(o for o in (inp.get("overrides") or []) if isinstance(o, dict)):
        paired = out_overrides[index] if index < len(out_overrides) else {}
        tiers.append({
            "label": describe_when(override.get("when")),
            "input": as_float(override.get("price")) if override.get("price") is not None else None,
            "output": as_float(paired.get("price")) if paired.get("price") is not None else None,
            "cache_read": _cache_price(override.get("cache"), "read"),
            "cache_write": _cache_price(override.get("cache"), "write"),
        })
    today_str = (today or dt.datetime.now(dt.timezone.utc).date()).isoformat()
    multipliers = [m for m in (cost.get("multipliers") or []) if isinstance(m, dict) and as_float(m.get("factor"))]
    upcoming = []
    for multiplier in multipliers:
        start = _scheduled_start(multiplier.get("when"))
        if start and start <= today_str:
            factor = as_float(multiplier["factor"])
            base = _scaled(base, factor)
            tiers = [dict(tier, **_scaled(tier, factor)) for tier in tiers]
        else:
            upcoming.append(multiplier)
    for multiplier in upcoming:
        factor = as_float(multiplier["factor"])
        tiers.append(dict({"label": "%s (%gx)" % (describe_when(multiplier.get("when")), factor)}, **_scaled(base, factor)))

    go = item.get("go") if isinstance(item.get("go"), dict) else {}
    usage = go.get("monthly_usage")
    monthly = None
    if isinstance(usage, dict):
        monthly = {plan: as_float(value) for plan, value in usage.items() if as_float(value) is not None} or None
    limit = item.get("limit") if isinstance(item.get("limit"), dict) else {}
    release = item.get("release_date")
    return dict(base, **{
        "name": item.get("name") or item.get("id"),
        "context": limit.get("context"),
        "released": release.strip() if isinstance(release, str) and release.strip() else None,
        "monthly_usage": monthly,
        "zdr": go.get("zdr") if isinstance(go.get("zdr"), bool) else None,
        "training": go.get("training") if isinstance(go.get("training"), bool) else None,
        "tiers": tiers,
    })


def fetch_catalog(timeout=CATALOG_TIMEOUT):
    """{model_id: {input, output, cache_read, cache_write, context, name}} + age + error."""
    cache_path = catalog_cache_path()
    cached = None
    try:
        cached = json.loads(cache_path.read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        cached = None
    age = None
    if isinstance(cached, dict) and isinstance(cached.get("models"), dict):
        try:
            age = time.time() - float(cached.get("fetched_at", 0) or 0)
        except (TypeError, ValueError):
            age = None

    if isinstance(cached, dict) and age is not None and age < CATALOG_TTL_S:
        return cached["models"], age, None

    headers = {"Accept": "application/json"}
    etag = cached.get("etag") if isinstance(cached, dict) else None
    if etag:
        headers["If-None-Match"] = etag
    try:
        raw, new_etag = http_get(CATALOG_URL, headers, timeout=timeout)
        full = json.loads(text_of(raw))
        entry = full.get("opencode-go") if isinstance(full, dict) else None
        models = (entry or {}).get("models")
        if not isinstance(models, dict) or not models:
            raise ValueError("catalog has no opencode-go section")
        slim = {}
        for model_id, spec in models.items():
            cost = (spec or {}).get("cost") or {}
            slim[model_id] = {
                "name": (spec or {}).get("name") or model_id,
                "input": as_float(cost.get("input")),
                "output": as_float(cost.get("output")),
                "cache_read": as_float(cost.get("cache_read")),
                "cache_write": as_float(cost.get("cache_write")),
                "context": ((spec or {}).get("limit") or {}).get("context"),
            }
        try:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(json.dumps({
                "fetched_at": time.time(), "etag": new_etag, "models": slim,
            }), encoding="utf-8")
        except OSError:
            pass
        return slim, 0.0, None
    except urllib.error.HTTPError as exc:
        if exc.code == 304 and isinstance(cached, dict) and isinstance(cached.get("models"), dict):
            cached["fetched_at"] = time.time()
            try:
                cache_path.parent.mkdir(parents=True, exist_ok=True)
                cache_path.write_text(json.dumps(cached), encoding="utf-8")
            except OSError:
                pass
            return cached["models"], 0.0, None
        reason = "catalog request failed: HTTP " + str(exc.code)
    except (urllib.error.URLError, OSError, ValueError) as exc:
        reason = "catalog request failed: " + str(exc)

    if isinstance(cached, dict) and isinstance(cached.get("models"), dict):
        return cached["models"], age, reason
    return registry_fallback(), None, reason


def registry_fallback() -> dict:
    try:
        cache = json.loads(registry_cache_path().read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        return {}
    models = ((cache.get("opencode-go") or {}).get("models")) or {}
    slim = {}
    for model_id, spec in models.items():
        cost = (spec or {}).get("cost") or {}
        slim[model_id] = {
            "name": (spec or {}).get("name") or model_id,
            "input": as_float(cost.get("input")),
            "output": as_float(cost.get("output")),
            "cache_read": as_float(cost.get("cache_read")),
            "cache_write": as_float(cost.get("cache_write")),
            "context": ((spec or {}).get("limit") or {}).get("context"),
        }
    return slim


# ---------------------------------------------------------------- docs page ---

def fetch_docs() -> str:
    raw, _ = http_get(DOCS_URL, {"Accept": DOCS_ACCEPT})
    return text_of(raw)


def table_blocks(markdown: str) -> list:
    blocks, current = [], []
    for line in markdown.splitlines():
        stripped = line.strip()
        if stripped.startswith("|"):
            cells = [cell.strip() for cell in stripped.strip("|").split("|")]
            if cells and all(cell and set(cell) <= set("-: ") for cell in cells):
                continue
            current.append(cells)
        elif current:
            blocks.append(current)
            current = []
    if current:
        blocks.append(current)
    return blocks


def split_variant(name: str):
    match = re.match(r"^(.*?)\s*\((.*)\)\s*$", name)
    if not match:
        return name, None
    return match.group(1).strip(), match.group(2).strip()


def parse_docs(markdown: str) -> dict:
    docs: dict = {}
    for block in table_blocks(markdown):
        header = " ".join(block[0]).lower()
        if "cached read" in header and "input" in header:
            kind = "price"
        elif "requests per 5 hour" in header:
            kind = "requests"
        else:
            continue
        for cells in block[1:]:
            if len(cells) < 3:
                continue
            raw_name = cells[0]
            label = promo_label(raw_name)
            name, variant = split_variant(strip_tags(SMALL_RE.sub(" ", raw_name)))
            key = norm(name)
            if not key:
                continue
            entry = docs.setdefault(key, {"name": name, "tiers": [], "promo": None})
            if label and not entry.get("promo"):
                entry["promo"] = label
            if kind == "price" and len(cells) >= 6:
                entry["tiers"].append({
                    "variant": variant,
                    "input": cell_value(cells[1]),
                    "output": cell_value(cells[2]),
                    "cache_read": cell_value(cells[3]),
                    "cache_write": cell_value(cells[4]),
                })
                if "monthly_usd" not in entry:
                    entry["monthly_usd"] = cell_value(cells[5])
                    entry["monthly_before_usd"] = struck_value(cells[5])
                    limit_label = promo_label(cells[5])
                    if limit_label and not entry.get("promo"):
                        entry["promo"] = limit_label
            elif kind == "requests" and len(cells) >= 4:
                entry["req_5h"] = cell_value(cells[1])
                entry["req_week"] = cell_value(cells[2])
                entry["req_month"] = cell_value(cells[3])
    return docs


def default_tier(entry: dict) -> dict:
    tiers = entry.get("tiers") or []
    for tier in tiers:
        if tier.get("variant") and "off-peak" in tier["variant"].lower():
            return tier
    return tiers[0] if tiers else {}


def alternate_tiers(entry: dict) -> list:
    base = default_tier(entry)
    return [tier for tier in (entry.get("tiers") or []) if tier is not base and tier.get("variant")]


_PROMO_END_RE = re.compile(
    r"\b(?:ends?|through|until|expires?)\s+"
    r"([A-Za-z]{3,})\.?\s+(\d{1,2})(?:\s*,?\s*(\d{4}))?",
    re.IGNORECASE,
)
_MONTHS = {
    m: i + 1
    for i, m in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    )
}


def promo_end_date(label, today=None):
    match = _PROMO_END_RE.search(str(label or ""))
    if not match:
        return None
    month = _MONTHS.get(match.group(1)[:3].lower())
    if not month:
        return None
    day = int(match.group(2))
    if not (1 <= day <= 31):
        return None
    today = today or dt.date.today()
    if match.group(3):
        try:
            return dt.date(int(match.group(3)), month, day)
        except ValueError:
            return None
    cands = []
    for year in range(today.year - 1, today.year + 5):
        try:
            cands.append(dt.date(year, month, day))
        except ValueError:
            pass
    return min(cands, key=lambda d: abs((d - today).days)) if cands else None


def _live_promo(label, today=None):
    if not label:
        return None
    today = today or dt.date.today()
    end = promo_end_date(label, today)
    if end is not None and end < today:
        return None
    return label


def docs_promos(docs: dict, served_keys=None, today=None) -> list:
    today = today or dt.date.today()
    served = set(served_keys) if served_keys is not None else None
    promos = []
    for key, entry in docs.items():
        label = _live_promo(entry.get("promo"), today)
        if not label:
            continue
        end = promo_end_date(label, today)
        if served is not None and norm(key) not in served:
            continue
        promos.append({
            "model_key": key,
            "name": entry.get("name") or key,
            "label": label,
            "monthly_usd": entry.get("monthly_usd"),
            "monthly_before_usd": entry.get("monthly_before_usd"),
            "ends": end.isoformat() if end is not None else None,
        })
    return promos


def share(match):
    value = as_float(match.group(1)) if match else None
    return (value / 100) if value is not None else None


def plan_info(markdown: str) -> dict:
    text = re.sub(r"\s+", " ", TAG_RE.sub(" ", LINK_RE.sub(r"\1", markdown)))
    price = re.search(r"\*\*\$(\d+(?:\.\d+)?)/month", text) or re.search(r"\$(\d+(?:\.\d+)?)\s*(?:/|per\s+)month", text)
    intro = re.search(r"\$(\d+(?:\.\d+)?)\s*(?:for|your first month|first month)", text)
    five = (re.search(r"5-hour\s*(?:—|-|:)\s*(\d+)% of the monthly limit", text)
            or re.search(r"5-hour limit\W*is\s+(\d+)%", text, re.I))
    weekly = (re.search(r"weekly\s*(?:—|-|:)\s*(\d+)%", text)
              or re.search(r"weekly limit\W*is\s+(\d+)%", text, re.I))
    notes = []
    for line in markdown.splitlines():
        bullet = re.match(r"\s*-\s+\*\*([^*]+?):\*\*\s*(.+?)\s*$", line)
        if not bullet:
            continue
        name, body = bullet.group(1).strip(), strip_tags(bullet.group(2))
        if any(word in body.lower() for word in ("discount", "train future", "extra usage", "promotion")):
            notes.append({"name": name, "text": body})
    return {
        "price_usd_month": as_float(price.group(1)) if price else None,
        "intro_offer_usd": as_float(intro.group(1)) if intro else None,
        "five_hour_share": share(five),
        "weekly_share": share(weekly),
        "notes": notes,
    }


# ------------------------------------------------------------------- merge ---

def price_check(docs_tier, catalog_entry):
    if not docs_tier or not catalog_entry:
        return None
    compared = False
    for field in ("input", "output", "cache_read"):
        left, right = docs_tier.get(field), catalog_entry.get(field)
        if left is None or right is None:
            continue
        compared = True
        if abs(left - right) > 0.005:
            return "differs"
    return "match" if compared else None


def parse_privacy(markdown: str):
    rows, notes = {}, {}
    if not markdown:
        return rows, notes
    for block in table_blocks(markdown):
        header = " ".join(block[0]).lower()
        if "data retention" not in header:
            continue
        has_training = "model training" in header
        width = 3 if has_training else 2
        for cells in block[1:]:
            if len(cells) < width:
                continue
            name = strip_tags(cells[0]).strip()
            training = strip_tags(cells[1]).strip() if has_training else None
            retention = strip_tags(cells[width - 1]).replace("\\", "").strip()
            key = norm(name)
            if not key:
                continue
            rows[key] = {
                "training": None if training is None else ("used" if training.lower().startswith("yes") else "not_used"),
                "retention": retention,
                "zdr": retention.lower().startswith("0"),
                "note_key": None,
            }
    for line in markdown.splitlines():
        match = re.match(r"\s*[-*]\s+\*\*(.+?)\*\*:?\s*(.+?)\s*$", line)
        if not match:
            continue
        label = strip_tags(match.group(1)).strip().rstrip(":")
        text = strip_tags(match.group(2)).strip()
        if not label or not text:
            continue
        notes[norm(label)] = {"label": label, "text": text}
    for key, row in rows.items():
        for note_key, note in notes.items():
            candidates = [note_key] + [norm(part) for part in note["label"].split("/")]
            if any(key == cand or key.startswith(cand) for cand in candidates if cand):
                row["note_key"] = note_key
                break
    return rows, notes


def announcement_for(model_id: str):
    for item in ANNOUNCEMENTS:
        if norm(item["match"]) != norm(model_id):
            continue
        ends = item.get("ends")
        if ends:
            try:
                if dt.date.fromisoformat(str(ends)) < dt.date.today():
                    continue
            except ValueError:
                pass
        return item
    return None


def build_model(model_id, docs, catalog, privacy=None, notes=None, releases=None, endpoint=None) -> dict:
    entry = docs.get(norm(model_id))
    catalog_entry = catalog.get(model_id) or {}
    listed = (endpoint or {}).get(model_id)
    tier = default_tier(entry) if entry else {}
    record = {
        "id": model_id,
        "name": (entry or {}).get("name") or catalog_entry.get("name") or model_id,
        "input": tier.get("input"),
        "output": tier.get("output"),
        "cache_read": tier.get("cache_read"),
        "cache_write": tier.get("cache_write"),
        "monthly_usd": (entry or {}).get("monthly_usd"),
        "monthly_before_usd": (entry or {}).get("monthly_before_usd"),
        "monthly_by_plan": None,
        "req_5h": (entry or {}).get("req_5h"),
        "req_week": (entry or {}).get("req_week"),
        "req_month": (entry or {}).get("req_month"),
        "context": (listed or {}).get("context") or catalog_entry.get("context"),
        "released": release_for(model_id, releases or {}) or (listed or {}).get("released"),
        "promo": _live_promo((entry or {}).get("promo")),
        "in_docs": bool(entry),
        "price_source": "docs",
        "catalog": {
            "input": catalog_entry.get("input"),
            "output": catalog_entry.get("output"),
            "cache_read": catalog_entry.get("cache_read"),
        },
        "price_check": price_check(tier, catalog_entry),
        "tiers": [
            {
                "label": alt.get("variant"),
                "input": alt.get("input"),
                "output": alt.get("output"),
                "cache_read": alt.get("cache_read"),
                "cache_write": alt.get("cache_write"),
            }
            for alt in (alternate_tiers(entry) if entry else [])
        ],
    }
    if listed and listed.get("input") is not None:
        record.update({field: listed.get(field) for field in PRICE_FIELDS})
        record.update({"price_source": "api", "price_check": price_check(listed, catalog_entry)})
        if listed.get("tiers"):
            record["tiers"] = listed["tiers"]
    elif not entry and catalog_entry:
        record.update({
            "input": catalog_entry.get("input"),
            "output": catalog_entry.get("output"),
            "cache_read": catalog_entry.get("cache_read"),
            "cache_write": catalog_entry.get("cache_write"),
            "price_source": "catalog",
            "price_check": None,
        })
    if listed:
        record["name"] = listed.get("name") or record["name"]
        usage = listed.get("monthly_usage") or {}
        record["monthly_by_plan"] = usage or None
        if usage.get("go") is not None:
            record["monthly_usd"] = usage["go"]
            record["monthly_before_usd"] = None
            record["cap_source"] = "api"

    privacy = privacy or {}
    notes = notes or {}
    row = privacy.get(norm(model_id)) or privacy.get(norm(record["name"]))
    flags = listed or {}
    if row or flags.get("zdr") is not None:
        row = row or {}
        zdr = flags["zdr"] if flags.get("zdr") is not None else row.get("zdr")
        training = row.get("training")
        if flags.get("training") is not None:
            training = "used" if flags["training"] else "not_used"
        record["privacy"] = {
            "training": training,
            "retention": row.get("retention") or ("0 days" if zdr else "Not ZDR"),
            "zdr": zdr,
            "note_key": row.get("note_key"),
        }
    else:
        record["privacy"] = None

    announcement = announcement_for(model_id)
    record["announcement"] = None
    if announcement:
        record["announcement"] = {
            "note": announcement["note"],
            "source": announcement["source"],
            "date": announcement["date"],
            "ends": announcement.get("ends"),
            "cap_usd": announcement["cap_usd"],
        }
        if announcement["cap_usd"] is not None and record.get("cap_source") != "api":
            record["monthly_usd"] = announcement["cap_usd"]
            record["monthly_before_usd"] = None
            record["cap_source"] = "announcement"
    if record.get("monthly_usd") is not None and not record.get("cap_source"):
        record["cap_source"] = "docs"
    return record


def sort_models(records: list) -> list:
    def key(record):
        cap = record.get("monthly_usd")
        published = record.get("in_docs") or record.get("price_source") == "api"
        return (0 if (published and cap is not None) else 1,
                -(cap or 0),
                str(record.get("name") or "").lower())
    return sorted(records, key=key)


def _read_cached_payload():
    try:
        data = json.loads(payload_cache_path().read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        return None
    if isinstance(data, dict) and data.get("ok") and isinstance(data.get("models"), list):
        return data
    return None


def _write_cached_payload(payload: dict) -> None:
    try:
        path = payload_cache_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload), encoding="utf-8")
    except OSError:
        pass


def _fetch_models_sources():
    """Fetch the API, docs and catalog concurrently within MODELS_BUDGET_S."""
    executor = ThreadPoolExecutor(max_workers=3)
    futures = {
        "api": executor.submit(api_models),
        "docs": executor.submit(fetch_docs),
        "catalog": executor.submit(fetch_catalog),
    }
    try:
        done, not_done = futures_wait(futures.values(), timeout=MODELS_BUDGET_S)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)
    results = {}
    for name, future in futures.items():
        if future in not_done:
            results[name] = (None, "timed out")
            continue
        try:
            results[name] = (future.result(), None)
        except Exception as exc:  # network, HTTP, JSON, ValueError
            results[name] = (None, f"{type(exc).__name__}: {exc}")
    return results, bool(not_done)


def get_models_payload() -> dict:
    """Fetch and merge all OpenCode Go model sources into one dict."""
    results, timed_out = _fetch_models_sources()
    errors = []

    api_value, api_failure = results["api"]
    if api_failure is not None:
        endpoint, base, api_authed = None, (env_value(BASE_ENV) or DEFAULT_GO_BASE).rstrip("/"), False
        errors.append("model list request failed: " + api_failure)
    else:
        endpoint, base, api_error, api_authed = api_value
        if api_error:
            errors.append(api_error)

    docs_value, docs_failure = results["docs"]
    if docs_failure is not None:
        markdown = ""
        errors.append("docs page request failed: " + docs_failure)
    else:
        markdown = docs_value or ""

    docs = parse_docs(markdown) if markdown else {}
    privacy, privacy_notes = parse_privacy(markdown) if markdown else ({}, {})

    catalog_value, catalog_failure = results["catalog"]
    if catalog_failure is not None:
        catalog, catalog_age, catalog_error = {}, None, "catalog request failed: " + catalog_failure
    else:
        catalog, catalog_age, catalog_error = catalog_value
    if catalog_error:
        errors.append(catalog_error)

    if endpoint:
        served = list(endpoint)
    else:
        served = sorted(catalog)

    releases = registry_index()
    records = [
        build_model(model_id, docs, catalog, privacy, privacy_notes, releases, endpoint)
        for model_id in served
    ]
    served_keys = {norm(model_id) for model_id in served}
    referenced_notes = {
        record["privacy"]["note_key"]
        for record in records
        if record.get("privacy") and record["privacy"].get("note_key")
    }
    known_docs_keys = {norm(k) for k in catalog}
    doc_only = [
        {
            "name": entry.get("name") or key,
            "monthly_usd": entry.get("monthly_usd"),
        }
        for key, entry in sorted(docs.items())
        if key not in served_keys and key not in known_docs_keys
    ]

    sorted_records = sort_models(records)
    ok = bool(sorted_records)
    payload = {
        "ok": ok,
        "error": None if ok else (errors[0] if errors else "no model data"),
        "stale": False,
        "fetched_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "docs_url": DOCS_URL,
        "api_base": base,
        "plan": plan_info(markdown) if markdown else {},
        "promos": docs_promos(docs, served_keys=served_keys),
        "counts": {
            "served": len(sorted_records),
            "with_caps": len([r for r in sorted_records if r.get("monthly_usd") is not None]),
            "catalog_mismatch": len([r for r in sorted_records if r.get("price_check") == "differs"]),
            "price_from_catalog": len([r for r in sorted_records if r.get("price_source") == "catalog"]),
        },
        "models": sorted_records,
        "announcements": [
            {
                "model_key": record["id"],
                "name": record.get("name"),
                "note": record["announcement"]["note"],
                "source": record["announcement"]["source"],
                "date": record["announcement"]["date"],
                "ends": record["announcement"].get("ends"),
                "cap_usd": record["announcement"]["cap_usd"],
            }
            for record in sorted_records
            if record.get("announcement")
        ],
        "privacy_notes": [
            {"key": key, "label": note["label"], "text": note["text"]}
            for key, note in sorted(privacy_notes.items())
            if key in referenced_notes
        ],
        "docs_only": doc_only,
        "sources": {
            "api": bool(endpoint),
            "api_keyed": api_authed,
            "docs": bool(markdown),
            "catalog": bool(catalog),
            "catalog_age_s": round(catalog_age, 1) if catalog_age is not None else None,
        },
        "errors": errors,
    }

    cached = _read_cached_payload()
    if timed_out and cached:
        cached["stale"] = True
        cached["error"] = errors[0] if errors else "model sources timed out"
        return cached
    if ok:
        _write_cached_payload(payload)
        return payload
    if cached:
        cached["stale"] = True
        cached["error"] = payload["error"]
        return cached
    return payload
