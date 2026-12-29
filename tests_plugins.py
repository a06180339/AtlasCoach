import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from flask import Flask

from plugins import ROUTE, enabled, register


EXAMPLE = Path(__file__).with_name("example.atlas-plugin.json")


class PluginTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.state = Path(temp.name)
        app = Flask(__name__)
        register(app, self.state)
        self.client = app.test_client()
        self.manifest = json.loads(EXAMPLE.read_text(encoding="utf-8"))
        self.pid = self.manifest["id"]

    def action(self, verb, pid, extra=None):
        return self.client.post(ROUTE, json={"verb": verb, "id": pid, "extra": extra})

    def current(self, pid):
        report = self.client.get(ROUTE).get_json()["plugins"]
        return next((row for row in report if row["id"] == pid), None)

    def test_bundled_lifecycle_and_grants(self):
        result = self.client.get(ROUTE)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        rows = result.get_json()["plugins"]
        self.assertEqual(
            {row["id"] for row in rows},
            {"visualmania", "markdown", "geometry", "graph", "image", "calculator", "coach"},
        )
        self.assertTrue(all(row["official"] and row["installed"] for row in rows))
        self.assertTrue(enabled(self.state, "visualmania", "files:export"))
        self.assertTrue(enabled(self.state, "calculator", "mcp:calculate"))
        self.assertFalse(enabled(self.state, "coach", "ai:send"))
        self.assertEqual(self.action("enable", "coach").status_code, 200)
        self.assertTrue(enabled(self.state, "coach", "ai:send"))
        self.assertFalse(enabled(self.state, "coach", "files:choose"))
        self.assertEqual(self.action("disable", "calculator").status_code, 200)
        self.assertFalse(enabled(self.state, "calculator", "mcp:calculate"))
        self.assertEqual(self.action("uninstall", "calculator").status_code, 200)
        self.assertFalse(self.current("calculator")["installed"])
        self.assertEqual(self.action("install", "calculator").status_code, 200)
        self.assertTrue(self.current("calculator")["installed"])
        self.assertFalse(enabled(self.state, "calculator"))

    def test_text_import_rejects_sensitive_or_executable_manifests(self):
        for update in (
            {"id": "../calculator"},
            {"id": "con"},
            {"id": "calculator"},
            {"id": "atlas-coach"},
            {"permissions": ["ai:send"]},
            {"entry": "addon.py"},
            {"entry": "../../coach.py"},
            {"entry": "https://example.test/plugin"},
            {"entry": "C:\\plugin.py"},
            {"version": "01.2.3"},
            {"version": "1.2"},
            {"apiVersion": True},
            {"author": "Ａｔｌａｓ Ｃｏａｃｈ"},
            {"official": True},
            {"name": {"en": "AI coach", "zh": "测试"}},
            {"tools": ["atlas_calculate"]},
            {"content": "a" * 16001},
            {"content": "\ud800"},
            {"content": "\u202e"},
        ):
            with self.subTest(update=list(update)):
                response = self.action("import", "", {**self.manifest, **update})
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.get_json())
        self.assertIsNone(self.current(self.pid))
        self.assertFalse((self.state / "plugins" / self.pid).exists())
        raw = json.dumps(self.manifest).replace("{", '{"id":"spoof",', 1)
        self.assertEqual(self.action("import", "", raw).status_code, 400)

    def test_plain_text_import_and_atomic_update_with_rollback(self):
        original = {**self.manifest, "content": "<script>alert(1)</script>"}
        self.assertEqual(
            self.action("import", "", json.dumps(original)).status_code, 200
        )
        row = self.current(self.pid)
        self.assertEqual(row["content"], original["content"])
        self.assertTrue(row["installed"])
        self.assertFalse(row["official"])
        self.assertFalse(row["enabled"])
        self.assertEqual(self.action("enable", self.pid).status_code, 200)
        self.assertTrue(enabled(self.state, self.pid, "text:display"))
        self.assertEqual(
            self.action("settings", self.pid, {"note": "自己的笔记"}).status_code, 200
        )
        newer = {
            **self.manifest,
            "version": "1.1.0",
            "permissions": [],
            "content": "new",
        }
        self.assertEqual(self.action("import", "", newer).status_code, 200)
        self.assertEqual(self.current(self.pid)["version"], "1.0.0")
        self.assertEqual(self.current(self.pid)["updateDetails"]["permissions"], [])
        path = self.state / "plugins" / self.pid / "state.json"
        previous = path.read_bytes()
        with patch(
            "plugins.os.replace", side_effect=OSError("test interrupted replacement")
        ):
            response = self.action("update", self.pid)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(path.read_bytes(), previous)
        self.assertEqual(list(path.parent.iterdir()), [path])
        self.assertEqual(self.action("update", self.pid).status_code, 200)
        self.assertEqual(self.current(self.pid)["version"], "1.1.0")
        self.assertFalse(enabled(self.state, self.pid))
        self.assertEqual(self.current(self.pid)["rollback"], "1.0.0")
        self.assertEqual(
            self.action("update", self.pid, {"rollback": True}).status_code, 200
        )
        self.assertEqual(self.current(self.pid)["content"], original["content"])
        self.assertEqual(self.current(self.pid)["settings"], {"note": "自己的笔记"})
        self.assertEqual(self.current(self.pid)["update"], "1.1.0")

    def test_dependency_versions_and_lifecycle_are_checked(self):
        dependent = {**self.manifest, "dependencies": {"calculator": ">=1.0.0"}}
        self.assertEqual(self.action("import", "", dependent).status_code, 200)
        self.assertEqual(self.action("disable", "calculator").status_code, 200)
        self.assertEqual(self.action("enable", self.pid).status_code, 400)
        self.assertEqual(self.action("uninstall", "calculator").status_code, 400)
        self.assertEqual(self.action("enable", "calculator").status_code, 200)
        self.assertEqual(self.action("enable", self.pid).status_code, 200)
        self.assertEqual(self.action("disable", "calculator").status_code, 400)
        newer = {
            **dependent,
            "version": "2.0.0",
            "dependencies": {"calculator": "2.0.0"},
        }
        self.assertEqual(self.action("import", "", newer).status_code, 400)

    def test_cycle_is_rejected(self):
        self.action("import", "", self.manifest)
        second = {
            **self.manifest,
            "id": "second",
            "tools": ["second"],
            "dependencies": {self.pid: ">=1.0.0"},
        }
        self.assertEqual(self.action("import", "", second).status_code, 200)
        cycle = {
            **self.manifest,
            "version": "2.0.0",
            "dependencies": {"second": "1.0.0"},
        }
        self.assertEqual(self.action("import", "", cycle).status_code, 400)

    def test_invalid_or_remote_calls_do_not_grant_permissions(self):
        response = self.client.post(
            ROUTE,
            json={"verb": "enable", "id": "coach"},
            environ_overrides={"REMOTE_ADDR": "198.51.100.10"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(enabled(self.state, "coach", "ai:send"))
        path = self.state / "plugins" / "calculator" / "state.json"
        state = json.loads(path.read_text(encoding="utf-8"))
        state["permissions"].append("ai:send")
        path.write_text(json.dumps(state), encoding="utf-8")
        self.assertFalse(enabled(self.state, "calculator", "ai:send"))
        self.assertFalse(enabled(self.state, "calculator", "mcp:calculate"))
        self.assertIsNone(self.current("calculator"))
        self.assertTrue(self.current("coach")["official"])


if __name__ == "__main__":
    unittest.main()
