"""Read-only practice insights from Atlas and desktop judge snapshots."""

from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache, wraps
import json
import math
from pathlib import Path
import re
from urllib.parse import urlsplit

from flask import jsonify, request


PREFIX = "/desktop/api/insights"
LUOGU_BANDS = json.loads(
    Path(__file__).with_name("luogu.json").read_text(encoding="utf-8")
)
SOURCES = {
    "luogu": "Luogu",
    "codeforces": "Codeforces",
    "cf": "Codeforces",
    "atcoder": "AtCoder",
    "at": "AtCoder",
}
JUDGES = ("Luogu", "Codeforces", "AtCoder")
WEEK_DAYS = 7
WEAKNESS_DAYS = 90
MIN_WEAKNESS_PROBLEMS = 3
ATCODER_TASK = re.compile(r"[a-z0-9_-]+", re.I)
BANK_FIELDS = (
    "id",
    "source",
    "number",
    "title",
    "url",
    "difficulty",
    "difficulty_scale",
    "knowledge_tags",
    "thinking_tags",
)
AC = {"OK", "AC", "ACCEPTED"}
REJECTED = {
    "REJECTED",
    "WRONG_ANSWER",
    "TIME_LIMIT_EXCEEDED",
    "MEMORY_LIMIT_EXCEEDED",
    "RUNTIME_ERROR",
    "COMPILATION_ERROR",
    "PRESENTATION_ERROR",
    "IDLENESS_LIMIT_EXCEEDED",
    "CHALLENGED",
    "OUTPUT_LIMIT_EXCEEDED",
    "SECURITY_VIOLATED",
    "WA",
    "TLE",
    "MLE",
    "RE",
    "CE",
    "PE",
    "OLE",
}
CF_ATLAS_TAGS = {
    "binary search": ("二分", "二分查找", "二分答案"),
    "data structures": ("数据结构",),
    "dfs and similar": ("深度优先搜索", "DFS"),
    "divide and conquer": ("分治",),
    "dp": ("动态规划",),
    "dsu": ("并查集",),
    "geometry": ("计算几何", "几何"),
    "graphs": ("图论",),
    "greedy": ("贪心",),
    "math": ("数学",),
    "number theory": ("数论",),
    "shortest paths": ("最短路",),
    "strings": ("字符串",),
    "trees": ("树", "树论"),
}


def read_object(path):
    try:
        with path.open(encoding="utf-8-sig") as file:
            data = json.load(file)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def signature(path):
    try:
        stat = path.stat()
        return stat.st_mtime_ns, stat.st_size, stat.st_ino
    except OSError:
        return None


def load_day(value):
    try:
        if type(value) in (int, float):
            return datetime.fromtimestamp(value, tz=timezone.utc).date()
        if isinstance(value, str):
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return (
                parsed.astimezone(timezone.utc).date()
                if parsed.tzinfo
                else parsed.date()
            )
    except (OSError, ValueError, OverflowError):
        pass
    return None


def strings(value):
    return (
        [x for x in value if isinstance(x, str) and x.strip()]
        if isinstance(value, list)
        else []
    )


def fields(row, names):
    return {name: row[name] for name in names if name in row}


def objects(value):
    return (
        (row for row in value if isinstance(row, dict))
        if isinstance(value, list)
        else ()
    )


def difficulty(value):
    return value if type(value) in (int, float) and math.isfinite(value) else None


def record_solve(solves, key, day):
    previous = solves.get(key)
    if key not in solves or (day is not None and (previous is None or day < previous)):
        solves[key] = day


def judge_for(key):
    return "Codeforces" if key[0].startswith("Codeforces") else key[0]


