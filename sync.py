"""Local, anonymous synchronization of public judge data."""

import json
from pathlib import Path
import records
import os
import re
import tempfile
import threading
import time
from datetime import datetime
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from flask import jsonify, request


CF = "https://codeforces.com"
ATCODER = "https://atcoder.jp"
ATCODER_PROBLEMS = "https://kenkoooo.com/atcoder/atcoder-api/v3"
LUOGU = "https://www.luogu.com.cn"
HANDLE = re.compile(r"[A-Za-z0-9_.-]{1,64}")
ATCODER_HANDLE = re.compile(r"[A-Za-z0-9_]{1,64}")
LUOGU_UID = re.compile(r"[1-9][0-9]{0,15}")
ATCODER_SLUG = re.compile(r"[A-Za-z0-9_-]+")
CONTEST_PATH = re.compile(r"/contests/([A-Za-z0-9_-]+)")
PAGE_SIZE = 1000
ATCODER_PAGE_SIZE = 500
PROFILE_INTERVAL = 6 * 60 * 60
CALENDAR_INTERVAL = 60 * 60
RETRY_INTERVAL = 10 * 60
CF_LOCK = threading.Lock()
cf_last_call = None
ATCODER_LOCK = threading.Lock()
atcoder_last_call = None


class SyncError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url, accept, *, headers=None):
    req = Request(
        url,
        headers={
            "Accept": accept,
            "User-Agent": "Atlas Coach Desktop",
            **(headers or {}),
        },
    )
    try:
        with build_opener(NoRedirect()).open(req, timeout=15) as result:
            data = result.read(16 * 1024 * 1024 + 1)
        if len(data) > 16 * 1024 * 1024:
            raise SyncError("响应过大")
        return data.decode("utf-8-sig")
    except HTTPError as exc:
        # Codeforces may return its public API error as JSON with HTTP 400.
        if (
            exc.code in (400, 404)
            and exc.headers.get_content_type() == "application/json"
        ):
            with exc:
                try:
                    return exc.read(4096).decode("utf-8")
                except (OSError, UnicodeError):
                    pass
        exc.close()
        raise SyncError(f"上游返回 HTTP {exc.code}") from exc
    except (URLError, OSError, UnicodeError) as exc:
        raise SyncError("网络请求失败或响应格式无效") from exc


def cf_api(method, **params):
    global cf_last_call
    with CF_LOCK:
        if cf_last_call is not None:
            time.sleep(max(0, 2.1 - (time.monotonic() - cf_last_call)))
        cf_last_call = time.monotonic()
        body = fetch(f"{CF}/api/{method}?{urlencode(params)}", "application/json")
    try:
        data = json.loads(body)
    except ValueError as exc:
        raise SyncError("Codeforces API 未返回 JSON") from exc
    if not isinstance(data, dict):
        raise SyncError("Codeforces API 响应格式无效")
    if data.get("status") != "OK":
        comment = data.get("comment")
        if isinstance(comment, str):
            raise SyncError("Codeforces API：" + comment[:200])
        raise SyncError("Codeforces API 返回失败")
    rows = data.get("result")
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise SyncError("Codeforces API 响应格式无效")
    return rows


def problem_fields(problem):
    index = problem.get("index")
    name = problem.get("name")
    if not isinstance(index, str) or not index or not isinstance(name, str) or not name:
        raise SyncError("Codeforces 提交缺少题目信息")
    contest_id = problem.get("contestId")
    if type(contest_id) is not int or contest_id < 1:
        contest_id = None
    problemset_name = problem.get("problemsetName")
    if not isinstance(problemset_name, str):
        problemset_name = None
    rating = problem.get("rating")
    tags = problem.get("tags", [])
    safe_index = quote(index, safe="")
    url = None
    if contest_id and contest_id >= 100000:
        url = f"{CF}/gym/{contest_id}/problem/{safe_index}"
    elif contest_id:
        url = f"{CF}/problemset/problem/{contest_id}/{safe_index}"
    elif problemset_name == "acmsguru":
        url = f"{CF}/problemsets/acmsguru/problem/99999/{safe_index}"
    return {
        "contest_id": contest_id,
        "problemset_name": problemset_name,
        "index": index,
        "name": name,
        "rating": rating if type(rating) is int else None,
        "tags": [tag for tag in tags if isinstance(tag, str)]
        if isinstance(tags, list)
        else [],
        "url": url,
    }


