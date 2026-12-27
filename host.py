"""Atlas Coach: one local app, tied to the lifetime of the desktop window."""

import sys, os, json, secrets, threading, time, uuid, datetime, re
from pathlib import Path
from urllib.parse import urlsplit
from flask import request, abort, jsonify, send_from_directory, session
from werkzeug.serving import make_server, WSGIRequestHandler

BASE = Path(__file__).resolve().parent
STATE = Path(os.environ["LOCALAPPDATA"]) / "AtlasCoach"
STATE.mkdir(exist_ok=True, parents=True)
import plugins

config = BASE / "paths.json"
SETTINGS = json.loads(config.read_text("utf-8-sig")) if config.is_file() else {}
if SETTINGS.get("atlas"):
    ATLAS = Path(SETTINGS["atlas"])
    if not (ATLAS / "data.json").is_file():
        raise RuntimeError("Configured Study data unavailable")
    sys.path.append(str(ATLAS))
    import app as atlas
    from atlas_core import atomic_text, is_due
else:
    import standalone as atlas
    from standalone import atomic_text, is_due

    atlas.configure(SETTINGS.get("library_parent"))
    atlas.initialize()
    ATLAS = atlas.BASE_DIR
    sys.modules["atlas_bank"] = sys.modules["atlas_core"] = atlas
app = atlas.app
app.config["ATLAS_COACH_STANDALONE"] = True
app.secret_key = secrets.token_bytes(32)
if (STATE / "Codex" / "atlas-ready").is_file():
    os.environ.setdefault("ATLAS_COACH_CODEX_HOME", str(STATE / "Codex"))
import sync, insights
from flask import Response

STATIC = BASE / "dist"
lock = threading.RLock()
token = secrets.token_urlsafe(32)
app.config["SESSION_COOKIE_NAME"] = "atlascoach_" + token[:10]
app.config["SESSION_COOKIE_SAMESITE"] = "Strict"
app.config["SESSION_COOKIE_HTTPONLY"] = True


@app.before_request
def guard():
    if request.path.startswith(
        ("/desktop/api/coach/", "/api/atlas-coach/")
    ) and not plugins.enabled(STATE, "coach", "ai:send"):
        return jsonify(error="Enable AI Coach in Plugins"), 403
    if request.path.startswith("/api/bank/") and request.path.rsplit("/", 1)[1] not in {
        "stats",
        "graph",
        "save",
        "delete",
        "recommend",
        "add-to-tree",
        "untagged",
    }:
        abort(403)
    if request.path in ("/learn/settings", "/learn/bank") and request.args.get(
        "task"
    ) in ("bank", "import"):
        abort(403)
    if request.host != origin[7:] or request.remote_addr != "127.0.0.1":
        abort(403)
    if (
        request.path == "/desktop/launch"
        and request.method == "GET"
        and secrets.compare_digest(request.headers.get("X-Atlas-Launch", ""), token)
    ):
        session["desktop"] = True
        from flask import redirect

        return redirect("/desktop/")
    if not session.get("desktop"):
        abort(403)
    if request.method not in ("HEAD", "GET", "OPTIONS"):
        if request.headers.get("Origin") != origin:
            abort(403)
        if request.path.startswith("/desktop/api/") and (
            request.headers.get("X-Atlas-Desktop") != "1" or not request.is_json
        ):
            abort(403)


