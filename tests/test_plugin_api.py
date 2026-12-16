#!/usr/bin/env python3
"""FastAPI TestClient smoke and contract tests for dashboard/plugin_api.py.

Mounts `router` at `/api/plugins/usage-kit` and exercises every route offline
with monkeypatched network/file fixtures. Also verifies the remount-compatible
sibling module naming prefix and that no secret value ever appears in responses.
"""

import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml
from fastapi import FastAPI
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parent.parent
API_PATH = REPO_ROOT / "dashboard" / "plugin_api.py"


def _import_plugin_api(module_name: str = "hermes_dashboard_plugin_usage-kit"):
    for key in list(sys.modules):
        if key == module_name or key.startswith(module_name + "_"):
            sys.modules.pop(key, None)
    spec = importlib.util.spec_from_file_location(module_name, API_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


class PluginApiRouteTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.home = Path(self._tmp.name)
        self._env = patch.dict(os.environ, {"HERMES_HOME": str(self.home)})
        self._env.start()
        self.api = _import_plugin_api()
        self.app = FastAPI()
        self.app.include_router(self.api.router, prefix="/api/plugins/usage-kit")
        self.client = TestClient(self.app)

    def tearDown(self):
        self._env.stop()
        self._tmp.cleanup()

    def test_sibling_modules_use_remount_prefix(self):
        for stem in ("opencode_go_usage", "opencode_go_models", "model_price_lookup"):
            name = f"hermes_dashboard_plugin_usage-kit_{stem}"
            self.assertIn(name, sys.modules)
            origin = Path(sys.modules[name].__file__).resolve()
            self.assertTrue(origin.is_relative_to((REPO_ROOT / "dashboard").resolve()))
        self.assertIn("hermes_dashboard_plugin_usage-kit_credential_bench", sys.modules)
        self.assertIs(self.api.opencode_go_usage.bench_info, self.api.opencode_go_models.bench_info)

    def test_sibling_import_failure_is_not_cached(self):
        with tempfile.TemporaryDirectory() as tmp:
            broken = Path(tmp) / "broken_sibling.py"
            broken.write_text("raise RuntimeError('broken import')\n", encoding="utf-8")
            old_dir = self.api._DASHBOARD_DIR
            mod_name = f"{self.api._MOD_PREFIX}_broken_sibling"
            sys.modules.pop(mod_name, None)
            try:
                self.api._DASHBOARD_DIR = Path(tmp)
                with self.assertRaises(RuntimeError):
                    self.api._load_sibling("broken_sibling")
                self.assertNotIn(mod_name, sys.modules)
                broken.write_text("VALUE = 42\n", encoding="utf-8")
                module = self.api._load_sibling("broken_sibling")
                self.assertEqual(module.VALUE, 42)
            finally:
                self.api._DASHBOARD_DIR = old_dir
                sys.modules.pop(mod_name, None)

    def test_price_read_error_hides_filesystem_path(self):
        (self.home / "models_dev_cache.json").mkdir()
        r = self.client.get("/api/plugins/usage-kit/price", params={"model": "x", "provider": "y"})
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertFalse(data["ok"])
        self.assertEqual(data["error"], "cannot read registry cache")
        self.assertNotIn(str(self.home), r.text)

    def test_route_exceptions_hide_details(self):
        secret_path = "/tmp/private/secret/path"
        with patch.object(self.api.opencode_go_usage, "get_usage_snapshot", side_effect=OSError(secret_path)):
            r = self.client.get("/api/plugins/usage-kit/opencode/usage")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["ok"])
        self.assertEqual(r.json()["error"], "could not read local data")
        self.assertNotIn(secret_path, r.text)

    def test_meta_reports_manifest_version_and_key_presence(self):
        manifest = yaml.safe_load((REPO_ROOT / "plugin.yaml").read_text(encoding="utf-8"))
        expected_version = str(manifest["version"])

        # No key configured -> opencode_go_key_present is False.
        with patch.dict(os.environ, {"OPENCODE_GO_API_KEY": ""}, clear=False):
            r = self.client.get("/api/plugins/usage-kit/meta")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["name"], "usage-kit")
        self.assertEqual(body["version"], expected_version)
        self.assertFalse(body["features"]["opencode_go_key_present"])
        self.assertEqual(body["features"]["opencode_go_key_count"], 0)

        # Configure a key in .env -> opencode_go_key_present is True, secret never returned.
        secret = "synthetic-go-" + "key-1"
        (self.home / ".env").write_text(f"OPENCODE_GO_API_KEY={secret}\n", encoding="utf-8")
        with patch.dict(os.environ, {"OPENCODE_GO_API_KEY": ""}, clear=False):
            r2 = self.client.get("/api/plugins/usage-kit/meta")
        self.assertEqual(r2.status_code, 200)
        body2 = r2.json()
        self.assertTrue(body2["features"]["opencode_go_key_present"])
        self.assertEqual(body2["features"]["opencode_go_key_count"], 1)
        self.assertNotIn(secret, r2.text)

    def test_opencode_usage_route_with_fixture(self):
        secret = "synthetic-go-" + "key-2"
        (self.home / ".env").write_text(f"OPENCODE_GO_API_KEY={secret}\n", encoding="utf-8")
        fixture = {
            "usage": {
                "rolling": {"percent": 22.5, "resetsAt": "2030-01-01T05:00:00Z", "status": "ok"},
                "weekly": {"percent": 40.0, "resetsAt": "2030-01-07T00:00:00Z", "status": "ok"},
                "monthly": {"percent": 15.0, "resetsAt": "2030-02-01T00:00:00Z", "status": "ok"},
            }
        }

        def fake_urlopen(request, timeout):
            self.assertEqual(request.get_header("Authorization"), f"Bearer {secret}")
            return io.BytesIO(json.dumps(fixture).encode())

        with patch.dict(os.environ, {"OPENCODE_GO_API_KEY": ""}, clear=False), \
             patch.object(self.api.opencode_go_usage.urllib.request, "urlopen", side_effect=fake_urlopen), \
             patch.object(self.api.opencode_go_usage, "heartbeat"):
            r = self.client.get("/api/plugins/usage-kit/opencode/usage")

        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["usable_keys"], 1)
        self.assertEqual(data["windows"]["rolling"]["used_percent"], 22.5)
        self.assertEqual(data["windows"]["weekly"]["used_percent"], 40.0)
        self.assertEqual(data["windows"]["monthly"]["used_percent"], 15.0)
        self.assertNotIn(secret, r.text)

    def test_opencode_models_route_with_fixture(self):
        endpoint_payload = json.dumps({
            "object": "list",
            "data": [{
                "id": "demo-model",
                "name": "Demo Model",
                "release_date": "2026-08-01",
                "limit": {"context": 200000},
                "cost": {"text": {"input": {"price": 0.5, "cache": {"read": 0.05}}, "output": {"price": 1.5}}},
                "go": {"monthly_usage": {"go": 60}, "training": False, "zdr": True},
            }],
        }).encode()
        catalog_payload = json.dumps({
            "opencode-go": {
                "models": {"demo-model": {"name": "Demo Model", "cost": {"input": 0.5, "output": 1.5, "cache_read": 0.05}}}
            }
        }).encode()
        docs_markdown = "| **Go** | **$10/month** | x |\n- The **5-hour limit** is 20% of your monthly allowance.\n".encode()

        def fake_http_get(url, headers=None, timeout=None):
            if url.endswith("/models"):
                return endpoint_payload, None
            if "api.json" in url:
                return catalog_payload, '"etag-1"'
            return docs_markdown, None

        with patch.object(self.api.opencode_go_models, "http_get", side_effect=fake_http_get), \
             patch.object(self.api.opencode_go_models, "gateway_key", return_value=""):
            r = self.client.get("/api/plugins/usage-kit/opencode/models")

        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ok"])
        self.assertEqual(len(data["models"]), 1)
        self.assertEqual(data["models"][0]["id"], "demo-model")
        self.assertEqual(data["models"][0]["monthly_usd"], 60.0)
        self.assertTrue(data["models"][0]["privacy"]["zdr"])

    def test_price_route_with_fixture(self):
        cache = {
            "opencode-go": {
                "models": {
                    "deepseek-v4": {
                        "release_date": "2026-06-15",
                        "cost": {"input": 0.3, "output": 1.2, "cache_read": 0.03},
                    }
                }
            }
        }
        (self.home / "models_dev_cache.json").write_text(json.dumps(cache), encoding="utf-8")

        r = self.client.get("/api/plugins/usage-kit/price", params={"model": "deepseek-v4", "provider": "opencode-go"})
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["provider"], "opencode-go")
        self.assertEqual(data["released"], "2026-06-15")
        self.assertEqual(data["input"], 0.3)
        self.assertEqual(data["output"], 1.2)
        self.assertEqual(data["cache_read"], 0.03)

        r_miss = self.client.get("/api/plugins/usage-kit/price", params={"model": "no-such-model", "provider": "opencode-go"})
        self.assertEqual(r_miss.status_code, 200)
        self.assertFalse(r_miss.json()["ok"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