def cf_account(handle):
    profiles = cf_api("user.info", handles=handle, checkHistoricHandles="false")
    if len(profiles) != 1:
        raise SyncError("Codeforces 未返回该账号")
    user = profiles[0]
    canonical = user.get("handle")
    if not isinstance(canonical, str) or not HANDLE.fullmatch(canonical):
        raise SyncError("Codeforces 返回无效 handle")
    profile = {
        field: user.get(field)
        for field in ("handle", "rating", "maxRating", "rank", "maxRank")
    }
    changes = cf_api("user.rating", handle=canonical)
    rating_fields = (
        "contestId",
        "contestName",
        "handle",
        "rank",
        "ratingUpdateTimeSeconds",
        "oldRating",
        "newRating",
    )
    if any(
        type(row.get(field)) is not int
        for row in changes
        for field in ("ratingUpdateTimeSeconds", "oldRating", "newRating")
    ):
        raise SyncError("Codeforces 评级历史格式无效")
    history = [{field: row.get(field) for field in rating_fields} for row in changes]
    history.sort(key=lambda row: row["ratingUpdateTimeSeconds"])

    submissions = {}
    first = 1
    oldest = None
    while True:
        page = cf_api(
            "user.status", handle=canonical, **{"from": first, "count": PAGE_SIZE}
        )
        ids = [row.get("id") for row in page]
        if any(type(i) is not int or i < 1 for i in ids):
            raise SyncError("Codeforces 提交缺少编号")
        if ids and oldest is not None and min(ids) >= oldest:
            raise SyncError("Codeforces 提交分页未推进，请重试")
        for submission in page:
            submitted_at = submission.get("creationTimeSeconds")
            problem = submission.get("problem")
            if type(submitted_at) is not int or not isinstance(problem, dict):
                raise SyncError("Codeforces 提交格式无效")
            verdict = submission.get("verdict")
            submission_id = submission["id"]
            submissions[submission_id] = {
                **problem_fields(problem),
                "id": submission_id,
                "submitted_at": submitted_at,
                "verdict": verdict if isinstance(verdict, str) else None,
            }
        if len(page) < PAGE_SIZE:
            break
        first += len(page)
        oldest = min(ids)

    rows = sorted(
        submissions.values(), key=lambda row: (row["submitted_at"], row["id"])
    )
    solved = {}
    for row in rows:
        if row["verdict"] != "OK":
            continue
        key = (
            row["contest_id"],
            row["problemset_name"],
            row["index"],
            row["name"]
            if row["contest_id"] is None and not row["problemset_name"]
            else None,
        )
        if key not in solved:
            problem = {
                field: value
                for field, value in row.items()
                if field not in ("id", "verdict", "submitted_at")
            }
            solved[key] = {**problem, "solved_at": row["submitted_at"]}
    return {
        "handle": canonical,
        "profile": profile,
        "rating_history": history,
        "solved": list(solved.values()),
        "submissions": rows,
        "last_success_at": int(time.time()),
    }


def cf_calendar():
    rows = cf_api("contest.list", gym="false")
    if not rows:
        raise SyncError("Codeforces 未返回比赛列表")
    contests = []
    for row in rows:
        if row.get("phase") != "BEFORE":
            continue
        contest_id = row.get("id")
        start = row.get("startTimeSeconds")
        duration = row.get("durationSeconds")
        if type(contest_id) is not int or not isinstance(row.get("name"), str):
            raise SyncError("Codeforces 比赛列表格式无效")
        if type(start) is not int or type(duration) is not int or duration < 1:
            continue
        contests.append(
            {
                "platform": "codeforces",
                "id": str(contest_id),
                "name": row["name"],
                "url": f"{CF}/contests/{contest_id}",
                "start_time": start,
                "end_time": start + duration,
            }
        )
    return contests


def atcoder_submissions(handle, from_second):
    global atcoder_last_call
    params = urlencode({"user": handle, "from_second": from_second})
    with ATCODER_LOCK:
        if atcoder_last_call is not None:
            time.sleep(max(0, 1.1 - (time.monotonic() - atcoder_last_call)))
        try:
            body = fetch(
                f"{ATCODER_PROBLEMS}/user/submissions?{params}", "application/json"
            )
        finally:
            atcoder_last_call = time.monotonic()
    try:
        rows = json.loads(body)
    except ValueError as exc:
        raise SyncError("AtCoder Problems API 未返回 JSON") from exc
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise SyncError("AtCoder Problems API 响应格式无效")
    return rows


