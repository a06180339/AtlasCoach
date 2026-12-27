"""Local Markdown documents. Only app-owned IDs can be read or written."""

import hmac
import re
import secrets
from datetime import datetime
from pathlib import Path
from flask import abort, flash, redirect, render_template, request, session, url_for
from studio_io import atomic_text, workspace_lock
from studio import revision, MAX_TEXT

DOC = re.compile(r"(note|problem|topic)-([0-9a-f]{32}|root|math|graphs|dp|ds)")


def register_notes(app, host):
    def folder(archived=False):
        root = Path(host["BASE_DIR"]).resolve()
        target = root / "notes"
        if archived:
            target = target / "archive"
        if target.resolve() != target:
            abort(403)
        return target

    def document(key, archived=False):
        if not DOC.fullmatch(key):
            abort(404)
        path = folder(archived) / (key + ".md")
        if path.resolve() != path:
            abort(403)
        if path.exists() and (not path.is_file() or path.stat().st_nlink > 1):
            abort(403)
        return path

    @app.get("/learn/files")
    @app.route("/learn/files/<key>", methods=["GET", "POST"])
    def notebook(key=None):
        data = host["load_data"]()
        problems = data["problems"]
        nodes = data["nodes"]
        owners = {
            "problem-" + p["id"]: p["number"] + " · " + p["name"] for p in problems
        }
        owners.update({"topic-" + n["id"]: n["name"] for n in nodes})
        csrf = session.setdefault("notes_token", secrets.token_urlsafe(24))
        archived = request.args.get("type") == "archive"
        if key == "new":
            return redirect(url_for("notebook", key="note-" + secrets.token_hex(16)))
        current = document(key, archived) if key else None
        if (
            key
            and not current.exists()
            and (archived or (not key.startswith("note-") and key not in owners))
        ):
            abort(404)
        if request.method == "POST":
            f = request.form
            if not hmac.compare_digest(f.get("csrf", "").encode(), csrf.encode()):
                abort(403)
            text = f.get("text", "").replace("\r\n", "\n").replace("\r", "\n")
            if not text.strip() or len(text) > MAX_TEXT or "\x00" in text:
                abort(400)
            with workspace_lock(host["BASE_DIR"]):
                if f.get("revision") != revision(current):
                    return render_template(
                        "notebook.html", conflict=text, key=key, archived=archived
                    ), 409
                action = f.get("action", "save")
                if action == "toggle":
                    other = document(key, not archived)
                    if not current.exists() or other.exists():
                        abort(409)
                    other.parent.mkdir(parents=True, exist_ok=True)
                    current.rename(other)
                    return redirect(
                        url_for("notebook", key=key, type="" if archived else "archive")
                    )
                if archived or action != "save":
                    abort(400)
                if document(key, True).exists():
                    return render_template(
                        "notebook.html", conflict=text, key=key, archived=True
                    ), 409
                atomic_text(current, text)
            flash("笔记已保存")
            return redirect(url_for("notebook", key=key))
        if (
            key
            and not archived
            and not current.exists()
            and document(key, True).exists()
        ):
            return redirect(url_for("notebook", key=key, type="archive"))
        q = request.args.get("q", "").strip().casefold()
        category = request.args.get("type", "")
        rows = []
        warnings = 0
        for path in folder(archived).glob("*.md"):
            if not DOC.fullmatch(path.stem) or path.resolve() != path:
                continue
            kind = path.stem.split("-")[0]
            if category and not archived and category != kind:
                continue
            try:
                stat = path.stat()
                if stat.st_nlink != 1 or stat.st_size > 4 * MAX_TEXT:
                    warnings += 1
                    continue
                body = path.read_text("utf8")
            except (OSError, UnicodeError):
                warnings += 1
                continue
            title = body.strip().split("\n")[0].lstrip("# ")[:100] or path.stem
            topic = owners.get(path.stem, "")
            if q and q not in (body + " " + topic).casefold():
                continue
            rows.append(
                dict(
                    title=title,
                    kind=kind,
                    info=topic,
                    mtime=stat.st_mtime,
                    href=url_for("notebook", key=path.stem, type=category, q=q),
                    selected=key == path.stem,
                )
            )
        if category in ("", "studio"):
            for item in app.extensions["authored_list"]():
                if q and q not in item["title"].casefold():
                    continue
                rows.append(
                    dict(
                        title=item["title"],
                        kind="studio",
                        info="题面 · 题解" if item["has_solution"] else "题面",
                        href=url_for("authoring_edit", key=item["key"]),
                        mtime=item["updated"],
                    )
                )
        rows.sort(key=lambda row: row["mtime"], reverse=True)
        for row in rows:
            row["date"] = datetime.fromtimestamp(row["mtime"]).strftime("%Y-%m-%d")
        text = ""
        rev = ""
        if current and current.exists():
            if current.stat().st_size > MAX_TEXT * 4:
                abort(413)
            raw = current.read_bytes()
            import hashlib

            rev = hashlib.sha256(raw).hexdigest()
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeError:
                abort(422)
        elif key and key in owners:
            text = "# " + owners[key] + "\n\n"
        return render_template(
            "notebook.html",
            page="files",
            rows=rows,
            category=category,
            q=q,
            archived=archived,
            nodes=nodes,
            problems=problems,
            owners=owners,
            warnings=warnings,
            key=key,
            text=text,
            revision=rev,
            csrf=csrf,
            storage=folder(),
            obsidian=host["obsidian_uri"](current) if rev else "",
        )