class Insights:
    def __init__(self, atlas, state_dir, bank):
        self.base = Path(atlas.BASE_DIR)
        self.atlas_path = Path(atlas.DATA_FILE)
        self.state_dir = Path(state_dir)
        self.bank_api = bank
        self.bank_path = self.base / "problem_bank.json"
        self.load_bank = lru_cache(maxsize=1)(self._load_bank)
        self.analysis = lru_cache(maxsize=2)(self._analysis)
        self.dashboard_data = lru_cache(maxsize=2)(self._dashboard_data)

    def _load_bank(self, stamp):
        data = read_object(self.bank_path) if stamp else None
        rows = [
            fields(row, BANK_FIELDS)
            for row in objects((data or {}).get("problems"))
            if all(
                isinstance(row.get(k), str) for k in ("id", "number", "source", "title")
            )
        ]
        for row in rows:
            row["knowledge_tags"] = [
                self.bank_api.clean_tag(tag)
                for tag in strings(row.get("knowledge_tags"))
            ]
            row["thinking_tags"] = strings(row.get("thinking_tags"))
            row["difficulty"] = difficulty(row.get("difficulty"))
        return rows, data is not None

    def key_from_url(self, value):
        try:
            url = urlsplit(str(value or "").strip())
            host = (url.hostname or "").removeprefix("www.")
            if (
                url.scheme not in ("http", "https")
                or url.username
                or url.password
                or url.port not in (None, 80, 443)
                or host not in ("codeforces.com", "luogu.com.cn", "atcoder.jp")
            ):
                return None
            if host == "codeforces.com":
                gym = re.fullmatch(
                    r"/gym/(\d+)/problem/([A-Za-z]\d*)/?", url.path, re.I
                )
                if gym:
                    return "Codeforces Gym", (gym[1] + gym[2]).upper()
                acmsguru = re.fullmatch(
                    r"/problemsets/acmsguru/problem/999/(\d+)/?", url.path, re.I
                )
                if acmsguru:
                    return "Codeforces acmsguru", acmsguru[1]
            if host == "atcoder.jp":
                task = re.fullmatch(
                    r"/contests/[A-Za-z0-9_-]+/tasks/([^/]+)/?", url.path, re.I
                )
                return self.key("AtCoder", task[1]) if task else None
            return self.bank_api.key_from_url(f"https://{host}{url.path}")
        except ValueError:
            return None

    def key(self, source, number):
        if source == "AtCoder":
            return (
                (source, number.lower())
                if isinstance(number, str) and ATCODER_TASK.fullmatch(number)
                else None
            )
        try:
            return source, self.bank_api.normalize_number(source, number)
        except ValueError:
            return None

    def history_key(self, source, problem):
        key = self.key_from_url(problem.get("url"))
        if key:
            return key if judge_for(key) == source else None
        number = (
            problem.get("number") or problem.get("pid") or problem.get("problem_id")
        )
        if source == "Codeforces":
            contest = problem.get("contest_id") or problem.get("contestId")
            index = problem.get("index")
            problemset = problem.get("problemset_name") or problem.get("problemsetName")
            if problemset == "acmsguru" and isinstance(index, str) and index.isdigit():
                return "Codeforces acmsguru", index
            if not number and contest and index:
                number = f"{contest}{index}"
            if type(contest) is int and contest >= 100000:
                ordinary = self.key(source, number)
                return ("Codeforces Gym", ordinary[1]) if ordinary else None
        return self.key(source, number)

    def history_snapshot(self, snapshot, source, today):
        data = snapshot or {}
        submissions, seen = [], set()
        for row in objects(data.get("submissions")):
            problem = (
                row.get("problem") if isinstance(row.get("problem"), dict) else row
            )
            key = self.history_key(source, problem)
            if not key:
                continue
            at = load_day(
                row.get(
                    "submitted_at",
                    row.get("creationTimeSeconds", row.get("submittedAt")),
                )
            )
            if at is not None and at > today:
                continue
            verdict = (
                str(row.get("verdict") or row.get("status") or "")
                .upper()
                .replace(" ", "_")
            )
            if verdict not in AC | REJECTED:
                continue
            if row.get("id") is not None:
                identity = str(row["id"])
                if identity in seen:
                    continue
                seen.add(identity)
            submissions.append(
                (
                    key,
                    at,
                    verdict in AC,
                    strings(problem.get("tags") or row.get("tags")),
                )
            )
        accepted = {}
        for row in objects(data.get("solved")):
            key = self.history_key(source, row)
            if key:
                at = load_day(row.get("solved_at"))
                if at is None or at <= today:
                    record_solve(accepted, key, at)
        for key, at, passed, _ in submissions:
            if passed:
                record_solve(accepted, key, at)
        return submissions, accepted

    def stamps(self):
        stamp = tuple(
            signature(path)
            for path in (
                self.atlas_path,
                self.bank_path,
                self.state_dir / "cf.json",
                self.state_dir / "atcoder.json",
                self.state_dir / "luogu.json",
                self.state_dir / "sync-settings.json",
            )
        )
        return stamp, datetime.now(timezone.utc).date()

    def snapshots(self):
        return self.analysis(*self.stamps())

    def _dashboard_data(self, stamp, today):
        data = self.analysis(stamp, today)
        return {
            **fields(
                data,
                (
                    "summary",
                    "quality",
                    "weekly",
                    "previous_week",
                    "activity",
                    "rating_history",
                    "upsolve",
                    "groups",
                    "by_source",
                    "coverage",
                    "weaknesses",
                ),
            ),
            "recommendations": self.recommend(
                data["catalog"],
                data["weaknesses"],
                data["atlas_nodes"],
                data["solved_keys"],
                data["reported_solves"],
            ),
        }

    def _analysis(self, stamp, today):
        atlas = read_object(self.atlas_path)
        cf = read_object(self.state_dir / "cf.json")
        atcoder = read_object(self.state_dir / "atcoder.json")
        luogu = read_object(self.state_dir / "luogu.json")
        settings = read_object(self.state_dir / "sync-settings.json")
        if settings is not None:
            cf = matching_account(cf, settings.get("handle", (cf or {}).get("handle")))
            atcoder = matching_account(
                atcoder, settings.get("atcoder_handle", (atcoder or {}).get("handle"))
            )
            luogu = matching_account(
                luogu, settings.get("luogu_uid", (luogu or {}).get("handle"))
            )
        elif stamp[5] is not None:
            cf = atcoder = luogu = None
        if not isinstance((luogu or {}).get("solved"), list):
            luogu = None

        nodes = list(objects((atlas or {}).get("nodes")))
        rows, bank_available = self.load_bank(stamp[1])
        personal = list(objects((atlas or {}).get("problems")))
        bank_by_key = {(row["source"], row["number"]): row for row in rows}
        clean_tag = self.bank_api.clean_tag
        bank_tags = {tag for row in rows for tag in row["knowledge_tags"]}
        graph, tag_nodes = knowledge_graph(
            nodes, (atlas or {}).get("knowledge_edges"), clean_tag
        )
        by_id = {node["id"]: node for node in graph["nodes"]}

        tags, atlas_passes = defaultdict(set), {}
        for row in personal:
            key = self.key_from_url(row.get("url"))
            if not key:
                continue
            for node_id in [row.get("node_id"), *strings(row.get("node_ids"))]:
                node = by_id.get(node_id)
                if node and node["group"] and node_id != row.get("legacy_node_id"):
                    tags[canonical_key(key)].add(clean_tag(node["name"]))
            status = row.get("status") or ("passed" if row.get("passed") else "pending")
            if status == "passed":
                at = load_day(row.get("pass_time"))
                if at is None or at <= today:
                    record_solve(atlas_passes, key, at)

        snapshots = {"Luogu": luogu, "Codeforces": cf, "AtCoder": atcoder}
        luogu_atlas = {key: at for key, at in atlas_passes.items() if key[0] == "Luogu"}
        dated = (luogu or {}).get("authenticated") is True and (settings or {}).get(
            "luogu_cookie"
        ) is True
        luogu_rows, luogu_public = self.history_snapshot(
            luogu if dated else {"solved": (luogu or {}).get("solved")}, "Luogu", today
        )
        if luogu and not dated:
            luogu = {k: v for k, v in luogu.items() if k != "submissions"}
            snapshots["Luogu"] = luogu
        luogu_solves = dict(luogu_public)
        for key, at in luogu_atlas.items():
            record_solve(luogu_solves, key, at)
        history = {
            "Luogu": (luogu_rows, luogu_solves),
            "Codeforces": self.history_snapshot(cf, "Codeforces", today),
            "AtCoder": self.history_snapshot(atcoder, "AtCoder", today),
        }
        submissions, reported_solves = [], {}
        for source, (observed, known) in history.items():
            submissions.extend(observed)
            reported_solves.update(known)
            for key, _, _, official in observed:
                for tag in official:
                    aliases = (
                        CF_ATLAS_TAGS.get(tag.casefold(), ())
                        if source == "Codeforces"
                        else ()
                    )
                    mapped = next(
                        (
                            name
                            for name in aliases
                            if clean_tag(name) in tag_nodes
                            or clean_tag(name) in bank_tags
                        ),
                        tag,
                    )
                    tags[canonical_key(key)].add(clean_tag(mapped))

        # Judge rows retain their native platform. The headline combines mirrors of the same task.
        solved = {}
        for key, at in reported_solves.items():
            record_solve(solved, canonical_key(key), at)
        attempts = {canonical_key(row[0]) for row in submissions}
        for key in attempts | set(solved):
            for alias in aliases_for(key):
                tags[key].update(
                    (bank_by_key.get(alias) or {}).get("knowledge_tags", [])
                )

        recent_start = today - timedelta(days=WEEK_DAYS - 1)
        period_submissions = rows_since(submissions, recent_start)
        recent_solves = solves_since(solved, recent_start)
        weekly = weekly_report(period_submissions, recent_solves, recent_start, today)
        by_source = [
            source_report(
                source,
                snapshots[source],
                *history[source],
                tags,
                recent_start,
                today,
                atlas_luogu=source == "Luogu"
                and isinstance((atlas or {}).get("problems"), list),
            )
            for source in JUDGES
        ]
        for report in by_source:
            source = report["source"]
            observed, known = history[source]
            report["quality"] = training_quality(
                report["weekly"], rows_since(observed, recent_start)
            )
            report["calibration"] = calibration(
                self, source, observed, known, bank_by_key, snapshots[source], today
            )
        solved_keys = {
            alias
            for key in set(solved) | set(atlas_passes)
            for alias in aliases_for(key)
        }
        metadata = self.observed_problems(snapshots, bank_by_key)
        rating_history = cf_rating_history(cf, today)
        practice = weakness_rows(submissions, reported_solves, tags, today)
        for row in practice:
            row["problems"] = [
                problem_details(key, metadata) for key in row.pop("problem_keys")
            ]
        coverage = {
            "atlas_available": atlas is not None,
            "bank_available": bank_available,
            "codeforces_available": cf is not None,
            "atcoder_available": atcoder is not None,
            "luogu_available": luogu is not None,
            "atlas_passes": len(atlas_passes),
            "luogu_submissions_available": dated,
            "luogu_atlas_passes": len(luogu_atlas),
            "luogu_public_passes": len(luogu_public) if luogu is not None else None,
            "codeforces_submissions": len(history["Codeforces"][0]),
            "atcoder_submissions": len(history["AtCoder"][0]),
            "luogu_submissions": len(luogu_rows) if dated else None,
            "tagged_attempts": sum(bool(tags[key]) for key in attempts),
            "unknown_outcomes": len(set(solved) - attempts),
            "window_days": WEAKNESS_DAYS,
            "minimum_problems": MIN_WEAKNESS_PROBLEMS,
            "sources_note": "洛谷完成量合并 Atlas 本地记录及当前账号的公开通过题目。公开列表中无日期的题目计入累计通过。"
            "洛谷仅在 Cookie 模式统计近 90 天提交。汇总会合并已知镜像题。",
        }
        groups = group_stats(
            graph, tag_nodes, rows, tags, attempts, set(solved), history, by_source
        )
        return {
            "summary": {
                "attempted": len(attempts),
                "solved": len(solved),
                "submissions": len(submissions),
                "bank_size": len(rows),
            },
            "weekly": weekly,
            "quality": training_quality(weekly, period_submissions),
            "previous_week": previous_week(submissions, solved, recent_start),
            "activity": annual_activity(submissions, solved, today),
            "rating_history": rating_history,
            "upsolve": upsolve_rows(submissions, solved_keys, metadata, rating_history),
            "weaknesses": practice,
            "coverage": coverage,
            "graph": graph,
            "groups": groups,
            "by_source": by_source,
            "catalog": rows,
            "atlas_nodes": nodes,
            "reported_solves": set(reported_solves),
            "solved_keys": solved_keys,
        }

    def observed_problems(self, snapshots, bank):
        metadata = dict(bank)
        for source, snapshot in snapshots.items():
            for entry in objects((snapshot or {}).get("submissions")):
                row = (
                    entry.get("problem")
                    if isinstance(entry.get("problem"), dict)
                    else entry
                )
                key = self.history_key(source, row)
                if not key:
                    continue
                url = row.get("url")
                title = row.get("name") or row.get("title")
                details = metadata.get(key, {})
                metadata[key] = {
                    "title": details.get("title")
                    or (title if isinstance(title, str) else key[1]),
                    "url": (
                        url
                        if url and self.key_from_url(url) == key
                        else details.get("url")
                    ),
                    "difficulty": (
                        difficulty(
                            row.get("rating")
                            if source == "Codeforces"
                            else row.get("difficulty")
                        )
                        or details.get("difficulty")
                    ),
                }
        return metadata

    def recommend(self, rows, weaknesses, nodes, solved, reported_solves):
        tags = Counter(
            (row["source"], tag) for row in rows for tag in row["knowledge_tags"]
        )
        choices = {}
        for row in weaknesses:
            source, tag = row["source"], row["tag"]
            if tags[source, tag]:
                choices.setdefault((source, tag), row["reason"])
        if len(choices) < 2:
            practiced = Counter(
                (row["source"], tag)
                for row in rows
                if (row["source"], row["number"]) in reported_solves
                for tag in row["knowledge_tags"]
                if tags[row["source"], tag] >= 5
            )
            for key, _ in practiced.most_common(3):
                choices.setdefault(key, "根据本机保存的通过记录，继续练习这个主题。")
        result = []
        for (source, tag), reason in list(choices.items())[:2]:
            try:
                ranked = self.bank_api.recommend(
                    rows,
                    [tag],
                    [],
                    known=solved,
                    nodes=nodes,
                    limit=3,
                    mode="consolidate",
                    tag_expansion="aliases",
                    candidate_filter=lambda row: row["source"] == source,
                )
            except (KeyError, ValueError, TypeError):
                continue
            for ranked_row in ranked:
                row = ranked_row["problem"]
                if any(old["id"] == row["id"] for old in result):
                    continue
                result.append(
                    {
                        **public_problem(row, solved, show_tags=False),
                        "topic": tag,
                        "reason": reason,
                        "basis": "atlas-local-rank-v2",
                        "evidence_source": source,
                        "fit": "metadata_candidate",
                    }
                )
        return result[:4]


