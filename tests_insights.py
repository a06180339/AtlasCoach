import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

from flask import Flask

from insights import PREFIX, register


TODAY = datetime.now(timezone.utc)


class InsightsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.atlas = SimpleNamespace(
            BASE_DIR=self.root, DATA_FILE=self.root / "data.json"
        )
        self.write(
            "data.json",
            {
                "nodes": [
                    {"id": "root", "name": "root", "parent": None},
                    {"id": "algo", "name": "算法", "parent": "root"},
                    {
                        "id": "dp",
                        "name": "动态规划",
                        "parent": "algo",
                        "aliases": ["动规"],
                        "topic_id": "dynamic-programming",
                    },
                    {"id": "base", "name": "基础", "parent": "algo"},
                ],
                "knowledge_edges": [
                    {"source": "dp", "target": "base", "type": "prerequisite"}
                ],
                "problems": [
                    {
                        "status": "passed",
                        "pass_time": TODAY.isoformat(),
                        "url": "https://www.luogu.com.cn/problem/CF10A",
                        "node_id": "dp",
                        "solution": "PRIVATE_ATLAS",
                    }
                ],
            },
        )
        catalogue = []
        for source, number, value in [
            ("Codeforces", "10A", 800),
            ("Codeforces", "10B", 900),
            ("Codeforces", "10C", 1000),
            ("Codeforces", "10D", 1200),
            ("Luogu", "P1", 1),
            ("Luogu", "P2", 0),
            ("Luogu", "CF10A", 1),
        ]:
            catalogue.append(
                {
                    "id": source + number,
                    "source": source,
                    "number": number,
                    "difficulty": value,
                    "title": f"练习 {number}",
                    "knowledge_tags": ["动态规划"],
                    "thinking_tags": [],
                    "statement": "PRIVATE_STATEMENT",
                    "editorial": "PRIVATE_EDITORIAL",
                    "url": f"https://codeforces.com/problemset/problem/10/{number[-1]}"
                    if source == "Codeforces"
                    else f"https://www.luogu.com.cn/problem/{number}",
                }
            )
        self.write("problem_bank.json", {"problems": catalogue})
        timestamp = TODAY.timestamp()
        submissions = [
            {
                "id": i,
                "contest_id": 10,
                "index": idx,
                "name": "练习",
                "verdict": verdict,
                "submitted_at": timestamp,
                "tags": ["dp"],
            }
            for i, (idx, verdict) in enumerate(
                [
                    ("A", "WRONG_ANSWER"),
                    ("A", "OK"),
                    ("B", "WRONG_ANSWER"),
                    ("C", "TIME_LIMIT_EXCEEDED"),
                    ("C", "TESTING"),
                ],
                1,
            )
        ]
        self.write(
            "cf.json",
            {
                "handle": "first",
                "submissions": submissions + submissions[:1],
                "solved": [{"contest_id": 10, "index": "A", "solved_at": timestamp}],
            },
        )
        self.write("sync-settings.json", {"handle": "FIRST"})
        app = Flask(__name__)
        app.testing = True
        register(app, self.atlas, self.root)
        self.client = app.test_client()

    def write(self, name, data):
        (self.root / name).write_text(json.dumps(data), encoding="utf-8")

    def get(self, route, **kwargs):
        return self.client.get(PREFIX + route, **kwargs)

    def test_dashboard_distinguishes_submissions_pass_records_and_gaps(self):
        result = self.get("/dashboard")
        body = result.get_json()
        self.assertEqual(
            body["summary"],
            {"attempted": 3, "solved": 1, "submissions": 4, "bank_size": 7},
        )
        self.assertEqual(body["weekly"]["solved"], 1)
        self.assertEqual(len(body["weekly"]["daily"]), 7)
        self.assertEqual(body["quality"]["score"], 30)
        self.assertEqual(body["weaknesses"][0]["unresolved"], 2)
        self.assertEqual(body["weaknesses"][0]["attempted"], 3)
        self.assertEqual(body["coverage"]["luogu_atlas_passes"], 1)
        self.assertFalse(body["coverage"]["luogu_submissions_available"])
        by_source = {item["source"]: item for item in body["by_source"]}
        self.assertEqual(
            by_source["Luogu"]["total"],
            {
                "attempted": None,
                "solved": 1,
                "submissions": None,
                "failed_submissions": None,
            },
        )
        self.assertEqual(by_source["Luogu"]["weekly"]["solved"], 1)
        self.assertEqual(
            by_source["Codeforces"]["total"],
            {"attempted": 3, "solved": 1, "submissions": 4, "failed_submissions": 3},
        )
        self.assertFalse(by_source["AtCoder"]["available"])
        self.assertIsNone(by_source["AtCoder"]["weekly"]["solved"])
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        self.assertTrue(body["recommendations"])
        self.assertNotIn("PRIVATE_", result.get_data(as_text=True))

    def test_bank_native_filters_spoilers_and_session_visibility(self):
        result = self.get(
            "/bank?source=cf&tag=动规&min=800&max=1000&unsolved=1&page_size=1"
        )
        self.assertEqual(result.status_code, 200)
        body = result.get_json()
        self.assertEqual(body["total"], 2)
        self.assertEqual(body["items"][0]["number"], "10B")
        self.assertEqual(body["items"][0]["difficulty_scale"], "codeforces-rating")
        self.assertNotIn("PRIVATE_", result.get_data(as_text=True))
        self.assertEqual(self.get("/bank?min=0").status_code, 400)
        self.assertEqual(self.get("/bank?source=cf&min=NaN").status_code, 400)
        self.assertEqual(self.get("/bank?source=Luogu&max=1").get_json()["total"], 2)
        self.assertEqual(
            self.get("/dashboard", headers={"Host": "example.org"}).status_code, 403
        )

    def test_account_change_hides_previous_history_after_warm_cache(self):
        self.assertTrue(self.get("/weakness").get_json()["weaknesses"])
        self.write("sync-settings.json", {"handle": "another"})
        result = self.get("/weakness").get_json()
        self.assertEqual(result["weaknesses"], [])
        self.assertEqual(result["coverage"]["codeforces_submissions"], 0)
        self.assertFalse(result["coverage"]["codeforces_available"])

    def test_luogu_uses_local_atlas_completions_and_graph_is_unchanged(self):
        self.write(
            "luogu.json",
            {
                "submissions": [
                    {
                        "id": 12,
                        "pid": "P1",
                        "submitted_at": TODAY.isoformat(),
                        "verdict": "AC",
                    }
                ]
            },
        )
        body = self.get("/dashboard").get_json()
        self.assertIsNone(body["coverage"]["luogu_submissions"])
        self.assertEqual(body["summary"]["solved"], 1)
        graph = self.get("/graph").get_json()
        self.assertIn(
            {"source": "dp", "target": "base", "kind": "prerequisite"}, graph["edges"]
        )
        self.assertIn(
            {"source": "algo", "target": "dp", "kind": "taxonomy"}, graph["edges"]
        )
        self.assertEqual(graph["groups"][0]["count"], 3)

    def test_luogu_public_solves_merge_into_totals_and_filter_by_binding(self):
        self.get("/dashboard")  # Warm the analysis cache before the first sync.
        self.write("sync-settings.json", {"handle": "first", "luogu_uid": "123"})
        self.write(
            "luogu.json",
            {
                "handle": "123",
                "last_success_at": 1234,
                "solved": [
                    {"number": "CF10A"},
                    {"number": "P1"},
                    {"number": "p1"},
                    {"number": "P2"},
                ],
            },
        )
        body = self.get("/dashboard").get_json()
        report = next(item for item in body["by_source"] if item["source"] == "Luogu")
        self.assertEqual(report["solve_source"], "synced_public_solves")
        self.assertEqual(report["total"]["solved"], 3)
        self.assertEqual(report["weekly"]["solved"], 1)
        self.assertEqual(report["undated_solves"], 2)
        self.assertEqual(report["last_success_at"], 1234)
        self.assertIsNone(report["total"]["submissions"])
        self.assertEqual(body["coverage"]["luogu_atlas_passes"], 1)
        self.assertEqual(body["coverage"]["luogu_public_passes"], 3)
        self.assertEqual(body["summary"]["solved"], 3)
        self.assertEqual(body["groups"][0]["solved"], 3)
        self.assertEqual(
            self.get("/bank?source=Luogu&completion=passed").get_json()["total"], 3
        )
        self.write("sync-settings.json", {"handle": "first", "luogu_uid": None})
        body = self.get("/dashboard").get_json()
        self.assertFalse(body["coverage"]["luogu_available"])
        self.assertEqual(body["summary"]["solved"], 1)

    def test_atcoder_history_counts_native_tasks_and_rejects_stale_account(self):
        self.write(
            "sync-settings.json", {"handle": "first", "atcoder_handle": "Second"}
        )
        self.write(
            "atcoder.json",
            {
                "handle": "second",
                "submissions": [
                    {
                        "id": 1,
                        "problem_id": "abc001_a",
                        "verdict": "AC",
                        "submitted_at": (TODAY - timedelta(days=8)).timestamp(),
                    },
                    {
                        "id": 2,
                        "url": "https://atcoder.jp/contests/dp/tasks/dp_a",
                        "verdict": "AC",
                        "submitted_at": TODAY.timestamp(),
                    },
                    {
                        "id": 3,
                        "problem_id": "abc001_a",
                        "verdict": "WA",
                        "submitted_at": TODAY.timestamp(),
                    },
                    {
                        "id": 4,
                        "problem_id": "abc001_b",
                        "verdict": "WJ",
                        "submitted_at": TODAY.timestamp(),
                    },
                    {
                        "id": 5,
                        "problem_id": "abc001_c",
                        "verdict": "AC",
                        "submitted_at": (TODAY + timedelta(days=2)).timestamp(),
                    },
                ],
            },
        )
        body = self.get("/dashboard").get_json()
        report = next(item for item in body["by_source"] if item["source"] == "AtCoder")
        self.assertEqual(
            report["total"],
            {"attempted": 2, "solved": 2, "submissions": 3, "failed_submissions": 1},
        )
        self.assertEqual(report["weekly"]["solved"], 1)
        self.assertEqual(report["weekly"]["attempted"], 2)
        self.assertEqual(body["summary"]["solved"], 3)
        self.write("sync-settings.json", {"handle": "first", "atcoder_handle": "Third"})
        body = self.get("/dashboard").get_json()
        report = next(item for item in body["by_source"] if item["source"] == "AtCoder")
        self.assertFalse(report["available"])
        self.assertIsNone(report["total"]["solved"])
        self.assertEqual(body["summary"]["solved"], 1)

    def test_local_alias_supplies_tags_without_claiming_a_judge_pass(self):
        atlas = json.loads(self.atlas.DATA_FILE.read_text(encoding="utf-8"))
        atlas["problems"].append(
            {
                "url": "https://www.luogu.com.cn/problem/CF10B",
                "status": "passed",
                "node_ids": ["dp"],
                "pass_time": TODAY.isoformat(),
            }
        )
        self.write("data.json", atlas)
        body = self.get("/dashboard").get_json()
        by_source = {item["source"]: item for item in body["groups"][0]["by_source"]}
        self.assertEqual(by_source["Luogu"]["solved"], 2)
        self.assertEqual(by_source["Codeforces"]["solved"], 1)
        self.assertEqual(body["weaknesses"][0]["unresolved"], 2)
        self.assertNotIn("ability", body)
        self.assertEqual(self.get("/ability").status_code, 404)
        self.assertEqual(self.get("/training").status_code, 404)

    def test_missing_atlas_file_remains_missing_and_empty_quality_is_unknown(self):
        self.atlas.DATA_FILE.unlink()
        (self.root / "cf.json").unlink()
        body = self.get("/dashboard").get_json()
        self.assertFalse(self.atlas.DATA_FILE.exists())
        self.assertIsNone(body["quality"]["score"])
        self.assertFalse(body["coverage"]["atlas_available"])

    def test_calendar_and_week_comparison_use_dated_activity(self):
        atlas = json.loads(self.atlas.DATA_FILE.read_text(encoding="utf-8"))
        atlas["problems"] = [
            {
                "status": "passed",
                "pass_time": (TODAY - timedelta(days=1)).isoformat(),
                "url": "https://www.luogu.com.cn/problem/CF10A",
            },
            {"status": "passed", "url": "https://www.luogu.com.cn/problem/P1"},
        ]
        self.write("data.json", atlas)
        cf = json.loads((self.root / "cf.json").read_text(encoding="utf-8"))
        yesterday = (TODAY - timedelta(days=1)).timestamp()
        cf["submissions"] = [
            {
                "id": 20 + i,
                "contest_id": 10,
                "index": "A",
                "verdict": "OK",
                "submitted_at": (TODAY - timedelta(days=days)).timestamp(),
            }
            for i, days in enumerate([1, 2, 7, 8, 9, 365])
        ]
        cf["solved"] = [{"contest_id": 10, "index": "A", "solved_at": yesterday}]
        self.write("cf.json", cf)
        result = self.get("/dashboard").get_json()
        activity = result["activity"]
        self.assertEqual(len(activity["days"]), 365)
        self.assertEqual(
            activity["days"][0]["date"],
            (TODAY - timedelta(days=364)).date().isoformat(),
        )
        self.assertEqual(activity["days"][-2]["problems"], 1)
        self.assertEqual(activity["days"][-2]["solved"], 1)
        self.assertEqual(activity["days"][-1]["problems"], 0)
        self.assertEqual(activity["current_streak"], 2)
        self.assertEqual(activity["longest_streak"], 3)
        self.assertEqual(activity["active_days"], 5)
        current, previous = result["weekly"], result["previous_week"]
        self.assertEqual(
            (current["solved"], current["submissions"], current["active_days"]),
            (1, 2, 2),
        )
        self.assertEqual(
            (previous["solved"], previous["submissions"], previous["active_days"]),
            (1, 3, 3),
        )
        sources = {row["source"]: row for row in result["by_source"]}
        self.assertIsNone(sources["AtCoder"]["previous_week"]["solved"])
        self.assertIsNone(sources["Luogu"]["previous_week"]["submissions"])

    def test_rating_history_and_upsolve_are_scoped_to_the_current_account(self):
        cf = json.loads((self.root / "cf.json").read_text(encoding="utf-8"))
        cf["rating_history"] = [
            {
                "contestId": contest,
                "contestName": f"Round {contest}",
                "rank": 50,
                "oldRating": old,
                "newRating": new,
                "ratingUpdateTimeSeconds": int(
                    (TODAY - timedelta(days=day)).timestamp()
                ),
            }
            for contest, old, new, day in [
                (10, 1100, 1200, 2),
                (9, 0, 1100, 750),
                (20, 1200, 1400, -1),
            ]
        ]
        self.write("cf.json", cf)
        data = self.get("/dashboard").get_json()
        self.assertEqual([p["contest_id"] for p in data["rating_history"]], [9, 10])
        self.assertEqual(data["rating_history"][-1]["delta"], 100)
        self.assertEqual(data["rating_history"][-1]["rank"], 50)
        self.assertEqual([p["number"] for p in data["upsolve"]], ["10B", "10C", "10D"])
        self.assertEqual([p["attempted"] for p in data["upsolve"]], [True, True, False])
        self.assertTrue(
            all(
                p["url"].startswith("https://codeforces.com/problemset/problem/10/")
                for p in data["upsolve"]
            )
        )
        self.write("sync-settings.json", {"handle": "another"})
        data = self.get("/dashboard").get_json()
        self.assertEqual(data["rating_history"], [])
        self.assertEqual(data["upsolve"], [])

    def test_weakness_drilldown_supplies_unsolved_problem_links(self):
        row = self.get("/weakness").get_json()["weaknesses"][0]
        self.assertEqual(
            [problem["number"] for problem in row["problems"]], ["10B", "10C"]
        )
        self.assertEqual(
            row["problems"][0],
            {
                "number": "10B",
                "source": "Codeforces",
                "difficulty": 900,
                "title": "练习 10B",
                "url": "https://codeforces.com/problemset/problem/10/B",
            },
        )


if __name__ == "__main__":
    unittest.main()
