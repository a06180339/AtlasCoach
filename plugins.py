"""Local registry for bundled tools and declarative text plugins."""

import json
import os
from pathlib import Path
import re
import stat
import tempfile
from threading import RLock
import unicodedata
from urllib.parse import urlsplit

from flask import jsonify, request


ROUTE = "/desktop/api/plugins"
SCHEMA = 1
REQUEST_LIMIT = 160 * 1024
STATE_LIMIT = 512 * 1024
BUNDLED = ("visualmania", "markdown", "geometry", "graph", "image", "calculator", "coach")
PACKAGE_PATH = Path(__file__).with_name("plugins")
FIELDS = {
    "id",
    "name",
    "description",
    "category",
    "version",
    "author",
    "permissions",
    "dependencies",
    "entry",
    "apiVersion",
    "tools",
    "changelog",
}
STATE_FIELDS = {
    "schema",
    "installed",
    "enabled",
    "permissions",
    "settings",
    "manifest",
    "candidate",
    "backup",
}
ID = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", re.ASCII)
VERSION = re.compile(
    r"(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})", re.ASCII
)
RESERVED = {
    "aux",
    "con",
    "nul",
    "prn",
    "com0",
    "lpt0",
    "prototype",
    "constructor",
    *("com" + str(i) for i in range(1, 10)),
    *("lpt" + str(i) for i in range(1, 10)),
}
TEXT_PERMISSIONS = {"text:display"}
OFFICIAL_PERMISSIONS = {
    "visualmania": {"files:export"},
    "markdown": {"files:export"},
    "geometry": {"browser:geogebra"},
    "graph": {"files:export"},
    "image": {"files:choose", "files:export"},
    "calculator": {"mcp:calculate"},
    "coach": {"ai:send"},
}
VERBS = {"install", "enable", "disable", "uninstall", "update", "settings", "import"}
LOCK = RLock()


class PluginError(ValueError):
    pass


def version(value):
    match = VERSION.fullmatch(value) if isinstance(value, str) else None
    if not match:
        raise PluginError("Expected a numeric MAJOR.MINOR.PATCH version.")
    return tuple(map(int, match.groups()))


def valid_id(value):
    return (
        isinstance(value, str)
        and len(value) <= 48
        and ID.fullmatch(value)
        and value not in RESERVED
    )


def checked_text(value, limit, *, blank=False, multiline=False):
    if (
        not isinstance(value, str)
        or len(value) > limit
        or (not blank and not value.strip())
    ):
        raise PluginError("Invalid or oversized manifest text.")
    if any(
        unicodedata.category(char) in {"Cc", "Cs", "Cf"}
        and not (multiline and char in "\t\r\n")
        for char in value
    ):
        raise PluginError("Unexpected control characters in plugin text.")
    return value


def translated(value, limit):
    if not isinstance(value, dict) or set(value) != {"zh", "en"}:
        raise PluginError("Name and description require zh and en text.")
    for text in value.values():
        checked_text(text, limit)


def unique_list(value, allowed):
    if (
        not isinstance(value, list)
        or len(value) > len(allowed)
        or any(not isinstance(item, str) or item not in allowed for item in value)
        or len(set(value)) != len(value)
    ):
        raise PluginError("Plugin requests unsupported permissions or tools.")


def brand_name(text):
    return "".join(
        char
        for char in unicodedata.normalize("NFKC", text).casefold()
        if char.isalnum()
    )