def matching_account(snapshot, handle):
    cached = (snapshot or {}).get("handle")
    if (
        isinstance(handle, str)
        and handle
        and isinstance(cached, str)
        and handle.casefold() == cached.casefold()
    ):
        return snapshot
    return None


def canonical_key(key):
    source, number = key
    if source == "Luogu" and re.fullmatch(r"CF[1-9]\d*[A-Z]\d*", number):
        return "Codeforces", number[2:]
    if source == "Luogu" and number.startswith("AT_"):
        return "AtCoder", number[3:].lower()
    return key


def aliases_for(key):
    source, number = canonical_key(key)
    if source == "Codeforces":
        return {(source, number), ("Luogu", "CF" + number)}
    if source == "AtCoder":
        return {(source, number), ("Luogu", "AT_" + number)}
    return {key}


def knowledge_graph(nodes, relations, clean_tag):
    index = {
        n["id"]: n
        for n in nodes
        if isinstance(n.get("id"), str) and isinstance(n.get("name"), str)
    }
    graph_nodes, edges = [], []
    labels = defaultdict(set)
    counts = Counter()
    for node_id, node in index.items():
        parent = node.get("parent")
        cursor, group, seen = node_id, None, set()
        while cursor in index and cursor not in seen:
            seen.add(cursor)
            previous = index[cursor].get("parent")
            if previous not in index:
                group = None if cursor == node_id else group
                break
            group, cursor = cursor, previous
        graph_nodes.append(
            {
                "id": node_id,
                "name": node["name"],
                "group": group,
                "topic": node.get("topic_id"),
                "kind": node.get("kind"),
            }
        )
        if group:
            counts[group] += 1
            for label in [node["name"], *strings(node.get("aliases"))]:
                labels[clean_tag(label)].add(group)
        if parent in index:
            edges.append({"source": parent, "target": node_id, "kind": "taxonomy"})
    for edge in objects(relations):
        if (
            edge.get("source") in index
            and edge.get("target") in index
            and edge.get("type")
            in ("prerequisite", "uses", "extends", "alternative", "related")
        ):
            edges.append(
                {
                    "source": edge["source"],
                    "target": edge["target"],
                    "kind": edge["type"],
                }
            )
    groups = [
        {"id": key, "name": index[key]["name"], "count": count}
        for key, count in counts.items()
    ]
    return {"nodes": graph_nodes, "edges": edges, "groups": groups}, {
        tag: next(iter(matches)) for tag, matches in labels.items() if len(matches) == 1
    }