def atcoder_account(handle):
    submissions = {}
    cursor = 0
    while True:
        page = atcoder_submissions(handle, cursor)
        newest = cursor
        for item in page:
            submission_id = item.get("id")
            submitted_at = item.get("epoch_second")
            contest_id = item.get("contest_id")
            problem_id = item.get("problem_id")
            verdict = item.get("result")
            user = item.get("user_id")
            if (
                type(submission_id) is not int
                or submission_id < 1
                or type(submitted_at) is not int
                or submitted_at < cursor
                or not isinstance(contest_id, str)
                or not ATCODER_SLUG.fullmatch(contest_id)
                or not isinstance(problem_id, str)
                or not ATCODER_SLUG.fullmatch(problem_id)
                or not isinstance(verdict, str)
                or not verdict
                or not isinstance(user, str)
                or user.lower() != handle.lower()
            ):
                raise SyncError("AtCoder Problems 提交格式无效")
            submissions[submission_id] = {
                "id": submission_id,
                "problem_id": problem_id,
                "contest_id": contest_id,
                "submitted_at": submitted_at,
                "verdict": verdict,
                "url": f"{ATCODER}/contests/{contest_id}/tasks/{problem_id}",
            }
            newest = max(newest, submitted_at)
        if len(page) < ATCODER_PAGE_SIZE:
            break
        # Repeat the last second so a page boundary cannot omit submissions.
        if newest == cursor:
            raise SyncError("AtCoder Problems 提交分页未推进，请重试")
        cursor = newest

    rows = sorted(
        submissions.values(), key=lambda row: (row["submitted_at"], row["id"])
    )
    solved = {}
    for row in rows:
        if row["verdict"] == "AC" and row["problem_id"] not in solved:
            problem = {
                field: row[field] for field in ("problem_id", "contest_id", "url")
            }
            solved[row["problem_id"]] = {**problem, "solved_at": row["submitted_at"]}
    return {
        "handle": handle,
        "solved": list(solved.values()),
        "submissions": rows,
        "last_success_at": int(time.time()),
    }


def luogu_account(uid):
    from atlas_bank import normalize_number

    if not isinstance(uid, str) or not LUOGU_UID.fullmatch(uid):
        raise SyncError("invalid_uid")
    try:
        body = fetch(
            f"{LUOGU}/user/{uid}/practice",
            "application/json",
            headers={"X-Lentille-Request": "content-only"},
        )
    except SyncError as exc:
        code = getattr(exc.__cause__, "code", None)
        if code in (301, 302, 303, 307, 308, 401, 403):
            raise SyncError("unavailable") from exc
        if code == 404:
            raise SyncError("not_found") from exc
        if code == 429:
            raise SyncError("rate_limited") from exc
        raise SyncError("network") from exc

    try:
        envelope = json.loads(body)
    except ValueError as exc:
        raise SyncError("invalid_response") from exc
    data = envelope.get("data") if isinstance(envelope, dict) else None
    status = envelope.get("status") if isinstance(envelope, dict) else None
    if status == 404:
        raise SyncError("not_found")
    if status == 429:
        raise SyncError("rate_limited")
    if (
        status not in (None, 200)
        or not isinstance(data, dict)
        or data.get("privacy") is True
    ):
        raise SyncError("unavailable")
    user = data.get("user")
    if not isinstance(user, dict) or str(user.get("uid")) != uid:
        raise SyncError("invalid_response")
    passed = data.get("passed")
    if passed is None:
        raise SyncError("unavailable")
    if not isinstance(passed, list):
        raise SyncError("invalid_response")

    solved = {}
    for row in passed:
        if not isinstance(row, dict) or not isinstance(row.get("pid"), str):
            raise SyncError("incomplete")
        try:
            number = normalize_number("Luogu", row["pid"])
        except ValueError as exc:
            raise SyncError("incomplete") from exc
        solved[number] = {"number": number, "url": f"{LUOGU}/problem/{number}"}
    expected = user.get("passedProblemCount")
    if type(expected) is int and expected > len(solved):
        raise SyncError("incomplete")
    name = user.get("name")
    return {
        "handle": uid,
        "name": name[:128] if isinstance(name, str) else None,
        "solved": list(solved.values()),
        "last_success_at": int(time.time()),
    }


