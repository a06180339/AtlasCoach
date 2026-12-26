"""Serve Atlas through the parent process's private, newline-delimited JSON pipes."""

import base64
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
import re
import sys
import threading
from urllib.parse import unquote, urlsplit, urlunsplit


ORIGIN = "http://127.0.0.1"
MAX_BODY = 32 * 1024 * 1024
MAX_FRAME = 4 * ((MAX_BODY + 2) // 3) + 128 * 1024
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
METHODS = SAFE_METHODS | {"POST", "PUT", "PATCH", "DELETE"}
REQUEST_HEADERS = {
    "accept",
    "content-type",
    "if-modified-since",
    "if-none-match",
    "if-range",
    "range",
    "x-atlas-csrf",
    "x-atlas-desktop",
}
PRIVATE_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "set-cookie",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
}
ROUTE_PREFIXES = ("/learn/", "/api/", "/static/", "/desktop/api/", "/desktop/assets/")
PARALLEL_PREFIXES = ("/desktop/api/", "/desktop/assets/", "/static/")


class InvalidRequest(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def request_id(value):
    return value if type(value) is int and 0 <= value <= (1 << 53) - 1 else None


def decode_request(message):
    method = message.get("method")
    if not isinstance(method, str) or method not in METHODS:
        raise InvalidRequest("Unsupported request method", 405)

    path = message.get("path")
    if (
        not isinstance(path, str)
        or len(path) > 32768
        or not path.startswith("/")
        or re.search(r"[\x00-\x1f\x7f#]", path)
    ):
        raise InvalidRequest("Expected a local request path")
    route = unquote(path.partition("?")[0])
    if (
        route.startswith("//")
        or re.search(r"[\\\x00-\x1f\x7f]", route)
        or {".", ".."}.intersection(route.split("/"))
    ):
        raise InvalidRequest("Expected a local request path")
    if route not in ("/", "/manage", "/learn", "/desktop/") and not route.startswith(
        ROUTE_PREFIXES
    ):
        raise InvalidRequest("Route is unavailable through desktop IPC", 404)

    incoming = message.get("headers", {})
    if not isinstance(incoming, dict) or len(incoming) > 64:
        raise InvalidRequest("Invalid request headers")
    headers = {}
    for name, value in incoming.items():
        name = name.lower()
        if (
            not isinstance(value, str)
            or len(value) > 8192
            or re.search(r"[\x00-\x08\x0a-\x1f\x7f]", value)
        ):
            raise InvalidRequest("Invalid request headers")
        if name == "origin":
            raise InvalidRequest(
                "WebView origins must be checked by the parent process", 403
            )
        if name in REQUEST_HEADERS:
            headers[name] = value
    if method not in SAFE_METHODS:
        headers["Origin"] = ORIGIN

    encoded = message.get("body", "")
    if not isinstance(encoded, str):
        raise InvalidRequest("Expected a base64 request body")
    if len(encoded) > 4 * ((MAX_BODY + 2) // 3):
        raise InvalidRequest("Request body exceeds the desktop IPC limit", 413)
    try:
        body = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise InvalidRequest("Expected a base64 request body") from None
    if len(body) > MAX_BODY:
        raise InvalidRequest("Request body exceeds the desktop IPC limit", 413)
    return method, path, headers, body, route.startswith(PARALLEL_PREFIXES)


def response_message(identifier, status, headers, body):
    return {
        "id": identifier,
        "status": status,
        "headers": headers,
        "body": base64.b64encode(body).decode("ascii"),
    }


def error_message(identifier, status, message):
    body = json.dumps({"error": message}).encode("utf-8")
    headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    return response_message(identifier, status, headers, body)


class Bridge:
    def __init__(self, host):
        host.origin = ORIGIN
        self.app = host.app
        self.client = self.app.test_client()
        self.cookie_name = self.app.config["SESSION_COOKIE_NAME"]
        login = self.client.get(
            "/desktop/launch",
            base_url=ORIGIN,
            headers={"X-Atlas-Launch": host.token},
        )
        self.desktop_cookie = self.client.get_cookie(
            self.cookie_name, domain="127.0.0.1"
        )
        if login.status_code != 302 or self.desktop_cookie is None:
            raise RuntimeError("Could not initialize the Atlas desktop session")

    def dispatch(self, identifier, method, path, headers, body, parallel):
        # Learning pages use session-backed CSRF tokens and flash messages.
        # Desktop APIs and static files only need the authenticated cookie.
        client = self.client
        if parallel:
            client = self.app.test_client()
            client.set_cookie(
                self.cookie_name, self.desktop_cookie.value, domain="127.0.0.1"
            )
        with client.open(
            path,
            method=method,
            base_url=ORIGIN,
            headers=headers,
            data=body,
            buffered=True,
            follow_redirects=False,
        ) as response:
            response_headers = {
                name: value
                for name, value in response.headers
                if name.lower() not in PRIVATE_HEADERS
            }
            location = response_headers.get("Location")
            if location:
                target = urlsplit(location)
                if target.scheme == "http" and target.netloc == "127.0.0.1":
                    response_headers["Location"] = urlunsplit(
                        ("", "", target.path or "/", target.query, target.fragment)
                    )
            return response_message(
                identifier, response.status_code, response_headers, response.get_data()
            )


def serve(bridge, source, output):
    output_lock = threading.Lock()
    capacity = threading.BoundedSemaphore(32)

    def send(message):
        payload = json.dumps(message, separators=(",", ":")).encode("ascii") + b"\n"
        with output_lock:
            output.write(payload)
            output.flush()

    def process(identifier, request):
        try:
            try:
                result = bridge.dispatch(identifier, *request)
            except Exception:
                logging.exception("Atlas desktop IPC request failed")
                result = error_message(identifier, 500, "Atlas desktop request failed")
            send(result)
        finally:
            capacity.release()

    with (
        ThreadPoolExecutor(max_workers=1) as session_pool,
        ThreadPoolExecutor(max_workers=4) as desktop_pool,
    ):
        while True:
            line = source.readline(MAX_FRAME + 1)
            if not line:
                break
            if len(line) > MAX_FRAME:
                while line and not line.endswith(b"\n"):
                    line = source.readline(MAX_FRAME + 1)
                send(error_message(None, 413, "Desktop IPC frame is too large"))
                continue
            if not line.endswith(b"\n"):
                send(error_message(None, 400, "Incomplete desktop IPC frame"))
                break
            identifier = None
            try:
                try:
                    message = json.loads(line)
                except (ValueError, RecursionError):
                    raise InvalidRequest("Invalid desktop IPC JSON") from None
                if not isinstance(message, dict):
                    raise InvalidRequest("Expected a desktop IPC object")
                identifier = request_id(message.get("id"))
                if identifier is None:
                    raise InvalidRequest("Expected a non-negative integer request ID")
                request = decode_request(message)
            except InvalidRequest as error:
                send(error_message(identifier, error.status, str(error)))
                continue
            pool = desktop_pool if request[-1] else session_pool
            capacity.acquire()
            pool.submit(process, identifier, request)


def main():
    # Keep route output and child-process diagnostics off the protocol stream.
    with os.fdopen(os.dup(sys.stdout.fileno()), "wb") as output:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        sys.stdout = sys.stderr
        import host

        serve(Bridge(host), sys.stdin.buffer, output)


if __name__ == "__main__":
    main()
