"""OpenCode Go usage snapshot for the Usage Kit dashboard API.

Reports EVERY OpenCode Go key it can find, so an account with more than one
credential (a credential pool with a second key) shows each key's own quota
instead of only whichever key happens to be first -- and says which of them the
gateway is believed to be serving, so the status-bar chip does not report a
benched top-priority key's capped-out numbers as if they were the live account's.

Keys are discovered from two places, in this order:

  1. the gateway's credential pool -- $HERMES_HOME/auth.json ->
     credential_pool['opencode-go'] (other spellings of that provider name are
     accepted too). Each row is used as-is: its own `access_token`, else the
     variable its `source` names (`env:NAME`).
  2. the gateway's .env -- OPENCODE_GO_API_KEY and numbered siblings
     (OPENCODE_GO_API_KEY_2, _3, ...). Anything already covered by (1) is
     skipped, so this only ADDS keys the pool does not know about.

A key value is never returned or logged.
"""

from __future__ import annotations

import datetime as dt
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait as futures_wait
from pathlib import Path

USAGE_URL = "https://opencode.ai/zen/go/v1/usage"
TIMEOUT = 6
MAX_CONCURRENT_PROBES = 5
PROBE_BUDGET_S = 12.0
POOL_PROVIDER = "opencode-go"
POOL_PROVIDER_COMPACT = "opencodego"
PRIMARY_ENV = "OPENCODE_GO_API_KEY"
ENV_SIBLING_LIMIT = 9


def _shared_bench():
    """Load the shared bench-rule helper under the same remount prefix."""
    stem = "_opencode_go_usage"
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
BENCHED_STATUSES = _bench.BENCHED_STATUSES
BENCHED_REASONS = _bench.BENCHED_REASONS
parse_moment = _bench.parse_moment
bench_info = _bench.bench_info

# opencode.ai answers 403 to a default python-urllib user agent; identify.
USER_AGENT = "hermes-desktop-plugin/2.0 (+https://hermes-agent.nousresearch.com)"

# Window label + nominal length. The lengths are what OpenCode documents
# (5-hour rolling, calendar week, monthly from the subscription date); they are
# used only for the derived pace line, never for the headline percentage.
WINDOWS = (
    ("rolling", "5-hour", 5 * 3600, "hours"),
    ("weekly", "Weekly", 7 * 86400, "days"),
    ("monthly", "Monthly", None, "month"),
)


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


def safe_label(value) -> str:
    """A credential label is user-authored and may itself be sensitive, so the
    heartbeat log keeps only a short, obvious prefix."""
    text = str(value if value is not None else "?")
    return text if len(text) <= 12 else text[:11] + "..."


def heartbeat(line: str) -> None:
    """Append one line per call so 'is the desktop plugin actually polling?' is
    answerable from the gateway. Best-effort: never break the snapshot."""
    try:
        path = str(hermes_home() / "logs" / "opencode-usage-plugin.log")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        try:
            if os.path.getsize(path) > 200_000:
                with open(path, "r", encoding="utf-8", errors="replace") as fh:
                    keep = fh.readlines()[-200:]
                tmp = path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as fh:
                    fh.writelines(keep)
                os.replace(tmp, path)
        except OSError:
            pass
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
    except OSError:
        pass


def env_lookup(var: str) -> str:
    """A variable's value from the process env, else $HERMES_HOME/.env."""
    if not var:
        return ""
    value = (os.environ.get(var) or "").strip()
    if value:
        return value
    try:
        with open(hermes_home() / ".env", "r", encoding="utf-8-sig", errors="replace") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                name, _, raw = line.partition("=")
                name = name.strip()
                if name.startswith("export "):
                    name = name[7:].strip()
                if name == var:
                    value = raw.strip().strip('"').strip("'")
                    if not raw.strip().startswith(('"', "'")):
                        value = value.split(" #", 1)[0].strip()
                    return value
    except OSError:
        pass
    return ""


