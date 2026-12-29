# Atlas Coach

简体中文 · [English](README.en.md)

面向 OI 和 ICPC 的 Windows 桌面训练工具。用题目、计划和实际提交串起选题、练习、复盘与补题。

[下载 Windows x64 正式版](https://github.com/a06180339/AtlasCoach/releases/latest) · [首次启动与升级](PORTABLE.md)

## 界面预览

所有截图均使用虚构题目和演示笔记。

![知识树](screenshots/zh/knowledge.png)

<details>
<summary>展开查看其余五张截图</summary>

![出题台](screenshots/zh/authoring.png)

![题面预览](screenshots/zh/formula.png)

![个人题库](screenshots/zh/personal.png)

![文件中心](screenshots/zh/files.png)

![插件市场](screenshots/zh/market.png)

</details>

## 从这里开始

- **偏好与来源** 支持 Codeforces、AtCoder 和洛谷。洛谷 UID 可同步公开通过题目。需要提交日期时，在本机录入本人的洛谷 Cookie 并明确绑定。登录态可能失效。
- **训练与专注** 可以从题库创建关联训练，按项目筛选，切页时保留计时。托盘、通知、定期同步检查与每日备份均在偏好中开启。
- **做题分析** 包含打卡热力图、CF 评级曲线、专题分布、难度校准、薄弱专题与补题队列。周报可以对比相邻七天并导出 CSV。
- **工具工作区** 包含 Markdown 和公式编辑、图论画布、图片工具、科学计算器与 GeoGebra 官网入口。
- **AI 教练** 在本机保存会话。选择要附加的内容，预览请求后再发送。支持分级提示、题解审阅和难度估计。请自行核对模型输出。

## 个人题库和文件中心

在「我的题目」中管理完成状态、笔记和关联题解。接入 Study 时还可以按来源、知识点及复习状态筛选。独立版的「文件中心」支持新建笔记、关联题目或知识点、预览、归档和恢复。接入 Study 时可预览已登记的文件、复制路径或打开所在目录。

## 出题台 · Problem Studio

点击「新建题目」，填写题目名称、背景、题目描述、输入输出格式、样例和提示。预览 Markdown 和数学公式后保存题面，即可编写关联题解。题面与题解可分别下载。英文模式下保存的题面使用英文分节标题，正文和样例保持原样。

启用 AI 教练后，可选择估难度、审阅题解或起草题解。估计值仅供参考。无需启用 AI 即可使用编辑器。

## 安装和开发

从 1.1 起，独立版自带出题台与 Markdown 笔记，支持样例、题解关联和公式预览。已有 Study 的用户可继续连接原目录。AI 教练默认关闭，可在插件市场启用。详见[系统架构](ARCHITECTURE.md)、[插件开发指南](plugins/README.md)、[计算器 MCP](mcp/README.md) 和[验收与回滚](RELEASE.md)。开发环境、构建和恢复步骤见 [TAURI.md](TAURI.md)。该项目使用了 AI 开发。

## 致谢与授权

训练工作流参考 [CP Coach](https://github.com/rjamshidbek01-uz/cp-coach)，统计和补题设计参考 [TLE](https://github.com/cheran-senthil/TLE)，工具设计参考 [7fa4 Chat](https://github.com/for-fo-f-zsq/7fa4-chat)，未打包上述项目的源码、数据库或安装包。

Atlas Coach 自有代码采用 [GPL-3.0-only](LICENSE)。第三方依赖与资源遵循各自的授权，详见 [第三方说明](THIRD_PARTY.md)。


## 支持开发

Atlas Coach 可以免费使用。欢迎提交可复现的问题、改进文档或 PR。

欢迎[在爱发电支持开发 ❤️](https://afdian.com/a/PeppaPig) 喵！你们的赞助会被拿来加速项目的开发。

### 工具工作区

- **VisualMania** 支持在本地逐步运行 C++ 和 Python，查看变量、递归和数据结构。[来源与构建](visualmania/README.md)
- **图论编辑器** 支持粘贴边表、拖动节点、编辑边权、自动布局和遍历演示。
- **计算器** 支持离线函数绘图，也可点击加载 Quick Math Calc 在线工具。
