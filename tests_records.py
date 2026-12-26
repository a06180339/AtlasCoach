from unittest import TestCase
from unittest.mock import patch
import tempfile, json, time
from pathlib import Path
import records, sync
from datetime import date, timedelta
from insights import weekly_report


class RecordsTest(TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.p = Path(d.name) / "cookie"
        self.p.write_text("_uid=42; __client_id=synthetic; unrelated=ignore")
        self.page = {
            "user": {"uid": 42},
            "data": {
                "records": {
                    "perPage": 2,
                    "count": 2,
                    "result": [
                        {
                            "id": n,
                            "submitTime": int(time.time()),
                            "status": status,
                            "user": {"uid": 42},
                            "problem": {"pid": "P1234", "difficulty": 4},
                        }
                        for n, status in enumerate([12, 14])
                    ],
                }
            },
        }

    def test_owner(self):
        with patch.object(sync, "fetch") as f, self.assertRaises(sync.SyncError):
            records.recent("41", self.p, {})
        f.assert_not_called()

    def test_expired(self):
        with (
            patch.object(sync, "fetch", return_value='{"user":null}'),
            self.assertRaises(sync.SyncError),
        ):
            records.recent("42", self.p, {})

    def test_private(self):
        with (
            patch.object(sync, "fetch", return_value=json.dumps(self.page)) as f,
            patch.object(
                sync, "luogu_account", return_value={"handle": "42", "solved": []}
            ),
        ):
            r = records.recent("42", self.p, {})
        self.assertNotIn("synthetic", json.dumps(r))
        self.assertNotIn("unrelated", f.call_args.kwargs["headers"]["Cookie"])
        self.assertEqual([x["verdict"] for x in r["submissions"]], ["AC", "REJECTED"])

    def test_resolve(self):
        day = date.today()
        rows = [(("Luogu", "P11"), day, True, [])] * 2
        report = weekly_report(rows, {}, day - timedelta(days=6), day)
        self.assertEqual(report["solved"], 1)
        self.assertEqual(report["daily"][-1]["submissions"], 2)
