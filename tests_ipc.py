import base64
import io
import json
import secrets
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

from flask import (
    Flask,
    abort,
    flash,
    get_flashed_messages,
    redirect,
    request,
    send_file,
    session,
)

import ipc


class DesktopIPCTests(unittest.TestCase):
    def setUp(self):
        app = Flask(__name__, static_folder=None)
        app.secret_key = secrets.token_bytes(32)
        host = SimpleNamespace(app=app, token=secrets.token_urlsafe(32))
        released = threading.Event()

        @app.before_request
        def guard():
            if request.host != "127.0.0.1" or request.remote_addr != "127.0.0.1":
                abort(403)
            if (
                request.path == "/desktop/launch"
                and request.headers.get("X-Atlas-Launch") == host.token
            ):
                session["desktop"] = True
                return redirect("/desktop/")
            if not session.get("desktop"):
                abort(403)
            if (
                request.method not in ipc.SAFE_METHODS
                and request.headers.get("Origin") != host.origin
            ):
                abort(403)

        @app.get("/learn")
        def learn():
            return {
                "csrf": session.setdefault("csrf", "characteristic-csrf-token"),
                "flash": get_flashed_messages(),
                "query": request.args.get("q"),
            }

        @app.post("/learn/action")
        def action():
            if request.form.get("csrf") != session.get("csrf"):
                abort(403)
            flash(request.form["text"])
            return redirect("/learn", 303)

        @app.get("/learn/external")
        def external():
            return redirect("obsidian://open?path=note.md")

        @app.get("/learn/absolute")
        def absolute():
            return redirect(host.origin + "/learn?q=%E9%A2%98#result")

        @app.get("/learn/wait")
        def wait():
            return {"released": released.wait(3)}

        @app.route("/desktop/api/state", methods=["GET", "POST"])
        def desktop_state():
            released.set()
            return {
                "payload": request.get_json() if request.method == "POST" else None,
                "desktop": session["desktop"],
                "cookie": request.cookies.get("injected"),
            }

        @app.get("/static/file.bin")
        def static_file():
            return send_file(
                io.BytesIO(b"\x00\x01\xff\xfe"), mimetype="application/octet-stream"
            )

        self.bridge = ipc.Bridge(host)

    def run_frames(self, *frames):
        source = b"".join(
            frame if isinstance(frame, bytes) else json.dumps(frame).encode() + b"\n"
            for frame in frames
        )
        output = io.BytesIO()
        ipc.serve(self.bridge, io.BytesIO(source), output)
        replies = [json.loads(line) for line in output.getvalue().splitlines()]
        for reply in replies:
            reply["body"] = base64.b64decode(reply["body"])
        return {reply["id"]: reply for reply in replies}

    def test_learning_form_and_session_persist(self):
        opened = self.run_frames(
            {"id": 1, "method": "GET", "path": "/learn?q=%E9%A2%98"}
        )[1]
        page = json.loads(opened["body"])
        self.assertEqual(page["query"], "题")
        self.assertNotIn("Set-Cookie", opened["headers"])
        form = urlencode({"csrf": page["csrf"], "text": "已保存"}).encode()
        replies = self.run_frames(
            {
                "id": 2,
                "method": "POST",
                "path": "/learn/action",
                "body": base64.b64encode(form).decode(),
                "headers": {"Content-Type": "application/x-www-form-urlencoded"},
            },
            {"id": 3, "method": "GET", "path": "/learn"},
        )
        self.assertEqual(replies[2]["status"], 303)
        self.assertEqual(replies[2]["headers"]["Location"], "/learn")
        self.assertEqual(json.loads(replies[3]["body"])["flash"], ["已保存"])

    def test_desktop_api_can_run_during_learning_request(self):
        replies = self.run_frames(
            {"id": 1, "method": "GET", "path": "/learn/wait"},
            {
                "id": 2,
                "method": "POST",
                "path": "/desktop/api/state",
                "headers": {
                    "Content-Type": "application/json",
                    "Host": "invalid",
                    "Cookie": "injected=yes",
                },
                "body": base64.b64encode(b'{"a":1}').decode(),
            },
        )
        self.assertEqual(json.loads(replies[1]["body"]), {"released": True})
        self.assertEqual(
            json.loads(replies[2]["body"]),
            {"payload": {"a": 1}, "desktop": True, "cookie": None},
        )

    def test_binary_range_and_redirects(self):
        replies = self.run_frames(
            {
                "id": 1,
                "method": "GET",
                "path": "/static/file.bin",
                "headers": {"Range": "bytes=1-2"},
            },
            {"id": 2, "method": "HEAD", "path": "/static/file.bin"},
            {"id": 3, "method": "GET", "path": "/learn/external"},
            {"id": 4, "method": "GET", "path": "/learn/absolute"},
        )
        self.assertEqual(replies[1]["status"], 206)
        self.assertEqual(replies[1]["body"], b"\x01\xff")
        self.assertEqual(replies[2]["body"], b"")
        self.assertEqual(replies[2]["headers"]["Content-Length"], "4")
        self.assertEqual(
            replies[3]["headers"]["Location"], "obsidian://open?path=note.md"
        )
        self.assertEqual(replies[4]["headers"]["Location"], "/learn?q=%E9%A2%98#result")

    def test_invalid_requests_leave_pipe_usable(self):
        cases = [
            {"path": "//example.org/learn"},
            {"path": "/%2fexample.org/learn"},
            {"path": "/learn/%2e%2e/desktop/launch"},
            {"path": "/desktop/launch"},
            {"headers": {"Origin": "https://example.org"}},
            {"body": "$"},
            {"method": "CONNECT"},
        ]
        frames = [
            {"id": number, "method": "GET", "path": "/learn", **values}
            for number, values in enumerate(cases, 1)
        ]
        replies = self.run_frames(
            b"{broken\n", *frames, {"id": 8, "method": "GET", "path": "/learn"}
        )
        self.assertEqual(replies[None]["status"], 400)
        self.assertEqual(
            [replies[number]["status"] for number in range(1, 9)],
            [400, 400, 400, 404, 403, 400, 405, 200],
        )

    def test_oversized_frame_is_drained(self):
        with patch.object(ipc, "MAX_FRAME", 72):
            replies = self.run_frames(
                b"x" * 100 + b"\n", {"id": 1, "method": "GET", "path": "/learn"}
            )
        self.assertEqual(replies[None]["status"], 413)
        self.assertEqual(replies[1]["status"], 200)


if __name__ == "__main__":
    unittest.main()