@app.after_request
def protect(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.path.startswith("/desktop/"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
        )
    return response


# Scope embedding strictly to this application's authenticated origin.
@app.get("/desktop/")
def desktop_index():
    return send_from_directory(STATIC, "index.html")


@app.get("/desktop/assets/<path:file>")
def desktop_assets(file):
    return send_from_directory(STATIC / "assets", file)


@app.post("/desktop/api/backup")
def backup():
    import zipfile

    directory = STATE / "backups"
    directory.mkdir(exist_ok=True)
    name = datetime.date.today().isoformat() + ".zip"
    temp = directory / (uuid.uuid4().hex + ".tmp")
    try:
        with zipfile.ZipFile(temp, "w", zipfile.ZIP_DEFLATED) as z:
            for path in [
                STATE / "planner.json",
                STATE / "sync-settings.json",
                ATLAS / "data.json",
            ]:
                if path.is_file():
                    content = path.read_bytes()
                    json.loads(content)
                    z.writestr(path.name, content)
        temp.replace(directory / name)
    finally:
        temp.unlink(missing_ok=True)
    return jsonify(name=name)


@app.get("/desktop/api/local")
def local():
    d = atlas.load_data()
    plans = [
        {k: x.get(k) for k in ("title", "due_date", "completed", "id", "type")}
        for x in d.get("plans", [])
        if not x.get("completed")
    ]
    plans.sort(key=lambda t: t.get("due_date") or "9999")
    return jsonify(
        standalone=not SETTINGS.get("atlas"),
        plans=plans[:50],
        personal=len(d["problems"]),
        passed=sum(bool(p.get("passed")) for p in d["problems"]),
        due=sum(is_due(p) for p in d["problems"]),
        tree=len(d["nodes"]),
    )


def file():
    return STATE / "planner.json"


def read():
    return (
        json.loads(file().read_text("utf8"))
        if file().exists()
        else {"rev": 0, "items": [], "prefs": {}}
    )


@app.route("/desktop/api/planner", methods=["GET", "POST"])
def planner():
    with lock:
        data = read()
        if request.method == "GET":
            return jsonify(data)
        x = request.get_json()
        if not isinstance(x, dict) or x.get("rev") != data["rev"]:
            return jsonify(error="conflict"), 409

        def string(k, n=150):
            v = x.get(k, "")
            if not isinstance(v, str) or len(v) > n:
                abort(400)
            return v.strip()

        def integer(k, lo, hi):
            v = x.get(k)
            if type(v) != int or not lo <= v <= hi:
                abort(400)
            return v

        act = string("action")
        if act == "prefs":
            for k in ("lang", "theme", "zone", "region", "compact", "goal"):
                if k in x:
                    data["prefs"][k] = string(k)
        elif act == "add":
            kind = string("kind")
            if kind not in ("session", "slot", "contest", "focus") or not string(
                "title"
            ):
                abort(400)
            item = dict(
                id=uuid.uuid4().hex,
                title=string("title"),
                kind=kind,
                minutes=integer("minutes", 1, 1440),
                start=integer("start", 0, 4102444800),
                created=int(time.time()),
                status="planned",
                note=string("note", 2000),
            )
            if kind == "slot":
                item.update(day=integer("day", 0, 6), clock=integer("clock", 0, 1439))
            if kind == "focus":
                item.update(status="done", ended=int(time.time()))
            data["items"].insert(0, item)
        else:
            item = next((v for v in data["items"] if v["id"] == string("id")), None)
            if not item:
                abort(404)
            if act == "delete":
                data["items"].remove(item)
            elif act in ("done", "active", "planned"):
                item.update(status=act)
                if act == "active":
                    item["started"] = int(time.time())
                if act == "done":
                    item.update(
                        ended=int(time.time()),
                        assistance=string("assistance"),
                        note=string("note", 2000),
                    )
            else:
                abort(400)
        data["rev"] += 1
        atomic_text(file(), json.dumps(data, ensure_ascii=False))
        return jsonify(data)


plugins.register(app, STATE)
try:
    import coach

    coach.register(app, atlas, STATE)
except ImportError:
    app.logger.warning("Optional AI module unavailable")
for module in (sync, insights):
    module.register(app, atlas, STATE)


class Quiet(WSGIRequestHandler):
    def log(self, *args, **kw):
        pass


def secure_wsgi(environ, start):
    def headers(status, items, exc_info=None):
        def adapt(k, v):
            if k.lower() == "content-security-policy" and environ[
                "PATH_INFO"
            ].startswith("/learn"):
                return v.replace("frame-ancestors 'none'", "frame-ancestors 'self'")
            return v

        return start(status, [(k, adapt(k, v)) for k, v in items], exc_info)

    return app(environ, headers)


if __name__ == "__main__":
    http = make_server(
        "127.0.0.1", 0, secure_wsgi, threaded=True, request_handler=Quiet
    )
    origin = "http://127.0.0.1:" + str(http.server_port)
    print(origin + " " + token, flush=True)

    def watch():
        sys.stdin.buffer.read(1)
        http.shutdown()

    threading.Thread(target=watch, daemon=True).start()
    http.serve_forever()
