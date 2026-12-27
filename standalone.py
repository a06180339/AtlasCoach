"""Small local library for installations without a Study directory."""

from pathlib import Path
import json, os, re, threading, uuid
from urllib.parse import urlsplit, urlencode, quote
from studio_io import atomic_text, workspace_lock
from flask import Flask, request, render_template_string, redirect, abort

app = Flask(__name__)
BASE_DIR = Path(os.environ["LOCALAPPDATA"]) / "AtlasCoach" / "library"
DATA_FILE = BASE_DIR / "data.json"
BANK = BASE_DIR / "problem_bank.json"
lock = threading.RLock()


def obsidian_uri(path):
    return "obsidian://open?" + urlencode({"path": path.as_posix()}, quote_via=quote)


def configure(directory):
    global BASE_DIR, DATA_FILE, BANK
    if directory:
        parent = Path(directory)
        if (
            not parent.is_absolute()
            or not parent.is_dir()
            or str(parent).startswith(chr(92) * 2)
        ):
            raise RuntimeError("Select an existing local library directory")
        BASE_DIR = parent.resolve() / "AtlasCoach-Library"
        if BASE_DIR.resolve() != BASE_DIR or (
            BASE_DIR.exists()
            and not (BASE_DIR / "data.json").is_file()
            and any(BASE_DIR.iterdir())
        ):
            raise RuntimeError("Cannot initialize an unrelated library")
        DATA_FILE, BANK = BASE_DIR / "data.json", BASE_DIR / "problem_bank.json"
    from studio import register_authoring
    from notebook import register_notes

    register_authoring(app, globals())
    register_notes(app, globals())


def load_data():
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def initialize():
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    for file in (DATA_FILE, BANK):
        if file.resolve() != file or (file.exists() and file.stat().st_nlink > 1):
            raise OSError("Unsafe library file")
    if DATA_FILE.exists():
        data = load_data()
        if (
            not isinstance(data.get("nodes"), list)
            or not any(n.get("id") == "root" for n in data["nodes"])
            or any(
                not re.fullmatch(r"[a-f0-9]{32}", str(p.get("id")))
                for p in data["problems"]
            )
        ):
            raise RuntimeError("Not a standalone Atlas Coach library")
    elif BANK.exists():
        raise RuntimeError(
            "Missing library data.json; refusing to replace the existing bank"
        )
    with lock, workspace_lock(BASE_DIR):
        if not DATA_FILE.exists():
            atomic_text(
                DATA_FILE,
                json.dumps(
                    dict(
                        problems=[],
                        plans=[],
                        nodes=[
                            dict(id="root", name="OI", parent=None),
                            dict(id="math", name="数学 / Math", parent="root"),
                            dict(id="graphs", name="图论 / Graphs", parent="root"),
                            dict(id="dp", name="动态规划 / DP", parent="root"),
                            dict(
                                id="ds",
                                name="数据结构 / Data structures",
                                parent="root",
                            ),
                        ],
                    ),
                    ensure_ascii=False,
                ),
            )
        refresh(load_data())


def refresh(data):
    names = {n["id"]: n["name"] for n in data["nodes"]}
    atomic_text(
        BANK,
        json.dumps(
            {
                "problems": [
                    dict(
                        p,
                        title=p["name"],
                        knowledge_tags=[names[p["node_id"]]],
                        thinking_tags=[],
                    )
                    for p in data["problems"]
                ]
            },
            ensure_ascii=False,
        ),
    )


def is_due(p):
    return False


def node_ids(p):
    return [p["node_id"]]


def status_of(p):
    return "passed" if p.get("passed") else "pending"


def clean_tag(tag):
    return str(tag).strip().casefold()


def normalize_number(source, number):
    if not isinstance(number, str) or not re.fullmatch(r"[\w.-]{1,80}", number):
        raise ValueError()
    if source == "Luogu" and re.fullmatch(r"AT_[A-Za-z0-9_]{4,40}", number, re.I):
        return "AT_" + number[3:].lower()
    return number.lower() if source == "AtCoder" else number.upper()


def key_from_url(url):
    u = urlsplit(url)
    parts = u.path.strip("/").split("/")
    if u.hostname in ("luogu.com.cn", "www.luogu.com.cn") and "problem" in parts:
        return "Luogu", normalize_number("Luogu", parts[-1])
    if u.hostname == "atcoder.jp" and "tasks" in parts:
        return "AtCoder", normalize_number("AtCoder", parts[-1])
    if u.hostname == "codeforces.com" and len(parts) >= 3:
        return "Codeforces", normalize_number(
            "Codeforces",
            (parts[-3] if parts[-2] == "problem" else parts[-2]) + parts[-1],
        )
    return None


def candidate_source_sort_key(r):
    return r["source"], r["number"]


def source_difficulty_positions(rows):
    result = {}
    for r in rows:
        if r.get("difficulty") is not None:
            result.setdefault(r["source"], {})[r["difficulty"]] = r["difficulty"]
    return result


def recommend(rows, tags, thinking, *, known, candidate_filter, limit, **kwargs):
    return [
        dict(problem=p)
        for p in rows
        if candidate_filter(p)
        and (p["source"], p["number"]) not in known
        and set(tags) & set(p["knowledge_tags"])
    ][:limit]


TITLE_LIMIT = 150
NOTE_LIMIT = 50_000


def form_length(text):
    # HTML maxlength counts UTF-16 code units, with textarea line breaks as LF.
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    return len(normalized.encode("utf-16-le")) // 2


