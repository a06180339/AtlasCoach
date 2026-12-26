import json
import logging
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import patch

from flask import Flask

import sync


ATCODER_HTML = """
<div id="contest-table-upcoming"><table><tbody><tr>
  <td><a><time>2026-12-27 21:00:00+0900</time></a></td>
  <td><span>◉</span><a href="/contests/agc081">AtCoder Grand <strong>Contest 081</strong></a></td>
  <td>03:00</td><td>2400 -</td>
</tr></tbody></table></div>
<div id="contest-table-daily"><table><tbody><tr>
  <td><time>2026-12-28 20:00:00+0900</time></td>
  <td><a href="/contests/awc0231">AtCoder Weekday Contest</a></td>
  <td>01:00</td><td>-</td>
</tr></tbody></table></div>
"""


def fixture_submission(submission_id, verdict="OK", contest=123, index="A"):
    return {
        "id": submission_id,
        "verdict": verdict,
        "creationTimeSeconds": 1000 + submission_id,
        "problem": {
            "contestId": contest,
            "index": index,
            "name": "Task",
            "tags": ["math"],
        },
        "author": {"private": "do not persist"},
    }


def fixture_atcoder_submission(
    submission_id, timestamp, verdict="AC", problem="abc123_a", contest="abc123"
):
    return {
        "id": submission_id,
        "epoch_second": timestamp,
        "result": verdict,
        "problem_id": problem,
        "contest_id": contest,
        "user_id": "Example_At",
        "language": "not requested",
    }


