# Atlas Calculator MCP

The Calculator plugin exposes `atlas_calculate` over MCP STDIO. The server and desktop calculator share the registry and calculation implementation in `client/src/math-api.mjs`. Calculations run locally and the server writes protocol messages to stdout.

## Run from the source checkout

Use the Node.js version required by the desktop project and install its existing dependencies with `npm ci --prefix client`. Run the following from the project directory.

```powershell
node mcp/calculator.mjs
```

By default the server reads `%LOCALAPPDATA%/AtlasCoach/plugins/calculator/state.json`. Calculator must be installed and enabled in Atlas Coach, with the `mcp:calculate` permission. The server checks authorization on every tool listing and call, so disabling the plugin takes effect without restarting the server. Missing or invalid state denies access.

For an alternate profile, pass `--state-dir DIRECTORY` to select the profile root above `plugins`. An MCP client may use `node` as its STDIO command with the absolute path to `mcp/calculator.mjs` as its first argument. Start the server only for clients you want to have access to the authorized calculator.

## Tool input

Pass `{ "operation": "...", "args": { ... } }` as the arguments to `atlas_calculate`.

| Operation | Arguments |
|---|---|
| `evaluate` | `expression`, optional `angle` (`RAD` / `DEG`) and `answer` (number or `{real, imaginary}`) |
| `convert_base` | `value` as a string and `base` as 2, 8, 10 or 16 |
| `gcd`, `lcm` | Integers `a` and `b` |
| `modular_inverse` | Integer `a` and `modulus` greater than 1 |
| `determinant` | Square integer `matrix` with 1 to 16 rows |

Use decimal integer strings for exact input beyond JavaScript's safe integer range. Exact operations return decimal strings. Base conversion also returns the representations keyed by base. Successful responses include `ok`, `operation`, `value`, `display`, and `exact`. Invalid inputs, nonexistent inverses and permission denials return `ok: false` and `error` with a `code` and `message`. MCP provides the same result as JSON text and, where supported, structured content.

## Verify

```powershell
node --test mcp/calculator.test.mjs
```

The test uses a temporary profile, exercises MCP initialization and invocation against the shared calculation API, and checks that disabled, missing, corrupt and unauthorized states deny access.