def group_stats(graph, group_for_tag, rows, tags, attempted, solved, history, reports):
    def groups_for(labels):
        return {group_for_tag[tag] for tag in labels if tag in group_for_tag}

    catalog = Counter()
    for row in rows:
        catalog.update(
            (row["source"], group) for group in groups_for(row["knowledge_tags"])
        )
    assigned = {key: groups_for(labels) for key, labels in tags.items()}

    def counts(keys):
        return Counter(
            group for key in keys for group in assigned.get(canonical_key(key), ())
        )

    attempted_totals, solved_totals = counts(attempted), counts(solved)
    source_counts = {}
    for report in reports:
        source = report["source"]
        submissions, known = history[source]
        attempted_counts = counts({key for key, *_ in submissions})
        source_counts[source] = (report, attempted_counts, counts(known))
    return [
        {
            **group,
            "bank_count": sum(catalog[source, group["id"]] for source in JUDGES),
            "attempted": attempted_totals[group["id"]],
            "solved": solved_totals[group["id"]],
            "by_source": [
                {
                    "source": source,
                    "bank_count": catalog[source, group["id"]],
                    "attempted": attempts[group["id"]]
                    if report["submissions_available"]
                    else None,
                    "solved": solves[group["id"]] if report["available"] else None,
                }
                for source, (report, attempts, solves) in source_counts.items()
            ],
        }
        for group in graph["groups"]
    ]