def env_key_names() -> list[str]:
    """Every .env variable a Go key may live under: the canonical name plus the
    numbered siblings Hermes accepts for extra credentials."""
    names = [PRIMARY_ENV]
    found: set[str] = set()
    try:
        with open(hermes_home() / ".env", "r", encoding="utf-8-sig", errors="replace") as fh:
            for line in fh:
                line = line.strip()
                if line.startswith("export "):
                    line = line[7:].strip()
                if "=" not in line:
                    continue
                name = line.partition("=")[0].strip()
                if name.startswith(PRIMARY_ENV + "_") and name[len(PRIMARY_ENV) + 1:].isdigit():
                    found.add(name)
    except OSError:
        pass
    for n in range(2, ENV_SIBLING_LIMIT + 1):
        found.add(f"{PRIMARY_ENV}_{n}")
    names.extend(sorted(found, key=lambda s: int(s.rsplit("_", 1)[1])))
    return names


def load_pool() -> list[dict]:
    """The credential_pool rows for opencode-go ([] when absent/unreadable)."""
    try:
        with open(hermes_home() / "auth.json", "r", encoding="utf-8-sig", errors="replace") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    pools = data.get("credential_pool") or {}
    if not isinstance(pools, dict):
        return []
    rows = pools.get(POOL_PROVIDER)
    if not isinstance(rows, list):
        compact = POOL_PROVIDER_COMPACT
        for name, candidate in pools.items():
            if isinstance(candidate, list) and str(name).lower().replace("-", "").replace("_", "") == compact:
                rows = candidate
                break
    if not isinstance(rows, list):
        return []
    return [row for row in rows if isinstance(row, dict)]


def resolve_key(entry: dict) -> str:
    """The secret for one pool row: the row's own token, else the variable its
    source names. Never falls back to another key."""
    for field in ("access_token", "secret"):
        token = entry.get(field)
        if isinstance(token, str) and token.strip():
            return token.strip()
    source = str(entry.get("source") or "")
    if source.startswith("env:"):
        return env_lookup(source[4:])
    return ""


def collect_entries() -> list[dict]:
    """One row per discoverable key, pool rows first (highest priority first),
    then any extra .env keys the pool does not carry. Identical secrets collapse
    to a single row."""
    rows: list[dict] = []
    seen: set[str] = set()
    for index, entry in enumerate(load_pool()):
        key = resolve_key(entry)
        if key and key in seen:
            continue
        if key:
            seen.add(key)
        rows.append({
            "index": index,
            "label": entry.get("label") or f"key {index}",
            "priority": entry.get("priority"),
            "source": entry.get("source"),
            "pool_status": entry.get("last_status"),
            "failure_reason": entry.get("failure_reason"),
            "last_error_code": entry.get("last_error_code"),
            "last_error_reset_at": entry.get("last_error_reset_at"),
            "request_count": entry.get("request_count"),
            "key": key,
        })
    for name in env_key_names():
        key = env_lookup(name)
        if not key or key in seen:
            continue
        seen.add(key)
        rows.append({
            "index": len(rows),
            "label": name,
            "priority": None,
            "source": "env:" + name,
            "pool_status": None,
            "failure_reason": None,
            "last_error_code": None,
            "last_error_reset_at": None,
            "request_count": None,
            "key": key,
        })
    rows.sort(key=lambda r: (
        r["priority"] is None,
        r["priority"] if isinstance(r["priority"], (int, float)) else 999,
        r["index"],
    ))
    return rows


def usable_key_count() -> int:
    """Number of readable OpenCode Go keys (never exposes key material)."""
    return sum(1 for row in collect_entries() if row.get("key"))


def has_any_key() -> bool:
    """True when at least one readable OpenCode Go key exists on the gateway."""
    return usable_key_count() > 0


def parse_iso(value):
    if not value:
        return None
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def iso(value: dt.datetime) -> str:
    return value.replace(microsecond=0).isoformat().replace("+00:00", "Z")


def window_start(resets_at: dt.datetime, key: str):
    """When the current window began, from the reset instant."""
    if key == "rolling":
        return resets_at - dt.timedelta(hours=5)
    if key == "weekly":
        return resets_at - dt.timedelta(days=7)
    month = 12 if resets_at.month == 1 else resets_at.month - 1
    year = resets_at.year - 1 if resets_at.month == 1 else resets_at.year
    try:
        return resets_at.replace(year=year, month=month)
    except ValueError:  # e.g. Mar 31 -> Feb 31
        return resets_at - dt.timedelta(days=30)