class AtCoderTables(HTMLParser):
    upcoming = {"contest-table-upcoming", "contest-table-daily"}
    known = upcoming | {
        "contest-table-permanent",
        "contest-table-action",
        "contest-table-active",
        "contest-table-recent",
    }

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.recognized = False
        self.scope = None
        self.depth = 0
        self.row = None
        self.cell = None
        self.link = None
        self.in_time = False
        self.rows = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        table_id = attrs.get("id")
        if table_id in self.known:
            self.recognized = True
        if self.scope is None:
            if tag in ("div", "table") and table_id in self.upcoming:
                self.scope = tag
                self.depth = 1
            return
        if tag == self.scope:
            self.depth += 1
        if tag == "tr":
            self.row = []
        if tag == "td" and self.row is not None:
            self.cell = {"text": [], "time": [], "links": []}
            self.row.append(self.cell)
        if self.cell is None:
            return
        if tag == "time":
            self.in_time = True
        if tag == "a":
            code = CONTEST_PATH.fullmatch(attrs.get("href") or "")
            if code:
                self.link = (code.group(1), [])
                self.cell["links"].append(self.link)

    def handle_endtag(self, tag):
        if tag == self.scope:
            self.depth -= 1
            if not self.depth:
                self.scope = None
        if tag == "time":
            self.in_time = False
        if tag == "a":
            self.link = None
        if tag in ("td", "tr"):
            self.cell = self.link = None
            self.in_time = False
        if tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
            self.row = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell["text"].append(data)
            if self.in_time:
                self.cell["time"].append(data)
            if self.link is not None:
                self.link[1].append(data)


def parse_atcoder_calendar(html):
    parser = AtCoderTables()
    parser.feed(html)
    parser.close()
    if not parser.recognized or parser.scope is not None:
        raise SyncError("AtCoder 页面缺少完整赛历")
    contests = {}
    for cells in parser.rows:
        if len(cells) < 3 or not cells[1]["links"]:
            raise SyncError("AtCoder 赛历表格格式已变更")
        code, name = cells[1]["links"][0]
        duration = re.fullmatch(
            r"([0-9]+):([0-5][0-9])", "".join(cells[2]["text"]).strip()
        )
        if not duration:
            raise SyncError("AtCoder 比赛时长无法解析")
        try:
            start = int(
                datetime.strptime(
                    "".join(cells[0]["time"]).strip(), "%Y-%m-%d %H:%M:%S%z"
                ).timestamp()
            )
        except ValueError as exc:
            raise SyncError("AtCoder 比赛日期无法解析") from exc
        length = int(duration[1]) * 3600 + int(duration[2]) * 60
        contests[code] = {
            "platform": "atcoder",
            "id": code,
            "name": " ".join("".join(name).split()),
            "url": f"{ATCODER}/contests/{code}",
            "start_time": start,
            "end_time": start + length,
        }
    return list(contests.values())


def atcoder_calendar():
    return parse_atcoder_calendar(fetch(ATCODER + "/contests/?lang=en", "text/html"))


