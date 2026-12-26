# Atlas Coach plugins

The desktop registry is available through GET and POST `/desktop/api/plugins` over the authenticated local desktop bridge. Both methods return `{"plugins":[...]}`. A rejected action returns status 400 and a JSON `error` string.

POST accepts an action `{"verb":"enable","id":"calculator"}`. Actions are `install`, `enable`, `disable`, `uninstall`, `update`, `settings`, and `import`. Pass `extra:{"note":"..."}` to `settings`. Pass `id:""` and the manifest object or JSON text as `extra` to `import`. Refer to [the community manifest example](../example.atlas-plugin.json).

## Manifests

- IDs are lowercase ASCII slugs of at most 48 characters. Categories are ASCII slugs of at most 24 characters. The version is numeric `MAJOR.MINOR.PATCH`, and `apiVersion` is the integer `1`. Both `name` and `description` provide Chinese and English text.
- Bundled manifests come from the six files in this directory. The five toolbox plugins start installed and enabled. AI Coach starts installed and disabled.
- A community manifest uses `entry:"content"` with up to 16,000 characters of plain text in `content`. The app displays that text as text. `tools` may be empty or contain the plugin’s own ID. Community IDs, names, and authors cannot impersonate bundled plugins.
- `dependencies` maps plugin IDs to versions such as `"1.0.0"` or minimum versions such as `">=1.0.0"`. A dependency must be installed at a compatible version. Before a plugin can be enabled, its dependencies must also be enabled. Cycles are rejected. A dependency cannot be disabled while an enabled plugin needs it, or uninstalled while any installed plugin needs it. A version change must preserve the requirements of installed plugins.

## Permissions

| Permission | Applies to | Scope |
|---|---|---|
| `text:display` | Community plugins | Display the manifest’s own plain text. This is the only permission a community manifest may declare. |
| `files:choose` | Image editor | Read the file selected through the editor’s file picker. |
| `files:export` | Markdown, graph, and image editors | Export the current tool output from a user action. |
| `browser:geogebra` | GeoGebra launcher | Open the bundled HTTPS links to GeoGebra in the browser. |
| `mcp:calculate` | Scientific calculator | Allow the local MCP server to evaluate scientific expressions while the calculator is enabled. |
| `ai:send` | AI Coach | Allow AI Coach to prepare a request for the configured provider. Each send still requires confirmation. |

Enabling a plugin grants its declared supported permissions. Disabling or uninstalling it clears its effective grants. A change to the requested permission set disables the plugin until the user enables that version.

## Storage and updates

Each plugin uses a separate directory at `<state_dir>/plugins/<id>/`. The UTF-8 `state.json` contains `schema:1`, the installed `manifest`, `installed`, `enabled`, effective `permissions`, `settings`, a staged `candidate`, and the previous version in `backup`. The installed manifest is null when uninstalled. An absent, disabled, or invalid record has no effective permissions. Python callers can use `enabled(state_dir, id, permission)`. External readers should check the schema, installed and enabled flags, the manifest identity, and the matching effective permission.

Importing a community plugin installs it disabled. Importing a newer version stages it for an explicit `update`. The update atomically replaces the state file with the new manifest and the prior manifest as a backup. A failed write preserves the previous state. Passing `extra:{"rollback":true}` to `update` restores the previous version if its dependencies remain compatible. The plugin note is retained.