def build_window(key: str, label: str, length_s, raw: dict, now: dt.datetime) -> dict:
    percent = raw.get("percent")
    try:
        percent = float(percent)
    except (TypeError, ValueError):
        percent = None
    resets = parse_iso(raw.get("resetsAt"))
    row = {
        "key": key,
        "label": label,
        "status": raw.get("status") or "unknown",
        "used_percent": percent,
        "remaining_percent": None if percent is None else max(0.0, 100.0 - percent),
        "resets_at": iso(resets) if resets else None,
        "reset_in_seconds": None if resets is None else max(0, int((resets - now).total_seconds())),
    }

    start = None
    total = length_s
    if key == "monthly" and resets is not None:
        start = window_start(resets, key)
        total = int((resets - start).total_seconds()) if start else None
    elif length_s:
        start = resets - dt.timedelta(seconds=length_s) if resets else None

    row["window_start"] = iso(start) if start else None
    row["window_seconds"] = total

    if start is not None and total and total > 0:
        elapsed = min(max((now - start).total_seconds(), 0.0), float(total))
        row["elapsed_percent"] = round(elapsed / total * 100.0, 1)

        if percent is not None and elapsed >= 3600 and elapsed / total >= 0.05:
            rate = percent / elapsed
            projected = min(999.0, rate * total)
            row["projected_percent"] = round(projected, 1)
            row["on_pace"] = projected <= 100.0
            row["hits_limit_at"] = (
                iso(now + dt.timedelta(seconds=(100.0 - percent) / rate))
                if rate > 0 and projected > 100.0 else None
            )
    return row


def windows_for(payload: dict, now: dt.datetime) -> dict:
    usage = payload.get("usage") or {}
    windows = {}
    for key_name, label, length_s, _kind in WINDOWS:
        raw = usage.get(key_name)
        if isinstance(raw, dict):
            windows[key_name] = build_window(key_name, label, length_s, raw, now)
    return windows


def _probe_failure(exc: Exception) -> str:
    """Map a probe exception to a short, non-sensitive reason."""
    if isinstance(exc, urllib.error.HTTPError):
        return {401: "API key rejected", 403: "no Go subscription on this key"}.get(
            exc.code, f"HTTP {exc.code}"
        )
    if isinstance(exc, TimeoutError):
        return "timed out"
    if isinstance(exc, urllib.error.URLError):
        if isinstance(getattr(exc, "reason", None), TimeoutError):
            return "timed out"
        return "network error"
    if isinstance(exc, json.JSONDecodeError):
        return "invalid response"
    return "network error"


def probe(key: str, now: dt.datetime):
    """One usage call for one key. Returns (ok, windows, error, http_status)."""
    request = urllib.request.Request(
        USAGE_URL,
        headers={
            "Authorization": "Bearer " + key,
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            payload = json.loads(response.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:
        return False, {}, _probe_failure(exc), exc.code
    except Exception as exc:  # network, DNS, timeout, bad JSON
        return False, {}, _probe_failure(exc), None
    windows = windows_for(payload, now)
    if not windows:
        return False, {}, "usage endpoint returned no windows", None
    return True, windows, None, None


def probe_keys(keys: list[str], now: dt.datetime) -> list[tuple]:
    if len(keys) == 1:
        return [probe(keys[0], now)]
    executor = ThreadPoolExecutor(max_workers=MAX_CONCURRENT_PROBES)
    futures = [executor.submit(probe, key, now) for key in keys]
    try:
        done, not_done = futures_wait(futures, timeout=PROBE_BUDGET_S)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)
    results = []
    for future in futures:
        if future in not_done:
            future.cancel()
            results.append((False, {}, "timed out", None))
            continue
        try:
            results.append(future.result())
        except Exception as exc:
            results.append((False, {}, _probe_failure(exc), None))
    return results


def usage_cache_path() -> Path:
    return hermes_home() / "cache" / "opencode_go_usage.json"


def _read_cached_snapshot():
    try:
        data = json.loads(usage_cache_path().read_text(encoding="utf-8-sig", errors="replace"))
    except (OSError, ValueError):
        return None
    if isinstance(data, dict) and data.get("ok") and isinstance(data.get("keys"), list):
        return data
    return None


def _write_cached_snapshot(payload: dict) -> None:
    try:
        path = usage_cache_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload), encoding="utf-8")
    except OSError:
        pass


