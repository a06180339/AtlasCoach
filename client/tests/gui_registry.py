"""Expose the local plugin registry to the isolated browser test over STDIO."""
import json
from pathlib import Path
import sys
import types

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
try:
    import flask  # noqa: F401
except ModuleNotFoundError as error:
    if error.name != "flask":
        raise
    # The fixture calls Registry directly and never uses Flask routing.
    sys.modules["flask"] = types.SimpleNamespace(jsonify=None, request=None)

from plugins import PluginError, Registry

registry = Registry(sys.argv[1])
registry.initialize()
for line in sys.stdin:
    try:
        payload = json.loads(line)
        if payload is not None:
            registry.change(payload["verb"], payload["id"], payload.get("extra"))
        reply = {"result": registry.views()}
    except PluginError as error:
        reply = {"error": str(error)}
    print(json.dumps(reply), flush=True)