def weakness_rows(submissions, accepted, tags, today):
    start = today - timedelta(days=WEAKNESS_DAYS - 1)
    topics, rejected = defaultdict(set), {}
    for key, at, passed, _ in submissions:
        if at and at >= start:
            if not passed:
                rejected[key] = max(at, rejected.get(key, at))
            for tag in tags[canonical_key(key)]:
                topics[judge_for(key), tag].add(key)
    rows = []
    for (source, tag), keys in topics.items():
        solved = len(keys & accepted.keys())
        pending = (keys & rejected.keys()) - accepted.keys()
        unresolved = len(pending)
        if len(keys) < MIN_WEAKNESS_PROBLEMS or unresolved < 2:
            continue
        rate = round(100 * solved / len(keys))
        rows.append(
            {
                "tag": tag,
                "topic": tag,
                "source": source,
                "attempted": len(keys),
                "solved": solved,
                "unresolved": unresolved,
                "solve_rate": rate,
                "problem_keys": sorted(
                    pending, key=lambda key: (-rejected[key].toordinal(), key)
                ),
                "signal": "practice_gap",
                "window_days": WEAKNESS_DAYS,
                "reason": f"近 {WEAKNESS_DAYS} 天提交了 {len(keys)} 道相关题，其中 {unresolved} 道有失败记录，"
                "当前同步快照中尚无该平台的通过记录。",
            }
        )
    return sorted(
        rows,
        key=lambda row: (
            -row["unresolved"],
            row["solve_rate"],
            row["source"],
            row["tag"],
        ),
    )[:12]


def rows_since(submissions, start):
    return [row for row in submissions if row[1] and row[1] >= start]


def solves_since(solves, start):
    return {key: at for key, at in solves.items() if at and at >= start}


def annual_activity(submissions, solves, today, identity=canonical_key):
    seen = defaultdict(set)
    submitted = Counter()
    passed = defaultdict(set)
    for key, day, ac, _ in submissions:
        if day:
            seen[day].add(identity(key))
            submitted[day] += 1
            if ac:
                passed[day].add(identity(key))
    for key, day in solves.items():
        if day:
            passed[day].add(identity(key))
    days = sorted(submitted.keys() | passed.keys())
    longest = span = 0
    previous = None
    for day in days:
        span = span + 1 if previous and day - previous == timedelta(days=1) else 1
        longest = max(longest, span)
        previous = day
    start = today - timedelta(days=364)
    dates = [start + timedelta(days=i) for i in range(365)]
    return {
        "start": start.isoformat(),
        "end": today.isoformat(),
        "current_streak": span if days and (today - days[-1]).days <= 1 else 0,
        "longest_streak": longest,
        "active_days": sum(day in submitted or day in passed for day in dates),
        "days": [
            {
                "date": day.isoformat(),
                "attempted": len(seen.get(day, ())),
                "solved": len(passed.get(day, ())),
                "submissions": submitted[day],
                "problems": len(seen.get(day, set()) | passed.get(day, set())),
            }
            for day in dates
        ],
    }


def previous_week(submissions, solves, current_start, identity=canonical_key):
    start = current_start - timedelta(days=WEEK_DAYS)
    return weekly_report(
        [row for row in submissions if row[1] and start <= row[1] < current_start],
        {
            key: day
            for key, day in solves.items()
            if day and start <= day < current_start
        },
        start,
        current_start - timedelta(days=1),
        identity,
    )