def get_usage_snapshot(now: dt.datetime | None = None) -> dict:
    """Build the OpenCode Go usage snapshot dict for the REST API."""
    now = now or dt.datetime.now(dt.timezone.utc)
    rows = collect_entries()
    skipped_keys = [
        {
            "index": r["index"],
            "label": r["label"],
            "source": r["source"],
            "reason": "no key readable for this pool entry",
        }
        for r in rows
        if not r["key"]
    ]
    usable = [r for r in rows if r["key"]]
    if not usable:
        heartbeat(f"{iso(now)} no-key")
        return {
            "ok": False,
            "stale": False,
            "fetched_at": iso(now),
            "source": USAGE_URL,
            "plan": "OpenCode Go",
            "keys": [],
            "usable_keys": 0,
            "skipped_keys": skipped_keys,
            "windows": {},
            "error": "no usable OpenCode Go key found (checked the credential pool and .env)",
        }

    # Which key is serving? The highest-priority row the gateway has not benched:
    # that is where the next request goes. If every row is benched, the first one
    # still leads the fallback chain, so name it (index 0) rather than the last one.
    active_at = 0
    for position, row in enumerate(usable):
        benched, _until = bench_info(row, now)
        if not benched:
            active_at = position
            break

    results = probe_keys([row["key"] for row in usable], now)
    keys_out = []
    for position, (row, result) in enumerate(zip(usable, results)):
        benched, until = bench_info(row, now)
        base = {
            "index": row["index"],
            "ordinal": position + 1,
            "label": row["label"],
            "priority": row["priority"],
            "source": row["source"],
            "pool_status": row["pool_status"],
            "active": position == active_at,
            "benched": benched,
            "benched_until": iso(until) if until else None,
        }
        if row.get("failure_reason") is not None:
            base["failure_reason"] = row["failure_reason"]
        if row.get("last_error_code") is not None:
            base["last_error_code"] = row["last_error_code"]
        if row.get("request_count") is not None:
            base["request_count"] = row["request_count"]
        ok, windows, error, status = result
        entry_out = dict(base, ok=ok, windows=windows)
        if error:
            entry_out["error"] = error
            if status is not None:
                entry_out["status"] = status
        keys_out.append(entry_out)

    primary = {}
    if 0 <= active_at < len(keys_out) and keys_out[active_at].get("windows"):
        primary = keys_out[active_at]["windows"]
    else:
        for entry in keys_out:
            if entry.get("windows"):
                primary = entry["windows"]
                break

    payload = {
        "ok": bool(primary),
        "stale": False,
        "fetched_at": iso(now),
        "source": USAGE_URL,
        "plan": "OpenCode Go",
        "keys": keys_out,
        "usable_keys": len(keys_out),
        "skipped_keys": skipped_keys,
        "windows": primary,
        "error": None if primary else "usage endpoint returned no windows",
    }
    active_label = keys_out[active_at]["label"] if 0 <= active_at < len(keys_out) else "?"
    heartbeat("%s ok active=%s %s" % (
        iso(now),
        safe_label(active_label),
        " ".join("%s=[%s]" % (safe_label(k["label"]), ",".join(
            "%s:%s" % (w, (k["windows"].get(w) or {}).get("used_percent"))
            for w in ("rolling", "weekly", "monthly"))) for k in keys_out) or "no-windows",
    ))
    if payload["ok"]:
        _write_cached_snapshot(payload)
        return payload
    cached = _read_cached_snapshot()
    if cached:
        cached["stale"] = True
        cached["error"] = payload["error"]
        return cached
    return payload
