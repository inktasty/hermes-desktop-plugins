#!/usr/bin/env python3
"""Offline unit tests for the Usage Kit dashboard backend modules.

HERMES_HOME is pointed at a temporary directory so no real user home is ever
read or written. All network calls are monkeypatched.

Run:  python3 -m unittest discover -s tests -v
"""

import datetime as dt
import importlib.util
import io
import json
import os
import sys
import tempfile
import time
import unittest
import urllib.error
from pathlib import Path
from threading import Barrier, Event, Lock
from unittest.mock import patch

DASHBOARD_DIR = Path(__file__).resolve().parent.parent / "dashboard"


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, DASHBOARD_DIR / filename)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class HermesHomeTests(unittest.TestCase):
    def test_platform_home_defaults_and_override(self):
        price = _load("test_home_price", "model_price_lookup.py")
        models = _load("test_home_models", "opencode_go_models.py")
        usage = _load("test_home_usage", "opencode_go_usage.py")

        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp) / "user home"
            local = Path(tmp) / "Local AppData"
            override = Path(tmp) / "custom gateway"
            cases = (
                ("win32", {"LOCALAPPDATA": str(local)}, local / "hermes"),
                ("win32", {}, home / "AppData" / "Local" / "hermes"),
                ("win32", {"LOCALAPPDATA": ""}, home / "AppData" / "Local" / "hermes"),
                ("win32", {"LOCALAPPDATA": "  "}, home / "AppData" / "Local" / "hermes"),
                ("win32", {"LOCALAPPDATA": str(local), "HERMES_HOME": str(override)}, override),
                ("linux", {"LOCALAPPDATA": str(local)}, home / ".hermes"),
                ("darwin", {}, home / ".hermes"),
                ("linux", {"HERMES_HOME": str(override)}, override),
            )
            for platform, env, expected in cases:
                with self.subTest(platform=platform, env=env):
                    # Hide hermes_constants to exercise the standalone platform fallback.
                    with patch.dict(sys.modules, {"hermes_constants": None}), \
                            patch.dict(os.environ, env, clear=True), \
                            patch.object(sys, "platform", platform), \
                            patch.object(Path, "home", return_value=home):
                        self.assertEqual(price.hermes_home(), expected)
                        self.assertEqual(models.hermes_home(), expected)
                        self.assertEqual(usage.hermes_home(), expected)


class DashboardModuleTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.home = Path(self._tmp.name)
        self._env_patch = patch.dict(os.environ, {"HERMES_HOME": str(self.home)})
        self._env_patch.start()
        self.models = _load("test_ocgm", "opencode_go_models.py")
        self.usage = _load("test_ocgu", "opencode_go_usage.py")
        self.price = _load("test_mpl", "model_price_lookup.py")

    def tearDown(self):
        self._env_patch.stop()
        self._tmp.cleanup()

    # -- price lookup -------------------------------------------------------

    def test_price_lookup_strips_quoted_provider(self):
        cache = {
            provider: {"models": {"synthetic-model": {"cost": {"input": rate, "output": rate}}}}
            for provider, rate in (("synthetic-alpha", 2), ("synthetic-beta", 5))
        }
        (self.home / "models_dev_cache.json").write_text(json.dumps(cache), encoding="utf-8")
        for quote in ("'", '"'):
            with self.subTest(quote=quote):
                result = self.price.lookup_price("synthetic-model", quote + "synthetic-beta" + quote)
                self.assertTrue(result["ok"])
                self.assertEqual(result["requested_provider"], "synthetic-beta")
                self.assertEqual(result["provider"], "synthetic-beta")
                self.assertEqual(result["input"], 5.0)

    def test_price_lookup_maps_subscription_provider_to_vendor_card(self):
        card = {"cost": {"input": 8, "output": 40, "cache_read": 0.4}}
        cache = {name: {"models": {"gpt-synthetic": card}} for name in ("opencode", "openai")}
        (self.home / "models_dev_cache.json").write_text(json.dumps(cache), encoding="utf-8")
        result = self.price.lookup_price("gpt-synthetic", "openai-codex")
        self.assertTrue(result["ok"])
        self.assertEqual(result["requested_provider"], "openai-codex")
        self.assertEqual(result["provider"], "openai")

    def _cache(self, cache):
        (self.home / "models_dev_cache.json").write_text(json.dumps(cache), encoding="utf-8")

    def test_price_lookup_unmapped_route_prices_at_the_maker(self):
        card = {"cost": {"input": 5, "output": 25}}
        resale = {"cost": {"input": 6, "output": 30}}
        self._cache({"opencode": {"models": {"claude-synthetic-1": resale}},
                     "anthropic": {"models": {"claude-synthetic-1": card}}})
        for route in ("some-subscription-route", "custom", ""):
            with self.subTest(route=route):
                result = self.price.lookup_price("claude-synthetic-1", route or "x")
                self.assertEqual(result["provider"], "anthropic")
                self.assertEqual(result["input"], 5.0)

    def test_price_lookup_strips_variant_tag_and_path_prefix(self):
        self._cache({"google": {"models": {"gemini-synthetic": {"cost": {"input": 1, "output": 2}}}},
                     "anthropic": {"models": {"claude-synthetic-1": {"cost": {"input": 5, "output": 25}}}}})
        for model, maker in (("claude-synthetic-1[1m]", "anthropic"),
                             ("models/gemini-synthetic", "google"),
                             ("google/gemini-synthetic", "google")):
            with self.subTest(model=model):
                result = self.price.lookup_price(model, "some-route")
                self.assertTrue(result["ok"])
                self.assertEqual(result["provider"], maker)

    def test_price_lookup_variant_tag_never_snapshot_matches_older_model(self):
        self._cache({"anthropic": {"models": {
            "claude-synthetic-5": {"cost": {"input": 5, "output": 25}},
            "claude-synthetic-5-5": {"cost": {"input": 4, "output": 20}}}}})
        self.assertEqual(self.price.lookup_price("claude-synthetic-5-5[1m]", "anthropic")["input"], 4.0)

    def test_price_lookup_route_with_own_card_still_wins(self):
        self._cache({"opencode-go": {"models": {"glm-synthetic": {"cost": {"input": 1, "output": 2}}}},
                     "zai": {"models": {"glm-synthetic": {"cost": {"input": 3, "output": 4}}}}})
        self.assertEqual(self.price.lookup_price("glm-synthetic", "opencode-go")["provider"], "opencode-go")

    def test_price_lookup_unknown_maker_falls_back_to_resellers(self):
        self._cache({"openrouter": {"models": {"mystery-model": {"cost": {"input": 1, "output": 2}}}}})
        self.assertEqual(self.price.lookup_price("mystery-model", "some-route")["provider"], "openrouter")

    def test_price_lookup_date_only_entry_succeeds(self):
        cache = {
            "opencode-go": {
                "models": {"dated-only": {"release_date": "2026-09-22"}}
            }
        }
        (self.home / "models_dev_cache.json").write_text(json.dumps(cache), encoding="utf-8")
        result = self.price.lookup_price("dated-only", "opencode-go")
        self.assertTrue(result["ok"])
        self.assertEqual(result["released"], "2026-09-22")
        self.assertNotIn("input", result)

    def test_price_lookup_missing_cache_returns_error(self):
        result = self.price.lookup_price("gpt-4o", "openai")
        self.assertFalse(result["ok"])
        self.assertIn("registry cache missing", result["error"])

    # -- env_lookup ---------------------------------------------------------

    def test_env_lookup_handles_bom_quotes_export_and_comment(self):
        env = self.home / ".env"
        env.write_text(
            "\ufeffHDP_TEST_PRIMARY=abc\n"
            "HDP_TEST_QUOTED='a quoted value'\n"
            "export HDP_TEST_EXPORTED=exported\n"
            "HDP_TEST_COMMENT=val # trailing note\n",
            encoding="utf-8",
        )
        self.assertEqual(self.usage.env_lookup("HDP_TEST_PRIMARY"), "abc")
        self.assertEqual(self.usage.env_lookup("HDP_TEST_QUOTED"), "a quoted value")
        self.assertEqual(self.usage.env_lookup("HDP_TEST_EXPORTED"), "exported")
        self.assertEqual(self.usage.env_lookup("HDP_TEST_COMMENT"), "val")
        self.assertEqual(self.usage.env_lookup("HDP_TEST_ABSENT"), "")
        self.assertEqual(self.models.env_value("HDP_TEST_PRIMARY"), "abc")

    # -- parse_docs ---------------------------------------------------------

    def test_parse_docs_price_and_request_tables(self):
        markdown = (
            "| Model | Input | Output | Cached read | Cache write | Monthly cap |\n"
            "| --- | --- | --- | --- | --- | --- |\n"
            "| Foo (≤ 256K tokens) | **$0.15** | $0.60 | $0.003 | $0.30 | $60 |\n"
            "\n"
            "| Model | Requests per 5 hour | Weekly | Monthly |\n"
            "| --- | --- | --- | --- |\n"
            "| Foo | 1,000 | 2,000 | 3,000 |\n"
            "\n"
            "| Unrelated | Header |\n"
            "| --- | --- |\n"
            "| ignored | row |\n"
        )
        docs = self.models.parse_docs(markdown)
        self.assertIn("foo", docs)
        entry = docs["foo"]
        self.assertEqual(entry["name"], "Foo")
        self.assertEqual(entry["tiers"][0]["variant"], "≤ 256K tokens")
        self.assertEqual(entry["tiers"][0]["input"], 0.15)
        self.assertEqual(entry["monthly_usd"], 60)
        self.assertEqual(entry["req_5h"], 1000)
        self.assertEqual(entry["req_week"], 2000)
        self.assertEqual(entry["req_month"], 3000)
        self.assertNotIn("ignored", docs)

    # -- parse_privacy ------------------------------------------------------

    def test_parse_privacy_table_and_footnote(self):
        markdown = (
            "| Model | Model training | Data retention |\n"
            "| --- | --- | --- |\n"
            "| Bar | Yes* | 0 days |\n"
            "| Baz | No | 30 days |\n"
            "\n"
            "- **Bar**: training is required for this price.\n"
        )
        rows, notes = self.models.parse_privacy(markdown)
        self.assertEqual(rows["bar"]["training"], "used")
        self.assertTrue(rows["bar"]["zdr"])
        self.assertEqual(rows["baz"]["training"], "not_used")
        self.assertFalse(rows["baz"]["zdr"])
        self.assertIn("bar", notes)
        self.assertEqual(notes["bar"]["text"], "training is required for this price.")
        self.assertEqual(rows["bar"]["note_key"], "bar")
        self.assertIsNone(rows["baz"]["note_key"])

    def test_parse_privacy_empty(self):
        self.assertEqual(self.models.parse_privacy(""), ({}, {}))

    # -- bench_info ---------------------------------------------------------

    def test_bench_info_cooldown_expiry(self):
        now = dt.datetime(2026, 10, 11, 12, 0, tzinfo=dt.timezone.utc)
        future = (now + dt.timedelta(hours=2)).isoformat()
        past = (now - dt.timedelta(hours=2)).isoformat()
        benched_active = {"pool_status": "exhausted", "last_error_reset_at": future}
        benched_expired = {"pool_status": "exhausted", "last_error_reset_at": past}
        healthy = {"pool_status": None, "failure_reason": None}
        self.assertEqual(self.usage.bench_info(benched_active, now), (True, dt.datetime.fromisoformat(future)))
        self.assertEqual(self.usage.bench_info(benched_expired, now), (False, dt.datetime.fromisoformat(past)))
        self.assertEqual(self.usage.bench_info(healthy, now), (False, None))
        self.assertEqual(self.usage.bench_info({"failure_reason": "quota"}, now), (True, None))

    # -- window_start -------------------------------------------------------

    def test_window_start_month_edge_and_simple_windows(self):
        resets = dt.datetime(2026, 3, 31, 6, 0, tzinfo=dt.timezone.utc)
        self.assertEqual(
            self.usage.window_start(resets, "monthly"),
            resets - dt.timedelta(days=30),
        )
        self.assertEqual(self.usage.window_start(resets, "rolling"), resets - dt.timedelta(hours=5))
        self.assertEqual(self.usage.window_start(resets, "weekly"), resets - dt.timedelta(days=7))

    def test_window_start_month_normal(self):
        resets = dt.datetime(2026, 4, 15, 0, 0, tzinfo=dt.timezone.utc)
        self.assertEqual(self.usage.window_start(resets, "monthly"), dt.datetime(2026, 3, 15, tzinfo=dt.timezone.utc))

    # -- entry_for / rates_of ----------------------------------------------

    def test_entry_for_exact_and_prefix_ambiguity(self):
        cache = {
            "opencode-go": {
                "models": {
                    "gpt-4o": {"cost": {"input": 1}},
                    "deepseek-chat": {"cost": {"input": 2}},
                    "deepseek-chat-v3": {"cost": {"input": 3}},
                }
            }
        }
        self.assertEqual(self.price.entry_for(cache, "opencode-go", "gpt-4o")["cost"]["input"], 1)
        hit = self.price.entry_for(cache, "opencode-go", "deepseek-chat-v3-0324")
        self.assertEqual(hit["cost"]["input"], 3)
        self.assertEqual(self.price.entry_for(cache, "opencode-go", "DEEPSEEK-CHAT-V3")["cost"]["input"], 3)
        boundary_cache = {"opencode-go": {"models": {"gpt-4": {"cost": {"input": 4}}}}}
        self.assertIsNone(self.price.entry_for(boundary_cache, "opencode-go", "gpt-4o-mini"))
        self.assertEqual(self.price.entry_for(cache, "opencode-go", "gpt")["cost"]["input"], 1)
        self.assertIsNone(self.price.entry_for(cache, "opencode-go", "nope"))
        self.assertIsNone(self.price.entry_for(cache, "missing-provider", "gpt-4o"))

    def test_rates_of_aliases(self):
        hit = {"cost": {"input_tokens": 1.5, "output": 2.5, "input_cache_read": 0.1}}
        rates = self.price.rates_of(hit)
        self.assertEqual(rates["input"], 1.5)
        self.assertEqual(rates["output"], 2.5)
        self.assertEqual(rates["cache_read"], 0.1)

    # -- gateway_key benched ranking ---------------------------------------

    def test_gateway_key_prefers_unbenched_then_env(self):
        auth = self.home / "auth.json"
        auth.write_text(json.dumps({
            "credential_pool": {
                "opencode-go": [
                    {"access_token": "benchA", "priority": 0, "last_status": "exhausted"},
                    {"access_token": "liveB", "priority": 1, "last_status": "ok"},
                ]
            }
        }), encoding="utf-8")
        self.assertEqual(self.models.gateway_key(), "liveB")
        auth.write_text(json.dumps({
            "credential_pool": {
                "opencode-go": [
                    {"access_token": "benchA", "priority": 0, "last_status": "exhausted"},
                    {"access_token": "benchC", "priority": 1, "last_status": "invalid"},
                ]
            }
        }), encoding="utf-8")
        self.assertEqual(self.models.gateway_key(), "benchA")

    def test_gateway_key_falls_back_to_env(self):
        (self.home / "auth.json").unlink(missing_ok=True)
        env = self.home / ".env"
        env.write_text("OPENCODE_GO_API_KEY=env-key\n", encoding="utf-8")
        self.assertEqual(self.models.gateway_key(), "env-key")

    # -- all-benched fallback picks index 0 (Fo finding) --------------------

    def test_all_benched_keys_mark_first_key_active(self):
        rows = [
            dict(index=0, label="First", priority=0, source="manual",
                 pool_status="exhausted", key="secret-first-000"),
            dict(index=1, label="Second", priority=1, source="manual",
                 pool_status="exhausted", key="secret-second-111"),
            dict(index=2, label="Third", priority=2, source="manual",
                 pool_status="rate_limited", key="secret-third-222"),
        ]

        def fake_urlopen(request, timeout):
            auth = request.get_header("Authorization")
            pct = 10 if "first" in auth else (20 if "second" in auth else 30)
            return io.BytesIO(json.dumps({"usage": {"rolling": {"percent": pct}}}).encode())

        with patch.object(self.usage, "collect_entries", return_value=rows), \
             patch.object(self.usage, "heartbeat"), \
             patch.object(self.usage.urllib.request, "urlopen", side_effect=fake_urlopen):
            result = self.usage.get_usage_snapshot()

        self.assertTrue(result["ok"])
        keys = result["keys"]
        self.assertEqual([k["active"] for k in keys], [True, False, False])
        self.assertTrue(all(k["benched"] for k in keys))
        self.assertEqual(result["windows"]["rolling"]["used_percent"], 10.0)
        # No secret material may appear anywhere in the serialized snapshot.
        raw = json.dumps(result)
        for secret in ("secret-first-000", "secret-second-111", "secret-third-222"):
            self.assertNotIn(secret, raw)

    def test_usage_probes_overlap_and_preserve_pool_order(self):
        rows = [
            dict(index=i, label="Synthetic %d" % i, priority=i, source="manual",
                 pool_status="exhausted" if i == 0 else None, key="test-%d" % i if i != 2 else "")
            for i in range(6)
        ]
        first_wave = Barrier(3)
        later_request = Event()
        lock = Lock()
        requests = []
        in_flight = peak = 0

        def urlopen(request, timeout):
            nonlocal in_flight, peak
            auth = request.get_header("Authorization")
            index = int(auth.rsplit("-", 1)[1])
            with lock:
                requests.append((auth, request.full_url, timeout))
                in_flight += 1
                peak = max(peak, in_flight)
            try:
                if index in (0, 1, 3):
                    first_wave.wait(timeout=3)
                if index == 0 and not later_request.wait(timeout=3):
                    raise TimeoutError("never scheduled a later request")
                if index == 1:
                    raise urllib.error.HTTPError(request.full_url, 401, "Unauthorized", {}, None)
                if index == 3:
                    raise TimeoutError("synthetic slow request")
                if index == 5:
                    later_request.set()
                return io.BytesIO(json.dumps({"usage": {"rolling": {"percent": index + 1}}}).encode())
            finally:
                with lock:
                    in_flight -= 1

        with patch.object(self.usage, "collect_entries", return_value=rows), \
             patch.object(self.usage, "heartbeat"), \
             patch.object(self.usage.urllib.request, "urlopen", side_effect=urlopen):
            result = self.usage.get_usage_snapshot()

        self.assertEqual(peak, 3)
        indexes = [0, 1, 3, 4, 5]
        self.assertCountEqual(requests, [
            ("Bearer test-%d" % i, self.usage.USAGE_URL, self.usage.TIMEOUT) for i in indexes
        ])
        self.assertTrue(result["ok"])
        self.assertEqual([row["index"] for row in result["skipped_keys"]], [2])
        keys = result["keys"]
        self.assertEqual([key["index"] for key in keys], indexes)
        self.assertEqual([key["ordinal"] for key in keys], [1, 2, 3, 4, 5])
        self.assertTrue(keys[0]["benched"])
        self.assertEqual([key["index"] for key in keys if key["active"]], [1])
        self.assertEqual((keys[1]["ok"], keys[1]["error"], keys[1]["status"]),
                         (False, "API key rejected", 401))
        self.assertEqual((keys[2]["ok"], keys[2]["error"]), (False, "timed out"))
        self.assertEqual([key["ok"] for key in keys], [True, False, False, True, True])
        self.assertEqual(result["windows"], keys[0]["windows"])

    def test_usage_probe_errors_hide_raw_exception_text(self):
        rows = [dict(index=0, label="Synthetic", priority=0, source="manual",
                     pool_status=None, key="test-key")]

        def explode(request, timeout):
            raise RuntimeError("internal detail upstream:443")

        with patch.object(self.usage, "collect_entries", return_value=rows), \
             patch.object(self.usage, "heartbeat"), \
             patch.object(self.usage.urllib.request, "urlopen", side_effect=explode):
            result = self.usage.get_usage_snapshot()
        self.assertFalse(result["keys"][0]["ok"])
        self.assertEqual(result["keys"][0]["error"], "network error")
        raw = json.dumps(result)
        self.assertNotIn("RuntimeError", raw)
        self.assertNotIn("internal detail", raw)

        def slow(request, timeout):
            raise TimeoutError("dial tcp upstream:443: i/o timeout")

        with patch.object(self.usage, "collect_entries", return_value=rows), \
             patch.object(self.usage, "heartbeat"), \
             patch.object(self.usage.urllib.request, "urlopen", side_effect=slow):
            result = self.usage.get_usage_snapshot()
        self.assertEqual(result["keys"][0]["error"], "timed out")
        self.assertNotIn("dial tcp", json.dumps(result))

    # -- announcement expiry ----------------------------------------------

    def test_announcement_expiry(self):
        today = dt.date.today()
        for item in self.models.ANNOUNCEMENTS:
            ends = item.get("ends")
            got = self.models.announcement_for(item["match"])
            if ends and dt.date.fromisoformat(str(ends)) < today:
                self.assertIsNone(got)
            else:
                self.assertIsNotNone(got)
        self.assertIsNotNone(self.models.announcement_for("omen-alpha"))
        self.assertIsNone(self.models.announcement_for("does-not-exist"))

    # -- models endpoint ----------------------------------------------------

    ENDPOINT_ITEM = {
        "id": "foo-1.5",
        "name": "Foo 1.5",
        "release_date": "2026-05-01",
        "limit": {"context": 1000000, "output": 64000},
        "cost": {
            "text": {
                "input": {"price": 0.4, "cache": {"read": 0.04, "write": {"30m": 0.5, "12h": 1}},
                          "overrides": [{"when": {"context": {"gt": 256000}}, "price": 1.2, "cache": {"read": 0.12}}]},
                "output": {"price": 1.6, "overrides": [{"when": {"context": {"gt": 256000}}, "price": 4.8}]},
            },
            "multipliers": [{"when": {"utc_days": {"in": ["mon", "fri"]},
                                      "any": [{"all": [{"utc_hours": {"gte": "01:00"}}, {"utc_hours": {"lt": "04:00"}}]}]},
                             "factor": 2}],
        },
        "go": {"monthly_usage": {"go": 60, "go-plus": 180, "go-teams": 65},
               "training": False, "zdr": True, "limited_regions": False},
    }

    def test_endpoint_entry_reads_prices_caps_and_privacy(self):
        entry = self.models.endpoint_entry(self.ENDPOINT_ITEM)
        self.assertEqual((entry["input"], entry["output"], entry["cache_read"]), (0.4, 1.6, 0.04))
        self.assertEqual(entry["cache_write"], 0.5)
        self.assertEqual(entry["context"], 1000000)
        self.assertEqual(entry["released"], "2026-05-01")
        self.assertEqual(entry["monthly_usage"], {"go": 60, "go-plus": 180, "go-teams": 65})
        self.assertIs(entry["zdr"], True)
        self.assertIs(entry["training"], False)
        self.assertEqual([tier["label"] for tier in entry["tiers"]], ["> 256K tokens", "peak hours (2x)"])
        self.assertEqual((entry["tiers"][0]["input"], entry["tiers"][0]["output"]), (1.2, 4.8))
        self.assertEqual((entry["tiers"][1]["input"], entry["tiers"][1]["output"]), (0.8, 3.2))

    def test_endpoint_entry_free_model_has_no_cap(self):
        entry = self.models.endpoint_entry({
            "id": "free-x", "name": "Free X",
            "cost": {"text": {"input": {"price": 0, "cache": {"read": 0}}, "output": {"price": 0}}},
            "go": {"monthly_usage": None, "training": True, "zdr": False},
        })
        self.assertEqual((entry["input"], entry["output"]), (0.0, 0.0))
        self.assertIsNone(entry["monthly_usage"])
        self.assertEqual(entry["tiers"], [])

    def test_build_model_prefers_endpoint_over_catalog(self):
        endpoint = {"foo-1.5": self.models.endpoint_entry(self.ENDPOINT_ITEM)}
        catalog = {"foo-1.5": {"name": "Foo", "input": 9.0, "output": 9.0, "cache_read": 9.0, "context": 1}}
        privacy = {"foo-1-5": {"training": None, "retention": "0 days", "zdr": True, "note_key": "foo"}}
        record = self.models.build_model("foo-1.5", {}, catalog, privacy, {}, {}, endpoint)
        self.assertEqual((record["input"], record["output"], record["cache_read"]), (0.4, 1.6, 0.04))
        self.assertEqual(record["price_source"], "api")
        self.assertEqual(record["monthly_usd"], 60)
        self.assertEqual(record["monthly_by_plan"], {"go": 60, "go-plus": 180, "go-teams": 65})
        self.assertEqual(record["cap_source"], "api")
        self.assertEqual(record["price_check"], "differs")
        self.assertEqual(record["released"], "2026-05-01")
        self.assertEqual(record["privacy"], {"training": "not_used", "retention": "0 days", "zdr": True, "note_key": "foo"})

    def test_build_model_privacy_from_endpoint_alone(self):
        item = dict(self.ENDPOINT_ITEM, id="bar", name="Bar", go={"monthly_usage": None, "training": True, "zdr": False})
        record = self.models.build_model("bar", {}, {}, {}, {}, {}, {"bar": self.models.endpoint_entry(item)})
        self.assertEqual(record["privacy"], {"training": "used", "retention": "Not ZDR", "zdr": False, "note_key": None})
        self.assertIsNone(record["monthly_usd"])

    def test_announced_cap_never_overrides_a_published_one(self):
        item = dict(self.ENDPOINT_ITEM, id="omen-alpha", name="Omen Alpha")
        record = self.models.build_model("omen-alpha", {}, {}, {}, {}, {}, {"omen-alpha": self.models.endpoint_entry(item)})
        self.assertEqual(record["monthly_usd"], 60)
        self.assertEqual(record["cap_source"], "api")

    def test_api_models_reads_the_public_list_without_a_key(self):
        payload = json.dumps({"object": "list", "data": [self.ENDPOINT_ITEM]}).encode()
        seen = []

        def fake_get(url, headers=None, timeout=None):
            seen.append((url, dict(headers or {})))
            return payload, None

        with patch.object(self.models, "http_get", side_effect=fake_get), \
             patch.object(self.models, "gateway_key", return_value=""):
            entries, base, error, authed = self.models.api_models()
        self.assertIsNone(error)
        self.assertFalse(authed)
        self.assertEqual(list(entries), ["foo-1.5"])
        self.assertEqual(seen[0][0], self.models.DEFAULT_GO_BASE + "/models")
        self.assertNotIn("Authorization", seen[0][1])

    def test_parse_privacy_retention_only_table(self):
        markdown = (
            "| Model | Data retention |\n"
            "| --- | --- |\n"
            "| Bar 2 | 30 days |\n"
            "| Baz | 0 days\\* |\n"
        )
        rows, _ = self.models.parse_privacy(markdown)
        self.assertEqual(rows["bar-2"]["retention"], "30 days")
        self.assertFalse(rows["bar-2"]["zdr"])
        self.assertIsNone(rows["bar-2"]["training"])
        self.assertTrue(rows["baz"]["zdr"])

    def test_plan_info_reads_the_usage_limit_sentences(self):
        markdown = (
            "| **Go** | **$10/month** | x |\n\n"
            "- The **5-hour limit** is 20% of your monthly allowance. The window starts later.\n"
            "- The **weekly limit** is 50% of your monthly allowance. It resets on Monday.\n"
        )
        plan = self.models.plan_info(markdown)
        self.assertEqual(plan["price_usd_month"], 10)
        self.assertEqual(plan["five_hour_share"], 0.2)
        self.assertEqual(plan["weekly_share"], 0.5)

    def test_endpoint_entry_applies_a_scheduled_change_once_it_starts(self):
        item = dict(self.ENDPOINT_ITEM, cost=dict(self.ENDPOINT_ITEM["cost"], multipliers=[
            {"when": {"date": {"gte": "2026-12-01"}}, "factor": 2},
        ]))
        before = self.models.endpoint_entry(item, today=dt.date(2026, 11, 30))
        self.assertEqual((before["input"], before["output"]), (0.4, 1.6))
        self.assertEqual([t["label"] for t in before["tiers"]], ["> 256K tokens", "from 2026-12-01 (2x)"])
        after = self.models.endpoint_entry(item, today=dt.date(2026, 12, 1))
        self.assertEqual((after["input"], after["output"], after["cache_read"]), (0.8, 3.2, 0.08))
        self.assertEqual([t["label"] for t in after["tiers"]], ["> 256K tokens"])
        self.assertEqual((after["tiers"][0]["input"], after["tiers"][0]["output"]), (2.4, 9.6))

    def test_id_only_model_list_keeps_catalog_prices(self):
        endpoint = {"foo-1.5": self.models.endpoint_entry({"id": "foo-1.5"})}
        catalog = {"foo-1.5": {"name": "Foo", "input": 0.5, "output": 2.0, "cache_read": 0.05, "context": 1}}
        record = self.models.build_model("foo-1.5", {}, catalog, {}, {}, {}, endpoint)
        self.assertEqual((record["input"], record["output"], record["cache_read"]), (0.5, 2.0, 0.05))
        self.assertEqual(record["price_source"], "catalog")
        self.assertIsNone(record["monthly_usd"])

    # -- review: bounded aware model requests ------------------------------

    def test_models_sources_fetched_concurrently(self):
        barrier = Barrier(3)
        endpoint_payload = json.dumps({"object": "list", "data": [self.ENDPOINT_ITEM]}).encode()
        catalog_payload = json.dumps({
            "opencode-go": {"models": {"foo-1.5": {"name": "Foo", "cost": {"input": 0.5, "output": 2.0}}}}
        }).encode()
        docs_markdown = "| **Go** | **$10/month** | x |\n"

        def fake_http_get(url, headers=None, timeout=None):
            barrier.wait(timeout=2)
            if url.endswith("/models"):
                return endpoint_payload, None
            if "api.json" in url:
                return catalog_payload, '"etag"'
            return docs_markdown, None

        with patch.object(self.models, "http_get", side_effect=fake_http_get), \
             patch.object(self.models, "gateway_key", return_value=""):
            started = time.monotonic()
            payload = self.models.get_models_payload()
            elapsed = time.monotonic() - started
        self.assertTrue(payload["ok"])
        self.assertFalse(payload["stale"])
        self.assertLess(elapsed, 1.5)

    def test_models_slow_source_keeps_table(self):
        catalog = {"demo-model": {"name": "Demo", "input": 0.5, "output": 2.0, "cache_read": 0.05, "context": 1}}

        def slow_api():
            time.sleep(0.35)
            raise RuntimeError("slow api")

        with patch.object(self.models, "api_models", side_effect=slow_api), \
             patch.object(self.models, "fetch_docs", return_value=""), \
             patch.object(self.models, "fetch_catalog", return_value=(catalog, 0.0, None)), \
             patch.object(self.models, "MODELS_BUDGET_S", 0.05):
            started = time.monotonic()
            payload = self.models.get_models_payload()
            elapsed = time.monotonic() - started
        self.assertTrue(payload["ok"])
        self.assertEqual([m["id"] for m in payload["models"]], ["demo-model"])
        self.assertLess(elapsed, 0.3)

    def test_models_stale_cache_served_when_sources_timeout(self):
        cache_path = self.models.payload_cache_path()
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps({
            "ok": True, "stale": False, "models": [{"id": "cached-model", "name": "Cached"}],
        }), encoding="utf-8")

        def slow(*_args, **_kwargs):
            time.sleep(0.35)
            raise RuntimeError("slow")

        with patch.object(self.models, "api_models", side_effect=slow), \
             patch.object(self.models, "fetch_docs", side_effect=slow), \
             patch.object(self.models, "fetch_catalog", side_effect=slow), \
             patch.object(self.models, "MODELS_BUDGET_S", 0.05):
            started = time.monotonic()
            payload = self.models.get_models_payload()
            elapsed = time.monotonic() - started
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["stale"])
        self.assertEqual(payload["models"][0]["id"], "cached-model")
        self.assertLess(elapsed, 0.3)

    def test_models_to_source_budgets_bounded(self):
        self.assertLessEqual(self.models.MODELS_BUDGET_S, 20.0)
        self.assertLessEqual(self.models.HTTP_TIMEOUT * 2, self.models.MODELS_BUDGET_S)
        self.assertLess(self.models.CATALOG_TIMEOUT, self.models.MODELS_BUDGET_S)
        self.assertLess(self.models.MODELS_BUDGET_S, 25.0)

    def test_usage_budget_and_stale_cache(self):
        self.assertLess(self.usage.PROBE_BUDGET_S, 25.0)
        self.assertLessEqual(self.usage.TIMEOUT * 2, self.usage.PROBE_BUDGET_S)
        self.assertLessEqual(self.usage.MAX_CONCURRENT_PROBES, 5)
        cache_path = self.usage.usage_cache_path()
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps({
            "ok": True,
            "stale": False,
            "keys": [{"index": 0, "ordinal": 1, "label": "Key 1", "windows": {"rolling": {"used_percent": 25.0}}}],
            "works": {},
            "windows": {"rolling": {"used_percent": 25.0}},
        }), encoding="utf-8")

        rows = [dict(index=0, label="Synthetic", priority=0, source="manual", pool_status=None, key="test-key")]
        with patch.object(self.usage, "collect_entries", return_value=rows), \
             patch.object(self.usage, "heartbeat"), \
             patch.object(self.usage.urllib.request, "urlopen", side_effect=TimeoutError("slow")):
            result = self.usage.get_usage_snapshot()
        self.assertTrue(result["ok"])
        self.assertTrue(result["stale"])
        self.assertEqual(result["windows"]["rolling"]["used_percent"], 25.0)

    def test_price_lookup_read_error_hides_filesystem_path(self):
        (self.home / "models_dev_cache.json").mkdir()
        result = self.price.lookup_price("synthetic-model", "opencode-go")
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "cannot read registry cache")
        self.assertNotIn(str(self.home), result["error"])

    def test_shared_bench_rule_marks_rate_limited_and_dead(self):
        now = dt.datetime(2026, 10, 11, 12, 0, tzinfo=dt.timezone.utc)
        self.assertTrue(self.usage.bench_info({"pool_status": "rate_limited"}, now)[0])
        self.assertTrue(self.usage.bench_info({"pool_status": "dead"}, now)[0])
        self.assertIn("dead", self.usage.BENCHED_STATUSES)
        auth = self.home / "auth.json"
        auth.write_text(json.dumps({
            "credential_pool": {
                "opencode-go": [
                    {"access_token": "rateA", "priority": 0, "last_status": "rate_limited"},
                    {"access_token": "liveB", "priority": 1, "last_status": "ok"},
                ]
            }
        }), encoding="utf-8")
        self.assertEqual(self.models.gateway_key(), "liveB")
        auth.write_text(json.dumps({
            "credential_pool": {
                "opencode-go": [
                    {"access_token": "deadA", "priority": 0, "last_status": "dead"},
                    {"access_token": "liveB", "priority": 1, "last_status": "ok"},
                ]
            }
        }), encoding="utf-8")
        self.assertEqual(self.models.gateway_key(), "liveB")


if __name__ == "__main__":
    unittest.main(verbosity=2)
