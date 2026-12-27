"""Local problem authoring. Each draft has a Markdown statement and optional solution."""

import hashlib
import hmac
import re
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from flask import (
    abort,
    flash,
    redirect,
    render_template,
    request,
    send_file,
    session,
    url_for,
)
from studio_io import atomic_text, workspace_lock


FIELDS = {
    "title": "# ",
    "background": "## 题目背景\n\n",
    "description": "## 题目描述\n\n",
    "input": "## 输入格式\n\n",
    "output": "## 输出格式\n\n",
    "hint": "## 提示与说明\n\n",
}
MARKER = "<!-- atlas-author:"
BLOCK = re.compile(r"(?m)^<!-- atlas-author:([a-z-]+) -->\n")
FOLDER = re.compile(r"[^\\/:*?\"<>|\x00-\x1f]{1,60}--[0-9a-f]{12}")
MAX_TEXT = 250_000


def empty_draft():
    return {**{key: "" for key in FIELDS}, "samples": [{"input": "", "output": ""}]}


def fence(text):
    longest = max((len(match) for match in re.findall(r"`+", text)), default=0)
    marker = "`" * max(3, longest + 1)
    return f"{marker}\n{text}\n{marker}"


EN_FIELDS = {
    "title": "# ",
    "background": "## Background\n\n",
    "description": "## Problem statement\n\n",
    "input": "## Input format\n\n",
    "output": "## Output format\n\n",
    "hint": "## Notes and constraints\n\n",
}


ES_FIELDS = dict(zip(EN_FIELDS, ("# ", "## Contexto\n\n", "## Enunciado del problema\n\n",
                                 "## Formato de entrada\n\n", "## Formato de salida\n\n", "## Notas y restricciones\n\n")))


def statement_markdown(draft, lang="zh"):
    fields = ES_FIELDS if lang == "es" else EN_FIELDS if lang == "en" else FIELDS
    sample_label, input_label, output_label = (
        ("Ejemplo", "Entrada", "Salida") if lang == "es" else ("Sample", "Input", "Output") if lang == "en" else ("样例", "输入", "输出")
    )
    blocks = []

    def block(key, content):
        blocks.append(f"{MARKER}{key} -->\n{content}")

    for key in ("title", "background", "description", "input", "output"):
        block(key, fields[key] + draft[key])
    for number, sample in enumerate(draft["samples"], 1):
        block(
            "sample-input",
            f"## {sample_label} #{number}\n\n### {input_label}\n\n" + fence(sample["input"]),
        )
        block("sample-output", f"### {output_label}\n\n" + fence(sample["output"]))
    block("hint", fields["hint"] + draft["hint"])
    return "\n\n".join(blocks) + "\n"