def validate_manifest(raw, official=False, catalog=None):
    if not isinstance(raw, dict) or set(raw) != (
        FIELDS if official else FIELDS | {"content"}
    ):
        raise PluginError("Plugin manifest fields do not match the supported schema.")
    pid = raw["id"]
    if not valid_id(pid):
        raise PluginError("Plugin ID must be a lowercase ASCII slug.")
    if type(raw["apiVersion"]) is not int or raw["apiVersion"] != SCHEMA:
        raise PluginError("Unsupported plugin API version.")
    version(raw["version"])
    translated(raw["name"], 100)
    translated(raw["description"], 400)
    checked_text(raw["author"], 100)
    checked_text(raw["changelog"], 4000, blank=True, multiline=True)
    if (
        not valid_id(raw["category"])
        or len(raw["category"]) > 24
        or raw["category"] == "all"
    ):
        raise PluginError("Category must be an English slug.")
    deps = raw["dependencies"]
    if not isinstance(deps, dict) or len(deps) > 16:
        raise PluginError("Expected up to 16 plugin dependencies.")
    for dependency, spec in deps.items():
        if not valid_id(dependency) or dependency == pid:
            raise PluginError("Invalid plugin dependency ID.")
        version(spec.removeprefix(">=") if isinstance(spec, str) else spec)
    if official:
        if (
            pid not in BUNDLED
            or raw["entry"] != f"builtin:{pid}"
            or raw["author"] != "Atlas Coach"
        ):
            raise PluginError("Invalid bundled plugin manifest.")
        unique_list(raw["permissions"], OFFICIAL_PERMISSIONS[pid])
        unique_list(
            raw["tools"],
            {"calculator", "atlas_calculate"} if pid == "calculator" else {pid},
        )
    else:
        trusted_names = {
            brand_name(name)
            for entry in catalog.values()
            for name in entry["name"].values()
        }
        names = {
            brand_name(raw["author"]),
            *(brand_name(name) for name in raw["name"].values()),
        }
        if (
            pid in BUNDLED
            or pid.startswith(("atlas-", "official-"))
            or any(
                name.startswith(("atlascoach", "atlasofficial", "officialatlas"))
                for name in names
            )
            or names & trusted_names
        ):
            raise PluginError(
                "Community plugins cannot claim a bundled ID or identity."
            )
        if raw["entry"] != "content":
            raise PluginError("Community entry must be literal content.")
        checked_text(raw["content"], 16000, multiline=True)
        unique_list(raw["tools"], {pid})
        unique_list(raw["permissions"], TEXT_PERMISSIONS)
    return raw


def unique_keys(items):
    result = {}
    for key, value in items:
        if key in result:
            raise PluginError("Duplicate JSON properties are not allowed.")
        result[key] = value
    return result


def decode(raw):
    try:
        return json.loads(raw, object_pairs_hook=unique_keys)
    except (ValueError, RecursionError) as error:
        if isinstance(error, PluginError):
            raise
        raise PluginError("Expected valid plugin JSON.") from None


def read_json(path, limit):
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise PluginError("Plugin JSON exceeds the size limit.")
    return decode(data)


def safe_path(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return path
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
        raise PluginError("Plugin storage cannot use filesystem links.")
    return path


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=".plugin-",
            suffix=".tmp",
            delete=False,
        ) as stream:
            temporary = Path(stream.name)
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def state_record(
    manifest, enabled=False, *, candidate=None, backup=None, settings=None
):
    return {
        "schema": SCHEMA,
        "installed": manifest is not None,
        "enabled": enabled,
        "permissions": manifest["permissions"] if enabled else [],
        "settings": settings if settings is not None else {"note": ""},
        "manifest": manifest,
        "candidate": candidate,
        "backup": backup,
    }


def check_settings(settings):
    if not isinstance(settings, dict) or set(settings) != {"note"}:
        raise PluginError("Settings accept only a note.")
    checked_text(settings["note"], 2000, blank=True, multiline=True)
    return settings


def dependency_matches(installed, spec):
    if spec.startswith(">="):
        return version(installed) >= version(spec[2:])
    return version(installed) == version(spec)