def library_page(view, nodes, problems, current, *, error="", topic_name="", topic_node=""):
    q = request.args.get("q", "").lower()
    return render_template_string(
        PAGE,
        view=view,
        nodes=nodes,
        problems=[
            x
            for x in problems
            if q in (x["number"] + " " + x["name"] + " " + x["note"]).lower()
        ],
        current=current,
        title_limit=TITLE_LIMIT,
        note_limit=NOTE_LIMIT,
        error=error,
        topic_name=topic_name,
        topic_node=topic_node,
        node=request.args.get("node", "root"),
    )


@app.route("/learn/<path:view>", methods=["GET", "POST"])
def library(view):
    selected = view.split("/")[-1]
    with lock, workspace_lock(BASE_DIR):
        data = load_data()
        nodes = data["nodes"]
        problems = data["problems"]
        current = next((p for p in problems if p["id"] == selected), {})
        if request.method == "POST":
            f = request.form
            raw_name = f.get("name", "")
            name = raw_name.strip()
            note = f.get("note", "")
            topic = f.get("type") == "topic"
            errors = []
            if form_length(raw_name) > TITLE_LIMIT:
                errors.append(f"名称最多 {TITLE_LIMIT} 字符 / Title limit: {TITLE_LIMIT}.")
            if not topic and form_length(note) > NOTE_LIMIT:
                errors.append(f"笔记最多 {NOTE_LIMIT} 字符 / Note limit: {NOTE_LIMIT}.")
            if errors:
                draft = current if topic else dict(
                    id=current.get("id"), name=raw_name, note=note,
                    number=f.get("number", ""), url=f.get("url", ""),
                    node_id=f.get("node", "root"), passed=bool(f.get("passed")),
                    source=f.get("source", ""),
                )
                return library_page(
                    "knowledge" if topic else view, nodes, problems, draft,
                    error="未保存 / Not saved. " + " ".join(errors),
                    topic_name=raw_name if topic else "",
                    topic_node=f.get("node", "") if topic else "",
                ), 422
            uid = uuid.uuid4().hex
            node = f.get("node", "root")
            if not name or not any(n["id"] == node for n in nodes):
                abort(400)
            if topic:
                nodes.append(dict(id=uid, name=name, parent=node))
            else:
                source = f.get("source")
                if source not in ("Luogu", "Codeforces", "AtCoder", "Local"):
                    abort(400)
                try:
                    number = normalize_number(source, f.get("number", "").strip())
                except ValueError:
                    abort(400)
                url = f.get("url", "").strip()
                if url and not re.fullmatch(r"https?://[^\s]+", url):
                    abort(400)
                p = next((x for x in problems if x["id"] == selected), None)
                if any(
                    x is not p and x["source"] == source and x["number"] == number
                    for x in problems
                ):
                    return "题号已存在 / Duplicate ID", 409
                if p is None:
                    p = dict(id=uid)
                    problems.append(p)
                p.update(
                    name=name,
                    node_id=node,
                    number=number,
                    source=source,
                    url=url,
                    passed=bool(f.get("passed")),
                    note=note,
                )
            atomic_text(DATA_FILE, json.dumps(data, ensure_ascii=False))
            refresh(data)
            return redirect("/learn/personal")
    return library_page(view, nodes, problems, current)


PAGE = """<!doctype html><html data-theme="dark"><head><meta charset="utf-8">
<style>body{background:var(--page,#f4f7fb);color:var(--ink,#172134);font:15px/1.6 system-ui}form,section{padding:18px;border:1px solid var(--line,#8896ae);border-radius:14px;margin-bottom:12px}input,select,textarea,button{padding:10px;border-radius:8px;color:inherit;background:var(--surface,white);border:1px solid var(--line,#8896ae);margin:4px;max-width:95%}textarea{display:block;width:94%;min-height:110px}a{color:var(--accent,#345aac)}button{cursor:pointer}[role=alert]{padding:10px;border:1px solid currentColor;border-radius:8px}</style>
<script defer src="/static/library.js"></script></head>
<body data-section="personal"><main id="content"><a href="/learn/files">笔记与文件 / Notes</a>
<h2>本地题库 · Local library</h2>
<p role="alert" id="library-error" {% if not error %}hidden{% endif %}>{{error}}</p>
{% if view=='knowledge' %}<form method="post"><input type="hidden" name="type" value="topic"><input required name="name" maxlength="{{title_limit}}" value="{{topic_name}}" placeholder="知识点 / Topic"><select name="node">{% for n in nodes %}<option value="{{n.id}}" {% if (topic_node or node)==n.id %}selected{% endif %}>{{n.name}}</option>{% endfor %}</select><button>添加 / Add</button></form>{% endif %}
{% if current.id %}<a href="/learn/files/problem-{{current.id}}">编辑题解 / Editorial</a>{% endif %}<form method="post"><input name="name" required maxlength="{{title_limit}}" placeholder="题名 / Title" value="{{current.name}}"><select name="source">{% for s in ['Luogu','Codeforces','AtCoder','Local'] %}<option {% if current.source==s %}selected{% endif %}>{{s}}</option>{% endfor %}</select><input name="number" required placeholder="题号 / ID" value="{{current.number}}"><input name="url" type="url" placeholder="URL" value="{{current.url}}">
<select name="node">{% for n in nodes %}<option value="{{n.id}}" {% if current.get('node_id',node)==n.id %}selected{% endif %}>{{n.name}}</option>{% endfor %}</select>
<label><input name="passed" type="checkbox" {% if current.passed %}checked{% endif %}>已通过 / Solved</label><textarea name="note" maxlength="{{note_limit}}" placeholder="笔记 / Notes">
{{current.note}}</textarea><button>保存 / Save</button></form>
{% for p in problems %}<section>{{p.source}} · {{p.number}} <a href="/learn/problem/atlas/{{p.id}}">{{p.name}}</a> {% if p.passed %}✓{% endif %} · <a href="/learn/files/problem-{{p.id}}">题解 / Editorial</a></section>{% endfor %}
</main></body></html>"""