def parse_statement(text):
    draft = empty_draft()
    draft["samples"] = []
    matches = list(BLOCK.finditer(text))
    if not matches or matches[0].start() != 0:
        raise ValueError("题面格式无法解析。")
    expected = ["title", "background", "description", "input", "output"]
    seen = [match.group(1) for match in matches]
    if (
        seen[:5] != expected
        or seen[-1] != "hint"
        or seen[5:-1] != ["sample-input", "sample-output"] * ((len(seen) - 6) // 2)
    ):
        raise ValueError("题面章节不完整。")
    for index, match in enumerate(matches):
        end = (
            matches[index + 1].start() - 2
            if index + 1 < len(matches)
            else len(text) - 1
        )
        value = text[match.end() : end]
        key = match.group(1)
        if key in FIELDS:
            heading = ES_FIELDS[key] if value.startswith(ES_FIELDS[key]) else FIELDS[key] if value.startswith(FIELDS[key]) else EN_FIELDS[key]
            if not value.startswith(heading):
                raise ValueError("题面标题不完整。")
            draft[key] = value[len(heading) :]
        else:
            body = value.split("\n\n", 2 if key == "sample-input" else 1)[-1]
            lines = body.split("\n")
            if (
                len(lines) < 3
                or not re.fullmatch(r"`{3,}", lines[0])
                or lines[-1] != lines[0]
            ):
                raise ValueError("样例格式不完整。")
            content = "\n".join(lines[1:-1])
            if key == "sample-input":
                draft["samples"].append({"input": content, "output": ""})
            else:
                draft["samples"][-1]["output"] = content
    return draft


def get_draft(form):
    draft = {
        key: form.get(key, "").replace("\r\n", "\n").replace("\r", "\n")
        for key in FIELDS
    }
    draft["title"] = draft["title"].strip()
    inputs, outputs = form.getlist("sample_input"), form.getlist("sample_output")
    if len(inputs) != len(outputs) or len(inputs) > 50:
        raise ValueError("样例数量无效（最多 50 组）。")
    draft["samples"] = [
        {
            "input": inp.replace("\r\n", "\n").replace("\r", "\n"),
            "output": out.replace("\r\n", "\n").replace("\r", "\n"),
        }
        for inp, out in zip(inputs, outputs)
        if inp or out
    ]
    content = [draft[key] for key in FIELDS] + [
        v for sample in draft["samples"] for v in sample.values()
    ]
    if not draft["title"] or len(draft["title"]) > 100 or "\n" in draft["title"]:
        raise ValueError("请输入 1–100 字的单行题目名称。")
    if (
        any(MARKER in value or "\x00" in value for value in content)
        or sum(map(len, content)) > MAX_TEXT
    ):
        raise ValueError("题面过长或包含保留标记，请调整后保存。")
    return draft


def revision(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else ""


def register_authoring(app, host):
    def root():
        base = Path(host["BASE_DIR"]).resolve()
        target = base / "authored-problems"
        if target.resolve() != target or (
            target.is_file() and target.stat().st_nlink > 1
        ):
            abort(403)
        return target

    def local():
        if urlsplit("//" + request.host).hostname not in (
            "localhost",
            "127.0.0.1",
            "::1",
        ):
            abort(403)

    def csrf():
        return session.setdefault("atlas_authoring_csrf", secrets.token_urlsafe(24))

    def verify():
        local()
        if not hmac.compare_digest(
            request.form.get("csrf", "").encode(), csrf().encode()
        ):
            abort(403)

    def folder(key):
        if not FOLDER.fullmatch(key):
            abort(404)
        path = root() / key
        if path.resolve() != path or not path.is_dir():
            abort(404)
        return path

    def document(path, name):
        target = path / name
        if target.resolve() != target or (
            target.is_file() and target.stat().st_nlink > 1
        ):
            abort(403)
        return target

    def listing():
        rows = []
        if root().exists():
            for path in root().iterdir():
                if (
                    not FOLDER.fullmatch(path.name)
                    or path.resolve() != path
                    or not path.is_dir()
                ):
                    continue
                try:
                    statement = document(path, "problem.md")
                    draft = parse_statement(statement.read_text(encoding="utf-8"))
                    solution = document(path, "solution.md")
                    rows.append(
                        {
                            "key": path.name,
                            "title": draft["title"],
                            "updated": max(
                                statement.stat().st_mtime,
                                solution.stat().st_mtime if solution.exists() else 0,
                            ),
                            "has_solution": solution.exists(),
                        }
                    )
                except (OSError, ValueError):
                    continue
        return sorted(rows, key=lambda row: row["updated"], reverse=True)

    def view(key=None, draft=None, error=None, status=200, solution_override=None):
        path = folder(key) if key else None
        problem = document(path, "problem.md") if path else None
        solution = document(path, "solution.md") if path else None
        if draft is None:
            draft = (
                parse_statement(problem.read_text(encoding="utf-8"))
                if problem
                else empty_draft()
            )
        return render_template(
            "authoring.html",
            page="authoring",
            demo=bool(app.config.get("ATLAS_DEMO")),
            csrf=csrf(),
            rows=listing(),
            draft=draft,
            key=key,
            error=error,
            conflict=status == 409,
            problem_revision=revision(problem) if problem else "",
            solution_revision=revision(solution) if solution else "",
            solution=solution_override
            if solution_override is not None
            else solution.read_text(encoding="utf-8")
            if solution and solution.exists()
            else "",
            storage=str(path or root()),
            statement_uri=host["obsidian_uri"](problem) if path else "",
            solution_uri=host["obsidian_uri"](solution)
            if path and solution.exists()
            else "",
        ), status

    app.extensions["authored_list"] = listing
    app.extensions["authored_folder"] = folder

    @app.get("/learn/authoring")
    def authoring_home():
        local()
        return view()

    @app.get("/learn/authoring/<key>")
    def authoring_edit(key):
        local()
        try:
            return view(key)
        except (OSError, ValueError):
            abort(422, "题面 Markdown 无法读取或格式已改变。")

    @app.post("/learn/authoring/preview")
    def preview():
        verify()
        try:
            text = BLOCK.sub("", statement_markdown(get_draft(request.form), request.form.get("lang")))
            return app.response_class(text, mimetype="text/plain")
        except ValueError as exc:
            return app.response_class(str(exc), status=400, mimetype="text/plain")

    @app.post("/learn/authoring/save")
    def authoring_save():
        verify()
        key = request.form.get("key") or None
        try:
            draft = get_draft(request.form)
        except ValueError as exc:
            raw = {key: request.form.get(key, "") for key in FIELDS}
            raw["samples"] = [
                {"input": a, "output": b}
                for a, b in zip(
                    request.form.getlist("sample_input"),
                    request.form.getlist("sample_output"),
                )
            ]
            return view(key, raw, str(exc), 400)
        with workspace_lock(host["BASE_DIR"]):
            if key:
                path = folder(key)
                target = document(path, "problem.md")
                if revision(target) != request.form.get("revision"):
                    return view(
                        key,
                        draft,
                        "题面已在其他窗口修改。请复制当前内容并重新打开题目。",
                        409,
                    )
            else:
                root().mkdir(exist_ok=True)
                name = (
                    re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", draft["title"])
                    .strip(" .")[:48]
                    .strip(" .")
                    or "题目"
                )
                key = name + "--" + secrets.token_hex(6)
                path = root() / key
                path.mkdir()
                target = document(path, "problem.md")
            atomic_text(target, statement_markdown(draft, request.form.get("lang")))
        flash("题面已保存。可继续编辑题解。")
        return redirect(url_for("authoring_edit", key=key))

    @app.post("/learn/authoring/<key>/solution")
    def authoring_solution(key):
        verify()
        value = (
            request.form.get("solution", "").replace("\r\n", "\n").replace("\r", "\n")
        )
        if len(value) > MAX_TEXT or "\x00" in value:
            return view(
                key,
                error="题解过长或包含无效字符。",
                status=400,
                solution_override=value,
            )
        with workspace_lock(host["BASE_DIR"]):
            path = folder(key)
            target = document(path, "solution.md")
            if revision(target) != request.form.get("revision"):
                return view(
                    key,
                    error="题解已在其他窗口修改。请复制当前内容并重新打开题目。",
                    status=409,
                    solution_override=value,
                )
            atomic_text(target, value)
        flash("题解已保存，与当前题目关联。")
        return redirect(url_for("authoring_edit", key=key) + "#solution-editor")

    @app.get("/learn/authoring/<key>/download/<kind>")
    def authoring_download(key, kind):
        local()
        if kind not in ("problem", "solution"):
            abort(404)
        target = document(folder(key), kind + ".md")
        if not target.is_file():
            abort(404)
        return send_file(
            target,
            as_attachment=True,
            download_name=target.name,
            mimetype="text/markdown",
        )