def cf_rating_history(snapshot, today):
    changes = {}
    for row in objects((snapshot or {}).get("rating_history")):
        contest, at, old, new = (
            row.get(field)
            for field in (
                "contestId",
                "ratingUpdateTimeSeconds",
                "oldRating",
                "newRating",
            )
        )
        if not all(type(value) is int for value in (contest, at, old, new)):
            continue
        day = load_day(at)
        if not (
            0 < contest < 100000
            and at > 0
            and min(old, new) >= 0
            and day
            and day <= today
        ):
            continue
        name, rank = row.get("contestName"), row.get("rank")
        changes[contest] = {
            "contest_id": contest,
            "name": name if isinstance(name, str) and name else f"#{contest}",
            "time": at,
            "date": day.isoformat(),
            "old_rating": old,
            "rating": new,
            "delta": new - old,
            "rank": rank if type(rank) is int and rank > 0 else None,
        }
    return sorted(changes.values(), key=lambda row: (row["time"], row["contest_id"]))


def problem_details(key, metadata):
    source, number = key
    row = metadata.get(key, {})
    url = row.get("url")
    if source == "Luogu":
        url = f"https://www.luogu.com.cn/problem/{number}"
    elif source == "Codeforces acmsguru":
        url = f"https://codeforces.com/problemsets/acmsguru/problem/99999/{number}"
    elif source in {"Codeforces", "Codeforces Gym"}:
        parts = re.fullmatch(r"(\d+)([A-Z]\d*)", number)
        if parts:
            namespace = "gym" if source == "Codeforces Gym" else "problemset"
            path = (
                f"{parts[1]}/problem/{parts[2]}"
                if namespace == "gym"
                else f"problem/{parts[1]}/{parts[2]}"
            )
            url = f"https://codeforces.com/{namespace}/{path}"
    elif not (
        isinstance(url, str)
        and re.fullmatch(
            r"https://(?:www\.)?atcoder\.jp/contests/[A-Za-z0-9_-]+/tasks/[A-Za-z0-9_-]+/?",
            url,
        )
    ):
        url = None
    return {
        "source": judge_for(key),
        "number": number,
        "url": url,
        "title": row.get("title") or number,
        "difficulty": row.get("difficulty"),
    }


def upsolve_rows(submissions, solved, metadata, history):
    # Rating changes establish actual contest participation. Practice submissions alone do not.
    contests = {row["contest_id"]: row for row in history}
    if not contests:
        return []
    attempted = {key for key, day, passed, _ in submissions if day and not passed}
    result = []
    for key in metadata.keys() - solved:
        source, number = key
        match = (
            re.fullmatch(r"(\d+)[A-Z]\d*", number) if source == "Codeforces" else None
        )
        contest = contests.get(int(match[1])) if match else None
        if contest:
            result.append(
                {
                    **problem_details(key, metadata),
                    "contest_id": contest["contest_id"],
                    "contest_name": contest["name"],
                    "contest_date": contest["date"],
                    "attempted": key in attempted,
                }
            )
    return sorted(
        result,
        key=lambda row: (
            not row["attempted"],
            -contests[row["contest_id"]]["time"],
            row["difficulty"] is None,
            row["difficulty"] or 0,
            row["number"],
        ),
    )


