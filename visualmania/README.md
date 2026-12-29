
# VisualMania for Atlas Coach

Adapted from [undht/VisualMania](https://github.com/undht/VisualMania/tree/61103115083b7b607a807e8f26936ad618a939ab) under [AGPL-3.0](LICENSE). The Atlas version changes the workbench layout, colors, localization and theme handling. It runs on its own origin in an embedded frame. The upstream standard edition is included here with the source and build files needed for this integration.

Run npm ci and npm run build in ../client. The prebuild step installs the pinned VisualMania dependencies and prepares Pyodide and verified wheels. The first build requires network access. The desktop packaging script copies dist into the visualmania directory beside the executable. For a standalone build in this directory, run npm ci --ignore-scripts followed by npm run build.

Atlas integration sources are in client/src/VisualMania.jsx and client/src-tauri/src/visualmania.rs in the [Atlas Coach repository](https://github.com/a06180339/AtlasCoach).