class Registry:
    def __init__(self, state_dir):
        self.root = Path(state_dir) / "plugins"
        self.catalog = {}
        for pid in BUNDLED:
            manifest = validate_manifest(
                read_json(PACKAGE_PATH / f"{pid}.json", REQUEST_LIMIT), official=True
            )
            if manifest["id"] != pid:
                raise PluginError("Bundled plugin filename and ID differ.")
            self.catalog[pid] = manifest

    def path(self, pid):
        if not valid_id(pid):
            raise PluginError("Invalid plugin ID.")
        return safe_path(safe_path(safe_path(self.root) / pid) / "state.json")

    def read(self, pid):
        path = self.path(pid)
        try:
            data = read_json(path, STATE_LIMIT)
        except FileNotFoundError:
            return None
        if (
            not isinstance(data, dict)
            or set(data) != STATE_FIELDS
            or type(data["schema"]) is not int
            or data["schema"] != SCHEMA
            or type(data["installed"]) is not bool
            or type(data["enabled"]) is not bool
        ):
            raise PluginError("Invalid local plugin state.")
        check_settings(data["settings"])
        for key in ("manifest", "candidate", "backup"):
            manifest = data[key]
            if manifest is not None:
                validate_manifest(manifest, pid in self.catalog, self.catalog)
                if manifest["id"] != pid:
                    raise PluginError("Plugin state belongs to another ID.")
        manifest = data["manifest"]
        if (
            data["installed"] != (manifest is not None)
            or (data["enabled"] and not data["installed"])
            or data["permissions"]
            != (manifest["permissions"] if data["enabled"] else [])
        ):
            raise PluginError("Invalid local plugin grants.")
        return data

    def initialize(self):
        with LOCK:
            for pid, manifest in self.catalog.items():
                path = self.path(pid)
                if not path.exists():
                    atomic_write(path, state_record(manifest, enabled=pid != "coach"))

    def all_states(self):
        root = safe_path(self.root)
        ids = dict.fromkeys(self.catalog)
        if root.exists():
            for path in sorted(root.iterdir()):
                if valid_id(path.name) and not path.is_symlink() and path.is_dir():
                    ids.setdefault(path.name)
        result = {}
        for pid in ids:
            try:
                data = self.read(pid)
            except PluginError:
                # One damaged plugin can never enable itself or hide other plugins.
                continue
            if data is not None:
                result[pid] = data
        return result

    def views(self):
        result = []
        for pid, state in self.all_states().items():
            current = state["manifest"]
            official = self.catalog.get(pid)
            candidate = official or state["candidate"]
            manifest = current or candidate
            if manifest is None:
                continue
            pending = (
                current
                and candidate
                and version(candidate["version"]) > version(current["version"])
            )
            backup = state["backup"] if current else None
            preview_fields = ("version", "permissions", "dependencies", "changelog")
            result.append(
                {
                    **manifest,
                    "official": official is not None,
                    "installed": state["installed"],
                    "enabled": state["enabled"],
                    "update": candidate["version"] if pending else None,
                    "updateDetails": {key: candidate[key] for key in preview_fields}
                    if pending
                    else None,
                    "rollback": backup["version"] if backup else None,
                    "rollbackDetails": {key: backup[key] for key in preview_fields}
                    if backup
                    else None,
                    "settings": state["settings"],
                }
            )
        return {"plugins": result}

    def check_dependencies(self, pid, states):
        complete, visiting = set(), set()

        def verify(current):
            if current in visiting:
                raise PluginError("Plugin dependencies form a cycle.")
            if current in complete:
                return
            visiting.add(current)
            state = states[current]
            active = state["enabled"]
            for dependency, spec in state["manifest"]["dependencies"].items():
                other = states.get(dependency)
                if (
                    not other
                    or not other["installed"]
                    or (active and not other["enabled"])
                ):
                    raise PluginError(f"Required plugin {dependency} is unavailable.")
                if not dependency_matches(other["manifest"]["version"], spec):
                    raise PluginError(
                        f"Plugin {dependency} must satisfy version {spec}."
                    )
                verify(dependency)
            visiting.remove(current)
            complete.add(current)

        try:
            verify(pid)
        except RecursionError:
            raise PluginError("Plugin dependency chain is too deep.") from None

    def check_change(self, pid, replacement, states):
        for dependent, state in states.items():
            if (
                dependent != pid
                and state["installed"]
                and pid in state["manifest"]["dependencies"]
            ):
                spec = state["manifest"]["dependencies"][pid]
                if not replacement["installed"] or (
                    state["enabled"] and not replacement["enabled"]
                ):
                    raise PluginError(f"Plugin {dependent} depends on {pid}.")
                if not dependency_matches(replacement["manifest"]["version"], spec):
                    raise PluginError(f"Plugin {dependent} requires {pid} {spec}.")
        if replacement["installed"]:
            self.check_dependencies(pid, {**states, pid: replacement})

    def change(self, verb, pid, extra):
        states = self.all_states()
        if verb == "import":
            manifest = validate_manifest(
                decode(extra) if isinstance(extra, str) else extra, catalog=self.catalog
            )
            pid = manifest["id"]
            state = self.read(pid)
            if state is None:
                replacement = state_record(manifest)
            else:
                previous = state["candidate"] or state["manifest"]
                if previous and version(manifest["version"]) <= version(
                    previous["version"]
                ):
                    raise PluginError(
                        "Import a version newer than the existing plugin."
                    )
                replacement = {**state, "candidate": manifest}
                if state["installed"]:
                    self.check_change(pid, state_record(manifest), states)
        else:
            state = self.read(pid)
            if state is None:
                raise PluginError("Unknown plugin.")
            current = state["manifest"]
            candidate = self.catalog.get(pid) or state["candidate"]
            settings = state["settings"]
            if verb == "settings":
                replacement = {**state, "settings": check_settings(extra)}
            elif verb == "install":
                replacement = (
                    state if current else state_record(candidate, settings=settings)
                )
            elif verb == "uninstall":
                replacement = state_record(
                    None, candidate=candidate or current, settings=settings
                )
            elif verb in ("enable", "disable"):
                if not current:
                    raise PluginError("Install the plugin first.")
                replacement = state_record(
                    current,
                    enabled=verb == "enable",
                    candidate=state["candidate"],
                    backup=state["backup"],
                    settings=settings,
                )
            else:
                rollback = extra is not None
                target = state["backup"] if rollback else candidate
                if (
                    not current
                    or not target
                    or (
                        not rollback
                        and version(target["version"]) <= version(current["version"])
                    )
                ):
                    raise PluginError(
                        "No compatible plugin update or rollback is available."
                    )
                same_permissions = set(target["permissions"]) == set(
                    current["permissions"]
                )
                pending = (
                    (state["candidate"] or current)
                    if rollback and pid not in self.catalog
                    else None
                )
                replacement = state_record(
                    target,
                    enabled=state["enabled"] and same_permissions,
                    candidate=pending,
                    backup=None if rollback else current,
                    settings=settings,
                )
        self.check_change(pid, replacement, states)
        atomic_write(self.path(pid), replacement)


