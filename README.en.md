> Selecciona ES en la barra superior para usar Atlas Coach en español. Algunos temas avanzados y mensajes antiguos siguen en inglés o chino.

# Atlas Coach

[简体中文](README.md) · English

Atlas Coach is a Windows desktop app for competitive programmers. Plan a practice session, keep track of contests, and turn a problem idea into a statement and editorial. Your library stays on your computer.

[Download for Windows x64](https://github.com/a06180339/AtlasCoach/releases/latest) · [Report a bug](https://github.com/a06180339/AtlasCoach/issues)

## Screenshots

All screenshots use fictional problems and notes.

![Knowledge Tree](screenshots/en/knowledge.png)

<details>
<summary>View five more screenshots</summary>

![Problem Studio](screenshots/en/authoring.png)

![Statement Preview](screenshots/en/formula.png)

![My Problems](screenshots/en/personal.png)

![File Center](screenshots/en/files.png)

![Plugin Marketplace](screenshots/en/market.png)

</details>

## Get started

1. Download the Windows x64 ZIP from Releases, extract the entire folder, and run **AtlasCoachTauri.exe**. Keep the runtime folder and WebView2 loader next to the executable. Windows 10 or 11 with Microsoft Edge WebView2 is required.
2. Select **EN** in the top bar. The standalone app starts with an empty library. You can use the core features without an AI account, Codex, or a separate Python installation.
3. Add a problem, link it to a topic, and start a timed practice session. You can switch pages while the timer runs.

The latest release may lag behind the source tree. This source revision includes English labels for topics, Problem Studio, My Problems, and File Center. Custom names, problem titles, and notes keep their original language. Some legacy Study screens still use Chinese.

## My Problems and File Center

Use **My Problems** for your own problem list. In the standalone app, open a problem to update its status and notes, or select **Editorial** to write a linked explanation. When connected to Study, you can also filter by judge, topic, and review status.

Open **File Center** to find notes and editorials. In the standalone app, select **New note** for a standalone document, or choose a problem or topic to create a linked note. You can preview Markdown, archive notes, and restore them later. When connected to Study, you can preview indexed files or copy their paths.

## Problem Studio

Open **Problem Studio → New problem**. Give the problem a title, describe the task, and specify the input and output formats. Add a background story if it helps. Use **Add sample** for each input/output pair. Put constraints and sample explanations in **Notes and constraints**.

In the standalone app, choose **Preview statement** to check Markdown and LaTeX, then **Save statement**. The editorial editor becomes available after the first save. Each problem has its own folder with a `problem.md` and an optional `solution.md`. You can download either document separately. When editing externally, keep the section markers intact.

English mode uses English section headings when saving a standalone statement. It leaves your writing and sample contents unchanged. If you connect an existing Study installation, its own editor controls the file format.

**Optional AI tools** can estimate difficulty, review an editorial, or draft one. Enable AI Coach in the plugin marketplace and configure a provider first. Check what you are sending before you confirm. Difficulty estimates are suggestions, not official ratings.

## Training and analysis

- **Knowledge tree** — Explore related problems and search by English topic name, Chinese name, or alias. Try “Fenwick”, “Tree DP”, or “最短路” when your library contains these topics.
- **Contest calendar and focus sessions** — Plan training, link problems, and enable reminders in settings.
- **Judge accounts** — Connect Codeforces, AtCoder, or Luogu. Public Luogu profiles provide solved problems. Dated submissions require your own valid Luogu session. Never share cookies or API keys in issues.
- **Practice reports** — Explore activity, Codeforces rating history, topic coverage, and unsolved problems. Compare consecutive seven-day periods and export CSV reports.
- **Tools** — Open a graph canvas, calculator, Markdown editor, or GeoGebra website from the workspace. Manage optional tools separately in the plugin marketplace.

## Data and upgrades

Exit Atlas Coach from the system tray before upgrading. Back up `%LOCALAPPDATA%/AtlasCoach` and any custom library separately. Extract the new release into a fresh folder. Keep your previous version and local configuration until you verify your data.

The default standalone library is in `%LOCALAPPDATA%/AtlasCoach/library`. To choose another location, set `library_parent` in `runtime/paths.json` alongside `"portable": true`. For example, an existing local directory `D:/OI` uses `D:/OI/AtlasCoach-Library`. This switches the library without moving existing files. Notes and authored problems need their own backups.

## Development and credits

Atlas Coach uses React, Tauri, Rust, and Python. AI tools assisted development. See the [build guide](TAURI.md), [architecture](ARCHITECTURE.md), and [plugin guide](plugins/README.md) for technical details in Chinese.

[CP Coach](https://github.com/rjamshidbek01-uz/cp-coach) inspired the training workflow, [TLE](https://github.com/cheran-senthil/TLE) inspired the analytics and upsolving tools, and [7FA4 Chat](https://github.com/for-fo-f-zsq/7fa4-chat) inspired the tool workspace.

Atlas Coach code is licensed under [GPL-3.0-only](LICENSE). See [third-party notices](THIRD_PARTY.md) for dependency licenses.

Feedback, reproducible bug reports, and pull requests are welcome. You can also [support development on Afdian](https://afdian.com/a/PeppaPig).

### Tools

- **VisualMania** steps through C++ and Python locally and visualizes variables, recursion and data structures. [Source and build](visualmania/README.md)
- **Graph editor** supports edge lists, draggable nodes, editable weights, automatic layouts and traversal playback.
- **Calculator** plots functions offline and can open Quick Math Calc online on request.
