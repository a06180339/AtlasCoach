"""Small local library for installations without a Study directory."""

from pathlib import Path
import json, os, re, threading, uuid
from urllib.parse import urlsplit
from flask import Flask, request, render_template_string, redirect, abort

app = Flask("atlas_workspace")
BASE_DIR = Path(os.environ["LOCALAPPDATA"]) / "AtlasCoach" / "library"
DATA_FILE = BASE_DIR / "data.json"
BANK = BASE_DIR / "problem_bank.json"
lock = threading.RLock()


def atomic_text(path, text):
    temp = path.with_suffix("." + uuid.uuid4().hex)
    temp.write_text(text, encoding="utf-8")
    temp.replace(path)


def load_data():
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def initialize():
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    with lock:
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


@app.route("/learn/<path:view>", methods=["GET", "POST"])
def library(view):
    selected = view.split("/")[-1]
    with lock:
        data = load_data()
        nodes = data["nodes"]
        problems = data["problems"]
        if request.method == "POST":
            f = request.form
            name = f.get("name", "").strip()[:150]
            uid = uuid.uuid4().hex
            node = f.get("node", "root")
            if not name or not any(n["id"] == node for n in nodes):
                abort(400)
            if f.get("type") == "topic":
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
                    note=f.get("note", "")[:50000],
                )
            atomic_text(DATA_FILE, json.dumps(data, ensure_ascii=False))
            refresh(data)
            return redirect("/learn/personal")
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
        current=next((p for p in problems if p["id"] == selected), {}),
        node=request.args.get("node", "root"),
    )


PAGE = """<!doctype html><html data-theme="dark"><head><meta charset="utf-8">
<style>body{background:var(--page,#f4f7fb);color:var(--ink,#172134);font:15px/1.6 system-ui}form,section{padding:18px;border:1px solid var(--line,#8896ae);border-radius:14px;margin-bottom:12px}input,select,textarea,button{padding:10px;border-radius:8px;color:inherit;background:var(--surface,white);border:1px solid var(--line,#8896ae);margin:4px;max-width:95%}textarea{display:block;width:94%;min-height:110px}a{color:var(--accent,#345aac)}button{cursor:pointer}</style></head>
<body data-section="personal"><main id="content">
<h2>本地题库 · Local library</h2>
{% if view=='knowledge' %}<form method="post"><input type="hidden" name="type" value="topic"><input required name="name" placeholder="知识点 / Topic"><select name="node">{% for n in nodes %}<option value="{{n.id}}" {% if node==n.id %}selected{% endif %}>{{n.name}}</option>{% endfor %}</select><button>添加 / Add</button></form>{% endif %}
<form method="post"><input name="name" required placeholder="题名 / Title" value="{{current.name}}"><select name="source">{% for s in ['Luogu','Codeforces','AtCoder','Local'] %}<option {% if current.source==s %}selected{% endif %}>{{s}}</option>{% endfor %}</select><input name="number" required placeholder="题号 / ID" value="{{current.number}}"><input name="url" type="url" placeholder="URL" value="{{current.url}}">
<select name="node">{% for n in nodes %}<option value="{{n.id}}" {% if current.get('node_id',node)==n.id %}selected{% endif %}>{{n.name}}</option>{% endfor %}</select>
<label><input name="passed" type="checkbox" {% if current.passed %}checked{% endif %}>已通过 / Solved</label><textarea name="note" placeholder="笔记 / Notes">{{current.note}}</textarea><button>保存 / Save</button></form>
{% for p in problems %}<section>{{p.source}} · {{p.number}} <a href="/learn/problem/atlas/{{p.id}}">{{p.name}}</a> {% if p.passed %}✓{% endif %}</section>{% endfor %}
</main></body></html>"""