def enabled(state_dir, pid, permission=None):
    """Return whether an installed plugin is enabled and has the requested grant."""
    try:
        with LOCK:
            registry = Registry(state_dir)
            record = registry.read(pid)
            if not record or not record["enabled"]:
                return False
            if permission is not None:
                allowlist = OFFICIAL_PERMISSIONS.get(pid, TEXT_PERMISSIONS)
                if (
                    permission not in allowlist
                    or permission not in record["permissions"]
                ):
                    return False
            registry.check_dependencies(pid, registry.all_states())
            return True
    except (OSError, ValueError, KeyError):
        return False


def register(app, state_dir):
    try:
        registry = Registry(state_dir)
        registry.initialize()
    except (ValueError, OSError):
        # Do not let damaged plugin files block the user's library.
        @app.route(ROUTE, methods=["GET", "POST"])
        def catalog_unavailable():
            return jsonify(
                error="插件目录不可用，请检查安装文件 / Plugin catalog unavailable"
            ), 503

        return

    @app.route(ROUTE, methods=["GET", "POST"])
    def plugin_route():
        try:
            if request.remote_addr not in {"127.0.0.1", "::1"} or urlsplit(
                "//" + request.host
            ).hostname not in {"127.0.0.1", "::1", "localhost"}:
                raise PluginError("Plugins are available only in the local app.")
            with LOCK:
                if request.method == "POST":
                    if (
                        not request.is_json
                        or request.content_length is None
                        or request.content_length > REQUEST_LIMIT
                    ):
                        raise PluginError(
                            "Expected a JSON request smaller than 160 KiB."
                        )
                    body = decode(request.get_data())
                    if not isinstance(body, dict) or set(body) - {
                        "verb",
                        "id",
                        "extra",
                    }:
                        raise PluginError("Expected a plugin action.")
                    verb, pid, extra = (
                        body.get("verb"),
                        body.get("id"),
                        body.get("extra"),
                    )
                    if not isinstance(verb, str) or verb not in VERBS:
                        raise PluginError("Unknown plugin action.")
                    if (verb == "import" and pid != "") or (
                        verb != "import" and not valid_id(pid)
                    ):
                        raise PluginError("Invalid plugin ID.")
                    rollback = (
                        isinstance(extra, dict)
                        and set(extra) == {"rollback"}
                        and extra["rollback"] is True
                    )
                    if (
                        verb not in {"settings", "import"}
                        and extra is not None
                        and not (verb == "update" and rollback)
                    ):
                        raise PluginError("Unexpected settings for this plugin action.")
                    registry.change(verb, pid, extra)
                response = jsonify(registry.views())
        except ValueError as error:
            response = jsonify(
                error=str(error)
                if isinstance(error, PluginError)
                else "Invalid plugin request."
            )
            response.status_code = 400
        except OSError:
            response = jsonify(error="Unable to access the local plugin registry.")
            response.status_code = 400
        response.headers["Cache-Control"] = "no-store"
        return response