def read_cache(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def write_cache(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=path.stem + "-",
            suffix=".tmp",
            delete=False,
        ) as out:
            temporary = out.name
            json.dump(
                value, out, ensure_ascii=False, separators=(",", ":"), allow_nan=False
            )
            out.flush()
            os.fsync(out.fileno())
        for attempt in range(3):
            try:
                os.replace(temporary, path)
                temporary = None
                break
            except PermissionError:
                if attempt == 2:
                    raise
                time.sleep(0.05)
    finally:
        if temporary is not None:
            os.unlink(temporary)


def list_value(obj, key):
    value = obj.get(key)
    return value if isinstance(value, list) else []


ACCOUNT_FILES = {
    "handle": "cf.json",
    "atcoder_handle": "atcoder.json",
    "luogu_uid": "luogu.json",
}
HANDLE_FIELDS = (
    ("handle", "Codeforces handle", HANDLE),
    ("atcoder_handle", "AtCoder handle", ATCODER_HANDLE),
    ("luogu_uid", "洛谷 UID", LUOGU_UID),
)


class Sync:
    def __init__(self, state_dir, logger):
        self.state_dir = state_dir
        self.logger = logger
        self.lock = threading.RLock()
        self.accounts = {
            source: read_cache(state_dir / filename)
            for source, filename in ACCOUNT_FILES.items()
        }
        self.calendar = read_cache(state_dir / "calendars.json")
        settings = read_cache(state_dir / "sync-settings.json")
        self.cookie_path = None
        self.cookie_mode = settings.get("luogu_cookie") is True
        self.handles = {}
        for source, _, pattern in HANDLE_FIELDS:
            handle = settings.get(source, self.accounts[source].get("handle"))
            self.handles[source] = (
                handle
                if isinstance(handle, str) and pattern.fullmatch(handle)
                else None
            )
        self.errors = {}
        self.attempted = {}
        self.worker = None
        self.pending = None

    def calendar_record(self, source):
        record = self.calendar.get(source)
        return record if isinstance(record, dict) else {}

    def snapshot(self):
        with self.lock:
            now = int(time.time())
            calendar_sources = {}
            contests = []
            calendar_errors = {}
            for source, _ in CALENDARS:
                record = self.calendar_record(source)
                updated_at = record.get("updated_at")
                calendar_sources[source] = (
                    updated_at if type(updated_at) is int else None
                )
                contests.extend(
                    row
                    for row in list_value(record, "contests")
                    if isinstance(row, dict)
                    and type(row.get("start_time")) is int
                    and row["start_time"] > now
                )
                if source in self.errors:
                    calendar_errors[source] = self.errors[source]
            contests.sort(key=lambda row: row["start_time"])
            cf = self.accounts["handle"]
            atcoder = self.accounts["atcoder_handle"]
            luogu = self.accounts["luogu_uid"]
            if luogu.get("handle") != self.handles["luogu_uid"]:
                luogu = {}
            return {
                **self.handles,
                "cached_handle": cf.get("handle"),
                "profile": cf.get("profile"),
                "rating_history": list_value(cf, "rating_history"),
                "solved_count": len(list_value(cf, "solved")),
                "atcoder_cached_handle": atcoder.get("handle"),
                "atcoder_solved_count": len(list_value(atcoder, "solved")),
                "atcoder_last_success_at": atcoder.get("last_success_at"),
                "atcoder_error": self.errors.get("atcoder_handle"),
                "luogu_cookie": self.cookie_mode,
                "luogu_name": luogu.get("name"),
                "luogu_solved_count": len(list_value(luogu, "solved"))
                if luogu
                else None,
                "luogu_last_success_at": luogu.get("last_success_at"),
                "luogu_error": self.errors.get("luogu_uid"),
                "contests": contests,
                "last_success_at": cf.get("last_success_at"),
                "calendar_updated_at": max(
                    (t for t in calendar_sources.values() if t), default=None
                ),
                "calendar_sources": calendar_sources,
                "syncing": self.worker is not None,
                "error": self.errors.get("handle"),
                "calendar_errors": calendar_errors,
            }

    def start(self, accounts, calendars, manual=False):
        job = (accounts, calendars)
        if self.worker is not None:
            if manual:
                self.pending = job
            return
        self.worker = threading.Thread(
            target=self.run, args=job, daemon=True, name="atlas-desktop-sync"
        )
        self.worker.start()

    def refresh(self, changes, cookie=None):
        with self.lock:
            settings = {**self.handles, **changes}
            use_cookie = (
                cookie
                if cookie is not None
                else self.cookie_mode and "luogu_uid" not in changes
            )
            if settings != self.handles or use_cookie != self.cookie_mode:
                write_cache(
                    self.state_dir / "sync-settings.json",
                    {**settings, **({"luogu_cookie": True} if use_cookie else {})},
                )
                self.cookie_mode = use_cookie
                for source in changes:
                    if settings[source] != self.handles[source]:
                        self.errors.pop(source, None)
                        self.attempted.pop(source, None)
                self.handles = settings
            accounts = {
                source: handle for source, handle in self.handles.items() if handle
            }
            self.start(accounts, CALENDARS, manual=True)
            return self.snapshot()

    def refresh_due(self):
        with self.lock:
            if self.worker is not None:
                return
            now = time.time()
            accounts = {}
            for source, handle in self.handles.items():
                if not handle:
                    continue
                account = self.accounts[source]
                cached_handle = account.get("handle")
                updated_at = (
                    account.get("last_success_at")
                    if isinstance(cached_handle, str)
                    and handle.lower() == cached_handle.lower()
                    else None
                )
                if self.due(source, updated_at, PROFILE_INTERVAL, now):
                    accounts[source] = handle
            calendars = tuple(
                (source, load)
                for source, load in CALENDARS
                if self.due(
                    source,
                    self.calendar_record(source).get("updated_at"),
                    CALENDAR_INTERVAL,
                    now,
                )
            )
            if accounts or calendars:
                self.start(accounts, calendars)

    def due(self, source, success, interval, now):
        attempted = self.attempted.get(source)
        if attempted is not None and now - attempted < RETRY_INTERVAL:
            return False
        return type(success) is not int or now - success >= interval

    def update(self, source, load, handle=None):
        try:
            value = load()
            with self.lock:
                if source in ACCOUNT_FILES:
                    if handle != self.handles[source] or (
                        source == "luogu_uid"
                        and bool(value.get("authenticated")) != self.cookie_mode
                    ):
                        return
                    write_cache(self.state_dir / ACCOUNT_FILES[source], value)
                    self.accounts[source] = value
                else:
                    cache = {
                        **self.calendar,
                        source: {"updated_at": int(time.time()), "contests": value},
                    }
                    write_cache(self.state_dir / "calendars.json", cache)
                    self.calendar = cache
                self.errors.pop(source, None)
        except Exception as exc:
            if isinstance(exc, SyncError):
                message = str(exc)
            elif isinstance(exc, OSError):
                message = "无法写入本地同步缓存"
            else:
                self.logger.exception("Sync failed for %s", source)
                message = "同步失败，请重试"
            with self.lock:
                if source not in ACCOUNT_FILES or handle == self.handles[source]:
                    self.errors[source] = message
        finally:
            with self.lock:
                if source not in ACCOUNT_FILES or handle == self.handles[source]:
                    self.attempted[source] = time.time()

    def run(self, accounts, calendars):
        try:
            for source, load in calendars:
                self.update(source, load)
            for source, load in (
                ("luogu_uid", luogu_account),
                ("handle", cf_account),
                ("atcoder_handle", atcoder_account),
            ):
                handle = accounts.get(source)
                with self.lock:
                    current = handle and handle == self.handles[source]
                if current:
                    if source == "luogu_uid" and self.cookie_mode:
                        self.update(
                            source,
                            lambda: records.recent(
                                handle, self.cookie_path, self.accounts[source]
                            ),
                            handle,
                        )
                    else:
                        self.update(source, lambda: load(handle), handle)
        finally:
            with self.lock:
                self.worker = None
                if self.pending is not None:
                    job = self.pending
                    self.pending = None
                    self.start(*job)


CALENDARS = (("atcoder", atcoder_calendar), ("codeforces", cf_calendar))


def register(app, atlas, state_dir):
    sync = Sync(state_dir, app.logger)
    if hasattr(atlas, "BASE_DIR"):
        sync.cookie_path = Path(atlas.BASE_DIR) / ".atlas-local" / "luogu-cookie"

    fallback = sync.cookie_path
    protected = state_dir / "luogu-session.dpapi"
    if protected.is_file():
        sync.cookie_path = protected

    @app.get("/desktop/api/sync/status")
    def desktop_sync_status():
        sync.refresh_due()
        return jsonify(sync.snapshot())

    @app.post("/desktop/api/sync/refresh")
    def desktop_sync_refresh():
        payload = request.get_json(silent=True) if request.data else {}
        if not isinstance(payload, dict):
            return jsonify(error="请求必须是 JSON 对象"), 400
        changes = {}
        for source, label, pattern in HANDLE_FIELDS:
            if source not in payload:
                continue
            handle = payload[source]
            if not isinstance(handle, str):
                return jsonify(error=f"{label} 必须是文本"), 400
            handle = handle.strip()
            if handle and not pattern.fullmatch(handle):
                return jsonify(error=f"{label} 格式无效"), 400
            changes[source] = handle or None
        try:
            if payload.get("luogu_cookie") is True:
                if payload.get("cookie"):
                    from coach import _dpapi
                    import uuid

                    raw = payload["cookie"]
                    if not isinstance(raw, str) or not re.fullmatch(
                        r"[ -~]{1,8192}", raw
                    ):
                        raise SyncError("cookie_missing")
                    raw = re.sub(r"^cookie:\s*", "", raw.strip(), flags=re.I)
                    tmp = state_dir / (uuid.uuid4().hex + ".dpapi")
                    try:
                        tmp.write_bytes(_dpapi(raw.encode("ascii"), True))
                        uid, _ = records.credentials(tmp)
                        tmp.replace(protected)
                        sync.cookie_path = protected
                    finally:
                        tmp.unlink(missing_ok=True)
                uid, _ = records.credentials(sync.cookie_path)
                changes["luogu_uid"] = uid
                return jsonify(sync.refresh(changes, True)), 202
            if payload.get("forget_cookie") is True:
                protected.unlink(missing_ok=True)
                sync.cookie_path = fallback
                changes["luogu_uid"] = None
            return jsonify(sync.refresh(changes)), 202
        except SyncError:
            return jsonify(error="请在偏好与来源中保存有效的洛谷 Cookie。"), 400
        except OSError:
            return jsonify(error="无法保存同步账号设置"), 500