class SyncTests(unittest.TestCase):
    def test_atcoder_has_daily_events_and_explicit_timezone(self):
        events = sync.parse_atcoder_calendar(ATCODER_HTML)
        self.assertEqual([x["id"] for x in events], ["agc081", "awc0231"])
        agc = events[0]
        self.assertEqual(agc["start_time"], 1798372800)
        self.assertEqual(agc["end_time"] - agc["start_time"], 3 * 3600)
        self.assertEqual(agc["name"], "AtCoder Grand Contest 081")
        self.assertEqual(agc["url"], "https://atcoder.jp/contests/agc081")
        with self.assertRaises(sync.SyncError):
            sync.parse_atcoder_calendar("<html>Please verify your browser.</html>")
        self.assertEqual(
            sync.parse_atcoder_calendar('<div id="contest-table-recent"></div>'), []
        )

    def test_cf_pagination_keeps_earliest_ac_and_all_verdicts(self):
        offsets = []

        def fake_api(method, **params):
            if method == "user.info":
                self.assertEqual(params["handles"], "Example")
                return [
                    {"handle": "Example", "rating": 1600, "country": "not requested"}
                ]
            if method == "user.rating":
                return [
                    {
                        "contestId": 122,
                        "newRating": 1600,
                        "oldRating": 1500,
                        "ratingUpdateTimeSeconds": 1001,
                    }
                ]
            offsets.append(params["from"])
            if params["from"] == 1:
                return [
                    fixture_submission(5, "WRONG_ANSWER", index="B"),
                    fixture_submission(4),
                    fixture_submission(3, contest=100003),
                ]
            if params["from"] == 4:
                return [
                    fixture_submission(3, contest=100003),
                    fixture_submission(2),
                    fixture_submission(1, "TIME_LIMIT_EXCEEDED"),
                ]
            return []

        with patch.object(sync, "cf_api", fake_api), patch.object(sync, "PAGE_SIZE", 3):
            result = sync.cf_account("Example")
        self.assertEqual(offsets, [1, 4, 7])
        self.assertEqual(result["profile"]["rating"], 1600)
        self.assertNotIn("country", result["profile"])
        self.assertEqual(result["rating_history"][0]["newRating"], 1600)
        self.assertEqual([row["id"] for row in result["submissions"]], [1, 2, 3, 4, 5])
        self.assertEqual(result["submissions"][-1]["verdict"], "WRONG_ANSWER")
        self.assertEqual(result["solved"][0]["solved_at"], 1002)
        self.assertEqual(
            result["solved"][1]["url"], "https://codeforces.com/gym/100003/problem/A"
        )
        self.assertNotIn("author", result["submissions"][0])

    def test_cf_partial_history_is_never_returned(self):
        with (
            patch.object(sync, "PAGE_SIZE", 1),
            patch.object(
                sync,
                "cf_api",
                side_effect=[
                    [{"handle": "Example"}],
                    [],
                    [fixture_submission(1)],
                    sync.SyncError("unavailable"),
                ],
            ),
        ):
            with self.assertRaisesRegex(sync.SyncError, "unavailable"):
                sync.cf_account("Example")

    def test_atcoder_pagination_overlaps_timestamp_and_deduplicates_solves(self):
        first = fixture_atcoder_submission(1, 1000, "WA")
        second = fixture_atcoder_submission(2, 1001)
        third = fixture_atcoder_submission(3, 1002, contest="practice")
        fourth = fixture_atcoder_submission(4, 1002, problem="abc123_b")
        with (
            patch.object(sync, "ATCODER_PAGE_SIZE", 3),
            patch.object(
                sync,
                "atcoder_submissions",
                side_effect=[[first, second, third], [third, fourth]],
            ) as load,
        ):
            result = sync.atcoder_account("Example_At")
        self.assertEqual(
            [call.args for call in load.call_args_list],
            [("Example_At", 0), ("Example_At", 1002)],
        )
        self.assertEqual([row["id"] for row in result["submissions"]], [1, 2, 3, 4])
        self.assertEqual(result["submissions"][0]["verdict"], "WA")
        self.assertNotIn("language", result["submissions"][0])
        self.assertEqual(
            result["solved"],
            [
                {
                    "problem_id": "abc123_a",
                    "contest_id": "abc123",
                    "solved_at": 1001,
                    "url": "https://atcoder.jp/contests/abc123/tasks/abc123_a",
                },
                {
                    "problem_id": "abc123_b",
                    "contest_id": "abc123",
                    "solved_at": 1002,
                    "url": "https://atcoder.jp/contests/abc123/tasks/abc123_b",
                },
            ],
        )

    def test_atcoder_bad_pages_and_stalled_cursor_fail(self):
        row = fixture_atcoder_submission(1, 1000)
        with (
            patch.object(sync, "ATCODER_PAGE_SIZE", 1),
            patch.object(
                sync,
                "atcoder_submissions",
                side_effect=[[row], [row]],
            ),
        ):
            with self.assertRaisesRegex(sync.SyncError, "分页未推进"):
                sync.atcoder_account("Example_At")
        with patch.object(
            sync, "atcoder_submissions", return_value=[{**row, "user_id": "Other"}]
        ):
            with self.assertRaisesRegex(sync.SyncError, "提交格式无效"):
                sync.atcoder_account("Example_At")

    def test_atcoder_serialized_requests_respect_api_interval(self):
        with (
            patch.object(sync, "atcoder_last_call", None),
            patch.object(
                sync,
                "fetch",
                return_value="[]",
            ) as fetch,
            patch.object(sync.time, "monotonic", side_effect=[2, 2, 4]),
            patch.object(
                sync.time,
                "sleep",
            ) as sleep,
        ):
            self.assertEqual(sync.atcoder_submissions("Example_At", 0), [])
            self.assertEqual(sync.atcoder_submissions("Example_At", 1002), [])
        sleep.assert_called_once_with(1.1)
        self.assertEqual(
            fetch.call_args.args,
            (
                "https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=Example_At&from_second=1002",
                "application/json",
            ),
        )

    def test_luogu_reads_public_practice_and_deduplicates_without_dates(self):
        body = {
            "status": 200,
            "data": {
                "user": {
                    "uid": 123,
                    "name": "Public",
                    "passedProblemCount": 2,
                    "slogan": "unneeded",
                },
                "passed": [{"pid": "P1000"}, {"pid": "p1000"}, {"pid": "AT_ABC001_A"}],
                "submitted": [{"pid": "P1001"}],
            },
        }
        with patch.object(sync, "fetch", return_value=json.dumps(body)) as fetch:
            result = sync.luogu_account("123")
        fetch.assert_called_once_with(
            "https://www.luogu.com.cn/user/123/practice",
            "application/json",
            headers={"X-Lentille-Request": "content-only"},
        )
        self.assertEqual(set(result), {"handle", "name", "last_success_at", "solved"})
        self.assertEqual(result["name"], "Public")
        self.assertEqual(
            result["solved"],
            [
                {"number": "P1000", "url": "https://www.luogu.com.cn/problem/P1000"},
                {
                    "number": "AT_abc001_a",
                    "url": "https://www.luogu.com.cn/problem/AT_abc001_a",
                },
            ],
        )

    def test_luogu_private_and_partial_responses_preserve_matching_cache(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            cache = {
                "handle": "123",
                "name": "Example",
                "last_success_at": 1,
                "solved": [{"number": "P1000"}],
            }
            sync.write_cache(path / "luogu.json", cache)
            state = sync.Sync(path, logging.getLogger(__name__))
            user = {"uid": 123, "passedProblemCount": 2}
            for body, error in [
                ({"user": {"uid": 123}, "privacy": True, "passed": []}, "unavailable"),
                ({"user": user, "passed": [{"pid": "P1000"}]}, "incomplete"),
                ({"user": {"uid": 456}, "passed": []}, "invalid_response"),
            ]:
                with (
                    self.subTest(error=error),
                    patch.object(
                        sync,
                        "fetch",
                        return_value=json.dumps({"status": 200, "data": body}),
                    ),
                ):
                    state.update("luogu_uid", lambda: sync.luogu_account("123"), "123")
                    self.assertEqual(state.snapshot()["luogu_error"], error)
                    self.assertEqual(state.snapshot()["luogu_solved_count"], 1)
                    self.assertEqual(sync.read_cache(path / "luogu.json"), cache)
            with patch.object(state, "start"):
                self.assertIsNone(
                    state.refresh({"luogu_uid": "456"})["luogu_solved_count"]
                )
                self.assertIsNone(state.refresh({"luogu_uid": None})["luogu_name"])

    def test_status_uses_cached_data_when_one_source_fails(self):
        def failed():
            raise sync.SyncError("unavailable")

        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            sync.write_cache(path / "cf.json", {"handle": "Old"})
            sync.write_cache(
                path / "calendars.json",
                {
                    "atcoder": {
                        "updated_at": 1,
                        "contests": [
                            {"start_time": 9000000000, "id": "future"},
                            {"start_time": 1, "id": "expired"},
                        ],
                    },
                },
            )
            state = sync.Sync(path, logging.getLogger(__name__))
            with (
                patch.object(sync, "cf_account", side_effect=sync.SyncError("offline")),
                patch.object(
                    sync,
                    "CALENDARS",
                    (
                        ("atcoder", failed),
                        ("codeforces", lambda: [{"start_time": 9100000000}]),
                    ),
                ),
                patch.object(
                    sync,
                    "atcoder_account",
                    return_value={
                        "handle": "Example_At",
                        "solved": [{"problem_id": "abc123_a"}],
                    },
                ),
            ):
                state.refresh({"handle": "New", "atcoder_handle": "Example_At"})
                worker = state.worker
                if worker:
                    worker.join(3)
                snapshot = state.snapshot()
            self.assertFalse(snapshot["syncing"])
            self.assertEqual(snapshot["cached_handle"], "Old")
            self.assertEqual(snapshot["handle"], "New")
            self.assertEqual(snapshot["error"], "offline")
            self.assertEqual(snapshot["atcoder_cached_handle"], "Example_At")
            self.assertEqual(snapshot["atcoder_solved_count"], 1)
            self.assertIsNone(snapshot["atcoder_error"])
            self.assertEqual(snapshot["calendar_errors"], {"atcoder": "unavailable"})
            self.assertEqual(len(snapshot["contests"]), 2)
            self.assertEqual(snapshot["calendar_sources"]["atcoder"], 1)
            restarted = sync.Sync(path, logging.getLogger(__name__)).snapshot()
            self.assertEqual(restarted["handle"], "New")
            self.assertEqual(restarted["atcoder_handle"], "Example_At")
            self.assertEqual(sync.read_cache(path / "cf.json")["handle"], "Old")

    def test_atcoder_failed_refresh_preserves_cache_and_only_retries_due_account(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            cf = {"handle": "Example", "last_success_at": 10000}
            atcoder = {
                "handle": "Example_At",
                "last_success_at": 1,
                "solved": [{"problem_id": "abc123_a"}],
            }
            sync.write_cache(path / "cf.json", cf)
            sync.write_cache(path / "atcoder.json", atcoder)
            state = sync.Sync(path, logging.getLogger(__name__))
            with (
                patch.object(sync, "CALENDARS", ()),
                patch.object(sync.time, "time", return_value=25000),
                patch.object(
                    sync,
                    "cf_account",
                ) as load_cf,
                patch.object(
                    sync,
                    "atcoder_account",
                    side_effect=sync.SyncError("offline"),
                ) as load_atcoder,
            ):
                state.refresh_due()
                worker = state.worker
                if worker:
                    worker.join(3)
                state.refresh_due()
            load_cf.assert_not_called()
            load_atcoder.assert_called_once_with("Example_At")
            self.assertEqual(state.snapshot()["atcoder_error"], "offline")
            self.assertEqual(state.snapshot()["atcoder_solved_count"], 1)
            self.assertEqual(sync.read_cache(path / "atcoder.json"), atcoder)

    def test_refresh_endpoint_accepts_valid_handle_and_rejects_bad_input(self):
        started = Event()
        release = Event()

        def load_account(handle):
            started.set()
            if not release.wait(3):
                raise sync.SyncError("test timed out")
            return {
                "handle": handle,
                "profile": {"rating": 900},
                "last_success_at": 1,
                "solved": [{"index": "A"}],
            }

        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            app = Flask(__name__)
            with (
                patch.object(sync, "CALENDARS", ()),
                patch.object(sync, "cf_account", load_account),
            ):
                sync.register(app, None, path)
                with app.test_client() as client:
                    endpoint = "/desktop/api/sync/refresh"
                    response = client.post(endpoint, json={"handle": "a;b"})
                    self.assertEqual(response.status_code, 400)
                    response = client.post(
                        endpoint, json={"handle": "Example", "atcoder_handle": "a;b"}
                    )
                    self.assertEqual(response.status_code, 400)
                    response = client.post(endpoint, json={"luogu_uid": "0/123"})
                    self.assertEqual(response.status_code, 400)
                    self.assertIsNone(
                        client.get("/desktop/api/sync/status").json["handle"]
                    )
                    response = client.post(endpoint, json={"handle": " Example "})
                    self.assertEqual(response.status_code, 202)
                    self.assertEqual(response.json["handle"], "Example")
                    self.assertTrue(started.wait(3))
                    self.assertTrue(
                        client.get("/desktop/api/sync/status").json["syncing"]
                    )
                    worker = next(
                        t
                        for t in __import__("threading").enumerate()
                        if t.name == "atlas-desktop-sync"
                    )
                    release.set()
                    worker.join(3)
                    response = client.get("/desktop/api/sync/status").json
                    self.assertEqual(response["solved_count"], 1)
                    self.assertEqual(response["profile"]["rating"], 900)
                    self.assertFalse(response["syncing"])
                    self.assertEqual(
                        json.loads((path / "cf.json").read_text())["handle"], "Example"
                    )

    def test_atcoder_handle_can_be_set_and_cleared_independently(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            app = Flask(__name__)
            state = sync.Sync(path, app.logger)
            with (
                patch.object(sync, "Sync", return_value=state),
                patch.object(state, "start"),
                patch.object(
                    sync,
                    "CALENDARS",
                    (),
                ),
            ):
                sync.register(app, None, path)
                with app.test_client() as client:
                    endpoint = "/desktop/api/sync/refresh"
                    response = client.post(
                        endpoint,
                        json={"handle": "Example", "atcoder_handle": " Example_At "},
                    )
                    self.assertEqual(response.status_code, 202)
                    self.assertEqual(response.json["atcoder_handle"], "Example_At")
                    response = client.post(
                        endpoint, json={"handle": "New", "luogu_uid": " 123 "}
                    )
                    self.assertEqual(response.status_code, 202)
                    self.assertEqual(response.json["atcoder_handle"], "Example_At")
                    self.assertEqual(response.json["luogu_uid"], "123")
                    response = client.post(endpoint, json={"atcoder_handle": ""})
                    self.assertEqual(response.json["handle"], "New")
                    self.assertIsNone(response.json["atcoder_handle"])
                    self.assertEqual(response.json["luogu_uid"], "123")
                    self.assertEqual(
                        sync.read_cache(path / "sync-settings.json"),
                        {"handle": "New", "atcoder_handle": None, "luogu_uid": "123"},
                    )


if __name__ == "__main__":
    unittest.main()
