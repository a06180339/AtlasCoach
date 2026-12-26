"""Opt-in desktop Luogu history. Never persist headers, code or profile payloads."""

import json
import re
import time
from pathlib import Path


def credentials(path):
    from sync import SyncError

    try:
        if Path(path).suffix == ".dpapi":
            from coach import _dpapi

            raw = _dpapi(Path(path).read_bytes(), False).decode("ascii")
        else:
            raw = Path(path).read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError, TypeError):
        raise SyncError("cookie_missing") from None
    if not re.fullmatch(r"[ -~]{1,8192}", raw):
        raise SyncError("cookie_missing")
    pairs = {}
    for item in raw.split(";"):
        key, _, value = item.strip().partition("=")
        if key in ("_uid", "__client_id"):
            pairs[key] = value
    uid = pairs.get("_uid", "")
    if not re.fullmatch(r"[1-9]\d{0,15}", uid) or not pairs.get("__client_id"):
        raise SyncError("cookie_missing")
    return uid, "; ".join(k + "=" + v for k, v in pairs.items())


def recent(uid, path, previous):
    from sync import SyncError, fetch, LUOGU, luogu_account

    owner, cookie = credentials(path)
    if owner != uid:
        raise SyncError("cookie_mismatch")
    cutoff = (int(time.time()) // 86400 - 89) * 86400
    seen = {}
    for page in range(1, 51):
        if page > 1:
            time.sleep(1)
        try:
            raw = fetch(
                f"{LUOGU}/record/list?user={uid}&page={page}",
                "application/json",
                headers={"Cookie": cookie, "X-Lentille-Request": "content-only"},
            )
            envelope = json.loads(raw)
        except SyncError as e:
            code = getattr(e.__cause__, "code", None)
            raise SyncError(
                "cookie_expired"
                if code in (401, 403, 302)
                else "rate_limited"
                if code == 429
                else "network"
            ) from None
        except ValueError:
            raise SyncError("invalid_response") from None
        if (
            not isinstance(envelope, dict)
            or str((envelope.get("user") or {}).get("uid")) != uid
        ):
            raise SyncError("cookie_expired")
        try:
            records = envelope["data"]["records"]
            rows = records["result"]
            if not isinstance(rows, list) or not rows and records["count"]:
                raise SyncError("incomplete")
            for row in rows:
                if str(row["user"]["uid"]) != uid:
                    raise SyncError("cookie_mismatch")
                stamp, rid, pid = row["submitTime"], row["id"], row["problem"]["pid"]
                if (
                    not isinstance(stamp, int)
                    or not isinstance(rid, int)
                    or not re.fullmatch(r"[\w.-]{1,100}", pid)
                ):
                    raise SyncError("invalid_response")
                status = row["status"]
                if stamp < cutoff or status not in (2, 3, 4, 5, 6, 7, 8, 12, 14):
                    continue
                seen[rid] = dict(
                    id=rid,
                    number=pid,
                    submitted_at=stamp,
                    verdict="AC" if status == 12 else "REJECTED",
                    difficulty=row["problem"].get("difficulty"),
                )
            if (
                page * records["perPage"] >= records["count"]
                or rows[-1]["submitTime"] < cutoff
            ):
                break
        except (KeyError, IndexError, TypeError):
            raise SyncError("invalid_response") from None
        if (
            previous.get("handle") == uid
            and previous.get("authenticated")
            and rows[-1]["submitTime"] < previous.get("last_success_at", 0) - 86400
        ):
            break
    else:
        raise SyncError("incomplete")
    if previous.get("handle") == uid:
        for row in previous.get("submissions", []):
            if rows and cutoff <= row["submitted_at"] <= rows[-1]["submitTime"]:
                seen.setdefault(row["id"], row)
    result = luogu_account(uid)
    result.update(authenticated=True, submissions=list(seen.values()))
    return result
