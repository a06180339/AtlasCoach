# Atlas Coach v1.0.0 · Windows x64 正式版

从 GitHub Releases 下载 AtlasCoach-v1.0.0-win-x64.zip，完整解压到新目录，打开 AtlasCoachTauri.exe。请保留 runtime 和 WebView2Loader.dll。需要 Windows 10/11 x64 和 Microsoft Edge WebView2 Runtime。程序尚未做代码签名，请核对发布页的 SHA-256。不要关闭系统安全保护。

首次使用可在「我的题目」添加题目、来源、题号和链接，再到「题库」点「训练」。从「工具工作区」打开计算器或图论画布。AI 教练默认关闭，不必提供密钥。日历和账号同步需要网络。

独立版从空库开始，应用数据保存在 %LOCALAPPDATA%/AtlasCoach，移动程序不会移动数据。已有用户请先退出托盘并备份该目录。使用自有 Study 的用户请保留原程序和 paths.json。便携包不含 Study、旧题库、题解或个人笔记。完整版出题台和文件管理需要额外接入 Study。回退时退出新版并启动旧程序，如有必要恢复自行保存的用户目录备份。

## 维护者说明

此包在 Tauri release 构建后，将主程序和 WebView2Loader.dll 置于同一目录。runtime 包含 package-tauri.ps1 列出的 Python 模块、luogu.json 和 plugins 清单，paths.json 仅记录 {"portable":true}。将 CPython 3.13.17 Windows embeddable x64 解压到 runtime/python，使用 pip 将 requirements.txt 的依赖安装到其中的 lib，python313._pth 逐行列出 python313.zip、点号、lib、双点号。不要将开发机的 runtime 或用户目录整体打包。

本项目代码采用 GPL-3.0-only。对应源代码见 https://github.com/a06180339/AtlasCoach/tree/v1.0.0 。依赖授权材料见 licenses、runtime/python/LICENSE.txt 和各 dist-info 目录。
