"""Shared credential-pool bench rules for the Usage Kit dashboard modules.

One rule used by both the usage snapshot and the model-list auth helper so a
pool row counts as benched (or usable) the same way everywhere.
"""

from __future__ import annotations

import datetime as dt

# Pool statuses/reasons meaning "not serving right now": the gateway benched this
# key after a failure. Anything else (None, 'ok', ...) counts as usable.
BENCHED_STATUSES = {
    "exhausted", "invalid", "disabled", "revoked", "failed", "error",
    "unauthorized", "forbidden", "rate_limited", "quota_exceeded", "dead",
}
BENCHED_REASONS = {
    "rate_limit", "quota", "quota_exceeded", "auth", "unauthorized", "invalid",
}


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


def parse_moment(value):
    """A timestamp as the pool writes it: a unix epoch number, else an ISO string."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str) and value.strip().replace(".", "", 1).isdigit():
        value = float(value.strip())
    if isinstance(value, (int, float)):
        stamp = float(value)
        for divisor in (1.0, 1000.0, 1000000.0):
            try:
                return dt.datetime.fromtimestamp(stamp / divisor, dt.timezone.utc)
            except (OverflowError, OSError, ValueError):
                continue
        return None
    return parse_iso(value)


def bench_info(row: dict, now: dt.datetime):
    """(benched, until) for one pool row."""
    status = str(row.get("pool_status") or "").strip().lower()
    reason = str(row.get("failure_reason") or "").strip().lower()
    if status not in BENCHED_STATUSES and reason not in BENCHED_REASONS:
        return False, None
    until = parse_moment(row.get("last_error_reset_at"))
    if until is not None:
        return (False, until) if until <= now else (True, until)
    return True, None
