# Atlas Coach

Windows 桌面训练工具。React + Tauri 2，使用 Python 本地数据服务，可选接入 Study。桌面程序不依赖 Codex 对话目录。

## 本地开发

安装 Node.js、Rust MSVC 构建工具、WebView2 和 Python 3.10+。执行 python -m pip install -r requirements.txt。空库模式使用 PATH 中的 python.exe，或在本地 paths.json 里只填 python 绝对路径。连接现有 Study 时参考 paths.example.json，另填 atlas 并安装对应环境的依赖。不要提交实际配置。下列 Python 全量测试及桌面冒烟使用 Study，独立模式可执行 python -m unittest tests_core tests_plugins tests_studio，打包时去掉 -TestOnly。

在项目根目录运行 PowerShell。若已安装到 PATH 的 Rust 可用，可略过 env.ps1。随本机工作区保留的 toolchain 只供本机开发。

~~~powershell
if (Test-Path toolchain/rustup) { . ./env.ps1 }
$p=Get-Content paths.json -Raw | ConvertFrom-Json
$env:PYTHONPATH=$p.atlas
& $p.python -B -m unittest discover -p 'tests_*.py'
Set-Location client
npm ci
npm run build
Set-Location src-tauri
cargo build --release --locked
Set-Location ../..
./package-tauri.ps1 -Release -TestOnly
./package-tauri.ps1 -Release -TestOnly -Install
~~~

## 本机数据与回滚

- 用户目录为 %LOCALAPPDATA%/AtlasCoach。账号快照仅用于本机统计。桌面输入的 Cookie 使用 Windows DPAPI，绑定时还可以复用 Study 已保存的登录态。清除桌面绑定不会清除 Study 的凭据。
- 开启自动备份后，应用运行期间按 UTC 每天备份一次。也可在设置中手动备份，同日更新同名 ZIP。备份包含 planner.json、sync-settings.json、Study 的 data.json 中存在的文件。ZIP 未加密，请保存在私人目录。未包含笔记、候选题库、会话或 API Key。
- 恢复前退出应用和 Study，另存当前文件。核对 ZIP 中日期和文件名，将前两个文件恢复到本机用户目录，data.json 恢复到 Study 根目录。无需恢复登录凭据。
- 编译版升级前保留上一次可执行文件及其对应 runtime 目录。退出托盘程序后，再启动上一版。不要混用不同版本的程序与适配层。
- 后台定时检查仅在应用运行时生效。账号按 6 小时、赛程按 1 小时缓存更新。默认启动仍检查到期缓存。系统通知可能受到 Windows 专注助手和通知权限影响。

