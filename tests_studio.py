import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from werkzeug.datastructures import MultiDict

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT))
from flask import Flask
from studio import parse_statement, register_authoring
from types import SimpleNamespace

atlas = SimpleNamespace(
    BASE_DIR=None, app=Flask(__name__), obsidian_uri=lambda path: "obsidian://open"
)
atlas.app.secret_key = "test-only"
register_authoring(atlas.app, vars(atlas))


class AuthoringTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.patch = patch.object(atlas, "BASE_DIR", self.base)
        self.patch.start()
        self.client = atlas.app.test_client()
        self.assertEqual(self.client.get("/learn/authoring").status_code, 200)
        with self.client.session_transaction() as session:
            self.csrf = session["atlas_authoring_csrf"]

    def tearDown(self):
        self.patch.stop()
        self.temp.cleanup()

    def create(self):
        form = MultiDict(
            [
                ("csrf", self.csrf),
                ("title", "测试 / 题目"),
                ("background", "背景"),
                ("description", "求 $a+b$\n\n- 测试"),
                ("input", "两个数"),
                ("output", "和"),
                ("sample_input", "1 2\n"),
                ("sample_output", "3\n"),
                ("sample_input", "```\n4"),
                ("sample_output", "  4"),
                ("hint", "范围"),
            ]
        )
        result = self.client.post("/learn/authoring/save", data=form)
        self.assertEqual(result.status_code, 302)
        (path,) = (self.base / "authored-problems").iterdir()
        return result.location, path

    def test_english_round_trip(self):
        form = dict(csrf=self.csrf, lang="en", title="题目", description="输入格式",
                    sample_input="1", sample_output="2")
        preview = self.client.post("/learn/authoring/preview", data=form)
        self.assertIn(b"## Sample #1", preview.data)
        self.assertEqual(self.client.post("/learn/authoring/save", data=form).status_code, 302)
        path, = (self.base / "authored-problems").iterdir()
        md = (path / "problem.md").read_text("utf8")
        self.assertIn("## Input format", md)
        self.assertEqual(parse_statement(md)["description"], "输入格式")

    def test_spanish_round_trip(self):
        form = dict(csrf=self.csrf, lang="es", title="题目", description="输入格式",
                    sample_input="1", sample_output="2")
        preview = self.client.post("/learn/authoring/preview", data=form)
        self.assertIn(b"## Ejemplo #1", preview.data)
        self.assertEqual(self.client.post("/learn/authoring/save", data=form).status_code, 302)
        path, = (self.base / "authored-problems").iterdir()
        md = (path / "problem.md").read_text("utf8")
        self.assertIn("## Formato de entrada", md)
        self.assertEqual(parse_statement(md)["description"], "输入格式")

    def test_create_reopen_edit_solution_download(self):
        url, path = self.create()
        statement = path / "problem.md"
        draft = parse_statement(statement.read_text(encoding="utf-8"))
        self.assertEqual(draft["title"], "测试 / 题目")
        self.assertEqual(
            draft["samples"],
            [{"input": "1 2\n", "output": "3\n"}, {"input": "```\n4", "output": "  4"}],
        )
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertIn("求 $a+b$".encode(), response.data)
        with self.client.get(url + "/download/problem") as downloaded:
            self.assertEqual(downloaded.data, statement.read_bytes())
        self.assertEqual(
            self.client.post(
                url + "/solution",
                data={
                    "csrf": self.csrf,
                    "revision": "",
                    "solution": "## 思路\n计算和。",
                },
            ).status_code,
            302,
        )
        solution = path / "solution.md"
        self.assertEqual(solution.read_text(encoding="utf-8"), "## 思路\n计算和。")
        with self.client.get(url + "/download/solution") as downloaded:
            self.assertEqual(downloaded.data, solution.read_bytes())
        import hashlib

        rev = hashlib.sha256(statement.read_bytes()).hexdigest()
        result = self.client.post(
            "/learn/authoring/save",
            data={
                "csrf": self.csrf,
                "key": path.name,
                "revision": rev,
                "title": "新标题",
                "description": "更新",
            },
        )
        self.assertEqual(result.status_code, 302)
        self.assertEqual(
            parse_statement(statement.read_text(encoding="utf-8"))["title"], "新标题"
        )
        self.assertEqual(solution.read_text(encoding="utf-8"), "## 思路\n计算和。")
        self.assertEqual(
            self.client.post(
                "/learn/authoring/save",
                data={
                    "csrf": self.csrf,
                    "key": path.name,
                    "revision": rev,
                    "title": "过期",
                },
            ).status_code,
            409,
        )
        self.assertEqual(
            parse_statement(statement.read_text(encoding="utf-8"))["title"], "新标题"
        )

    def test_reject_invalid(self):
        self.assertEqual(
            self.client.post(
                "/learn/authoring/save", data={"title": "无 token"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/learn/authoring/save", data={"csrf": self.csrf, "title": ""}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                "/learn/authoring", headers={"Host": "example.org"}
            ).status_code,
            403,
        )
        self.assertEqual(self.client.get("/learn/authoring/invalid").status_code, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
