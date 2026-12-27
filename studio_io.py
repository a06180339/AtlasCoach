"""Study workspace locking and atomic saves, without its app or data dependencies."""

import os, tempfile, time, threading
from contextlib import contextmanager
from pathlib import Path

_locks = {}
_WINDOWS_REPLACE_RETRY_DELAYS = (0.05, 0.1, 0.2, 0.4, 0.8, 1)


class AtomicReplaceBusy(OSError):
    """Windows did not allow an atomic replacement within the retry window."""

    def __init__(self, path, original):
        self.path = path
        self.winerror = original.winerror
        super().__init__(f"无法替换 {path.name}（WinError {self.winerror}）")


def atomic_text(path, content):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".atlas-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        for attempt in range(len(_WINDOWS_REPLACE_RETRY_DELAYS) + 1):
            try:
                os.replace(temporary, path)
                break
            except OSError as error:
                # Windows can deny rename while a reader, indexer, or scanner
                # briefly holds the file. Retry only the rename, not the write.
                if getattr(error, "winerror", None) not in (5, 32, 33):
                    raise
                if attempt == len(_WINDOWS_REPLACE_RETRY_DELAYS):
                    raise AtomicReplaceBusy(path, error) from error
                time.sleep(_WINDOWS_REPLACE_RETRY_DELAYS[attempt])
    finally:
        try:
            os.unlink(temporary)
        except OSError:
            # Best-effort cleanup; don't mask the original write/replace error.
            pass


@contextmanager
def workspace_lock(base):
    """Serialize complete read-modify-write requests, including across processes."""
    path = Path(base).resolve() / ".atlas-local" / "workspace.lock"
    if path.resolve() != path or (path.exists() and path.stat().st_nlink > 1):
        raise OSError("Unsafe workspace lock path")
    path.parent.mkdir(parents=True, exist_ok=True)
    mutex = _locks.setdefault(str(path.resolve()), threading.RLock())
    with mutex:
        with path.open("a+b") as handle:
            handle.seek(0, 2)
            if not handle.tell():
                handle.write(b"0")
                handle.flush()
            deadline = time.monotonic() + 8
            while True:
                try:
                    handle.seek(0)
                    if os.name == "nt":
                        import msvcrt

                        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except OSError:
                    if time.monotonic() > deadline:
                        raise TimeoutError("另一个保存操作尚未完成，请稍后再试。")
                    time.sleep(0.05)
            try:
                yield
            finally:
                handle.seek(0)
                if os.name == "nt":
                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    fcntl.flock(handle, fcntl.LOCK_UN)