def calibration(service, source, submissions, solves, bank, snapshot, today):
    start = today - timedelta(days=89)
    ratings = {}
    for entry in objects((snapshot or {}).get("submissions")):
        problem = (
            entry.get("problem") if isinstance(entry.get("problem"), dict) else entry
        )
        value = difficulty(
            problem.get("rating")
            if source == "Codeforces"
            else problem.get("difficulty")
        )
        if value is not None:
            ratings[service.history_key(source, problem)] = value
    buckets = defaultdict(list)
    attempts = {key for key, day, _, _ in submissions if day and day >= start}
    passed = {key for key, day, ac, _ in submissions if day and day >= start and ac}
    for key in attempts:
        row = bank.get(key, {})
        v = ratings.get(key, difficulty(row.get("difficulty")))
        if v is None or v <= 0:
            continue
        if source == "Luogu":
            if v not in range(1, len(LUOGU_BANDS)):
                continue
            label = LUOGU_BANDS[int(v)]
            bucket = (int(v), label, "Luogu")
        else:
            lo = int(v // 200) * 200
            bucket = (lo, f"{lo}–{lo + 199}", row.get("difficulty_scale") or source)
        buckets[bucket].append(key in passed)
    return {
        "attempted": len(attempts),
        "rated": sum(map(len, buckets.values())),
        "bands": [
            {
                "band": label,
                "scale": scale,
                "attempted": len(results),
                "solved": sum(results),
            }
            for (_, label, scale), results in sorted(buckets.items())
        ],
    }


def source_report(
    source, snapshot, submissions, solves, tags, start, today, *, atlas_luogu=False
):
    submissions_available = isinstance((snapshot or {}).get("submissions"), list)
    completion_list = (snapshot or {}).get("solved")
    available = (
        submissions_available or isinstance(completion_list, list) or atlas_luogu
    )
    weekly = weekly_report(
        rows_since(submissions, start),
        solves_since(solves, start),
        start,
        today,
        identity=lambda key: key,
    )
    previous = previous_week(submissions, solves, start, identity=lambda key: key)
    attempted = {key for key, *_ in submissions}
    total = {
        "solved": len(solves),
        "attempted": len(attempted),
        "submissions": len(submissions),
        "failed_submissions": sum(not row[2] for row in submissions),
    }
    for row in (total, weekly, previous, *weekly["daily"], *previous["daily"]):
        if not available:
            row["solved"] = None
        if not submissions_available:
            for field in ("attempted", "submissions", "failed_submissions"):
                row[field] = None
    if not available:
        weekly["active_days"] = previous["active_days"] = None
    completed_dates = [at for at in solves.values() if at]
    submission_dates = [at for _, at, _, _ in submissions if at]
    observed_dates = completed_dates + submission_dates
    undated_solves = len(solves) - len(completed_dates)
    solve_source = "synced_submissions"
    if source == "Luogu":
        solve_source = "synced_public_solves" if snapshot is not None else "atlas_local"
        if submissions_available:
            solve_source = "cookie"
        elif snapshot is not None and undated_solves:
            for period in (weekly, previous):
                if not period["solved"]:
                    period["solved"] = period["active_days"] = None
    return {
        "source": source,
        "available": available,
        "submissions_available": submissions_available,
        "solve_source": solve_source,
        "total": total,
        "weekly": weekly,
        "previous_week": previous,
        "activity": annual_activity(
            submissions, solves, today, identity=lambda key: key
        )
        if available
        else None,
        "last_success_at": (snapshot or {}).get("last_success_at"),
        "observed_since": min(observed_dates).isoformat() if observed_dates else None,
        "tagged_attempts": sum(bool(tags[canonical_key(key)]) for key in attempted)
        if submissions_available
        else None,
        "undated_submissions": len(submissions) - len(submission_dates)
        if submissions_available
        else None,
        "undated_solves": undated_solves if available else None,
    }


def weekly_report(submissions, solves, start, today, identity=canonical_key):
    daily = []
    by_day, failed = defaultdict(set), Counter()
    submitted = Counter()
    for key, at, passed, _ in submissions:
        by_day[at].add(identity(key))
        submitted[at] += 1
        failed[at] += not passed
    # A re-solve counts on its actual day, once per task in the week.
    passed_days = {(identity(key), at) for key, at, ac, _ in submissions if ac}
    passed_days.update((identity(key), at) for key, at in solves.items())
    solved_counts = Counter(at for _, at in passed_days)
    for i in range(WEEK_DAYS):
        day = start + timedelta(days=i)
        daily.append(
            {
                "date": day.isoformat(),
                "submissions": submitted[day],
                "attempted": len(by_day[day]),
                "solved": solved_counts[day],
                "failed_submissions": failed[day],
            }
        )
    return {
        "start": start.isoformat(),
        "end": today.isoformat(),
        "attempted": len({identity(row[0]) for row in submissions}),
        "solved": len({k for k, _ in passed_days}),
        "submissions": len(submissions),
        "failed_submissions": sum(failed.values()),
        "active_days": sum(bool(row["submissions"] or row["solved"]) for row in daily),
        "daily": daily,
    }


def training_quality(weekly, submissions):
    eligible = {key for key, *_ in submissions}
    passed = {key for key, _, verdict, _ in submissions if verdict}
    failed = {key for key, _, verdict, _ in submissions if not verdict}
    components = [
        {
            "id": "consistency",
            "label": "规律",
            "numerator": min(4, weekly["active_days"] or 0),
            "denominator": 4,
            "weight": 40,
        },
        {
            "id": "completion",
            "label": "本周提交题通过率",
            "numerator": len(passed),
            "denominator": len(eligible),
            "weight": 35,
        },
        {
            "id": "recovery",
            "label": "本周出现失败的题中也有通过记录的比例",
            "numerator": len(failed & passed),
            "denominator": len(failed),
            "weight": 25,
        },
    ]
    for item in components:
        n, d = item["numerator"], item["denominator"]
        item["score"] = round(100 * n / d, 1) if d else None
    available = [item for item in components if item["score"] is not None]
    score = (
        round(
            sum(item["weight"] * item["score"] for item in available)
            / sum(item["weight"] for item in available)
        )
        if weekly["active_days"]
        else None
    )
    return {
        "score": score,
        "components": components,
        "version": "activity-v2",
        "window_days": WEEK_DAYS,
        "method": "近 7 天练习活动指标。规律 40%（4 天达标）、提交题通过率 35%、有失败记录且同周也有通过记录的题目占比 25%。"
        "缺样本的项目不计分，其余权重按比例折算。",
    }


def public_problem(row, solved, show_tags=True):
    source, number = row["source"], row["number"]
    value = row.get("difficulty")
    if source == "Luogu" and value == 0:
        value = None
    scale = row.get("difficulty_scale") or {
        "Codeforces": "codeforces-rating",
        "Luogu": "luogu-native",
    }.get(source)
    return {
        **fields(row, ("id", "source", "number", "title", "url")),
        "difficulty": value,
        "difficulty_scale": scale,
        "tags": row["knowledge_tags"] if show_tags else [],
        "thinking_tags": row["thinking_tags"] if show_tags else [],
        "solved": (source, number) in solved,
    }


def local_error(message, status=400):
    return jsonify(error=message), status


def register(app, atlas, state_dir):
    import atlas_bank

    service = Insights(atlas, state_dir, atlas_bank)

    def serve(route):
        def decorate(handler):
            @app.get(PREFIX + route)
            @wraps(handler)
            def local():
                try:
                    host = urlsplit("//" + request.host).hostname
                except ValueError:
                    host = None
                if host not in ("localhost", "127.0.0.1", "::1"):
                    return local_error("训练数据只在本机提供。", 403)
                response = app.make_response(handler())
                response.headers["Cache-Control"] = "no-store"
                return response

            return local

        return decorate

    @serve("/dashboard")
    def dashboard():
        stamp, today = service.stamps()
        return jsonify(service.dashboard_data(stamp, today))

    @serve("/weakness")
    def weakness():
        data = service.snapshots()
        return jsonify(weaknesses=data["weaknesses"], coverage=data["coverage"])

    @serve("/graph")
    def graph():
        from atlas_core import node_ids, status_of

        graph = service.snapshots()["graph"]
        local = atlas.load_data() if hasattr(atlas, "load_data") else {}
        aliases = {n["id"]: n.get("aliases", []) for n in local.get("nodes", [])}
        return jsonify(
            {
                **graph,
                "nodes": [
                    {**n, "aliases": aliases.get(n["id"]) or []} for n in graph["nodes"]
                ],
                "problems": [
                    {
                        "id": p["id"],
                        "nodes": node_ids(p),
                        "name": p.get("name", ""),
                        "passed": status_of(p) == "passed",
                    }
                    for p in local.get("problems", [])
                    if p.get("id")
                ],
            }
        )

    @serve("/bank")
    def bank():
        return bank_list(service, atlas_bank)


def bank_list(service, atlas_bank):
    args = request.args
    source_param = args.get("source", "").strip()
    source = SOURCES.get(source_param.casefold())
    if source_param and not source:
        return local_error("平台须为 Codeforces、Luogu 或 AtCoder。")
    try:
        page = int(args.get("page", 1))
        page_size = int(args.get("page_size", 25))
        low_param = args.get("min", args.get("difficulty_min", ""))
        high_param = args.get("max", args.get("difficulty_max", ""))
        low = float(low_param) if low_param else None
        high = float(high_param) if high_param else None
        if (
            not 1 <= page <= 1000000
            or not 1 <= page_size <= 100
            or (not source and (low is not None or high is not None))
            or any(v is not None and not -10000 <= v <= 100000 for v in (low, high))
            or (low is not None and high is not None and low > high)
        ):
            raise ValueError
    except ValueError:
        return local_error("页码或难度范围无效。按难度筛选时须选择平台。")
    query = args.get("q", args.get("query", "")).strip()
    terms = query.casefold().split()
    tags = {
        atlas_bank.clean_tag(tag)
        for tag in args.getlist("tag") + args.getlist("knowledge_tag")
        if tag.strip()
    }
    thinking = set(args.getlist("thinking_tag"))
    order = args.get("sort", "source")
    completion = args.get(
        "completion",
        "open"
        if args.get("unsolved", args.get("exclude_solved")) in ("1", "true")
        else "all",
    )
    if (
        len(query) > 200
        or len(tags) > 20
        or len(thinking) > 20
        or order not in ("source", "difficulty_asc", "difficulty_desc")
        or completion not in ("open", "all", "passed")
    ):
        return local_error("搜索文字、标签、排序或完成状态无效。")

    data = service.snapshots()
    rows, solved = data["catalog"], data["solved_keys"]
    aliases = {tag: {tag} for tag in tags}
    for node in data["atlas_nodes"]:
        group = {
            atlas_bank.clean_tag(name)
            for name in [node.get("name", ""), *strings(node.get("aliases"))]
        }
        for tag in tags & group:
            aliases[tag].update(group)
    wanted = list(aliases.values())

    def matches(row):
        if source and row["source"] != source:
            return False
        if completion != "all" and ((row["source"], row["number"]) in solved) != (
            completion == "passed"
        ):
            return False
        value = row["difficulty"]
        if low is not None or high is not None:
            if value is None or (row["source"] == "Luogu" and value == 0):
                return False
            if (low is not None and value < low) or (high is not None and value > high):
                return False
        if wanted and any(group.isdisjoint(row["knowledge_tags"]) for group in wanted):
            return False
        if thinking and not thinking.issubset(row["thinking_tags"]):
            return False
        if terms:
            haystack = " ".join(
                (
                    row["number"],
                    row["title"],
                    row.get("url") or "",
                    *row["knowledge_tags"],
                    *row["thinking_tags"],
                )
            ).casefold()
            return all(term in haystack for term in terms)
        return True

    filtered = [row for row in rows if matches(row)]
    if order == "source":
        filtered.sort(key=atlas_bank.candidate_source_sort_key)
        if query:
            filtered.sort(
                key=lambda row: row["number"].casefold()
                not in (query.casefold(), "p" + query.casefold())
            )
    else:
        positions = atlas_bank.source_difficulty_positions(rows)
        multiplier = 1 if order == "difficulty_asc" else -1

        def sort_key(row):
            value = row["difficulty"]
            rank = positions.get(row["source"], {}).get(value)
            if row["source"] == "Luogu" and value == 0:
                rank = None
            return (
                rank is None,
                (rank or 0) * multiplier,
                atlas_bank.candidate_source_sort_key(row),
            )

        filtered.sort(key=sort_key)

    start = (page - 1) * page_size
    items = [public_problem(row, solved) for row in filtered[start : start + page_size]]
    return jsonify(
        items=items,
        total=len(filtered),
        bank_total=len(rows),
        page=page,
        page_size=page_size,
        pages=math.ceil(len(filtered) / page_size),
        available=data["coverage"]["bank_available"],
    )
