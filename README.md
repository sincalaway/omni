<p align="center">
  <img src="resources/build/icon.png" width="96" alt="Omni" />
</p>

<h1 align="center">Omni</h1>

<p align="center">
  开源的跨平台并行 Agent 开发 IDE。让多个编码 Agent 在隔离工作区中并行工作，在一个界面里完成编排、终端操作、代码审查和远程协作。
</p>

<p align="center">
  <a href="https://github.com/sincalaway/omni">GitHub</a> ·
  <a href="https://github.com/sincalaway/omni/releases">Releases</a> ·
  <a href=".github/CONTRIBUTING.md">参与贡献</a> ·
  <a href="LICENSE">MIT License</a>
</p>

---

## 项目能做什么

Omni 不是单一聊天工具，而是一套围绕编码 Agent 构建的开发工作台：

- **多 Agent 并行编排**：将复杂任务交给协调 Agent，由它拆分工作、启动多个 Worker，并在独立工作区中汇总结果。
- **聊天与终端无缝切换**：在图形化 Chat UI 与原始 CLI 终端之间继续同一个 Agent 会话。
- **隔离工作区**：使用 Git worktree 或普通文件夹工作区并行运行任务，减少不同 Agent 之间的文件冲突。
- **远程与跨主机执行**：在本机、SSH 主机、Remote Omni Server 或云 VM 上运行工作区。
- **代码审查与 Git 工作流**：查看差异、在具体代码行添加评论、生成提交与 PR 描述，并把 CI 失败或 review 意见交回 Agent 处理。
- **GitHub / Linear / Bot 集成**：从任务创建开发工作区，并通过 Slack、GitHub 等入口与 Agent 协作。
- **浏览器与计算机操作**：内置浏览器、Design Mode、浏览器自动化和桌面应用操作能力。
- **CLI 与自动化**：通过 `omni` 命令创建工作区、启动 Agent、驱动浏览器、管理插件、执行定时任务和 webhook 自动化。
- **插件与 Skills**：扩展主题、编辑器、语言支持、面板和可复用技能。
- **移动端 Companion**：在 iOS / Android 上监控 worktree、查看终端输出、接收通知并发送后续指令。
- **只读 Python Agent**：使用 Qoder Agent SDK 分析本地项目，禁止修改文件或执行命令，并阻止读取凭证和敏感目录。

## 项目组成

| 组件         | 说明                                        | 主要入口                             |
| ------------ | ------------------------------------------- | ------------------------------------ |
| 桌面端       | Electron 主进程、React 渲染器和本地运行时   | `src/main/index.ts`、`src/renderer/` |
| CLI          | 供人和 Agent 使用的命令行接口               | `src/cli/index.ts`、`src/cli/specs/` |
| 移动端       | Expo / React Native Companion 应用          | `mobile/index.js`、`mobile/app/`     |
| Python Agent | 只读项目分析工具，可打包为 Windows 安装程序 | `agent.py`、`build.py`               |
| 原生与共享包 | Windows 原生模块、进程隔离和共享运行时      | `native/`、`src/packages/`           |

## 支持的编码 Agent

Omni 面向 CLI Agent 设计，可接入本机已安装并完成认证的 Agent，包括 Claude Code、Codex、Cursor、OpenCode、Qwen Code、Pi 等。具体模型、账号和工具权限取决于对应 Agent 的配置。

## 技术栈

- **桌面端**：Electron、React、TypeScript、Vite、Tailwind CSS
- **CLI / 后端运行时**：Node.js 24、TypeScript、WebSocket、SSH
- **移动端**：Expo、React Native、React Native WebView
- **Python Agent**：Python 3.12、Qoder Agent SDK、PyInstaller、Inno Setup
- **工程化**：pnpm workspace、Vitest、Playwright、GitHub Actions

## 目录结构

```text
.
├── src/
│   ├── main/          # Electron 主进程、Agent、工作区、Git、远程运行时
│   ├── preload/       # Electron 预加载与 IPC 边界
│   ├── renderer/      # React 桌面界面
│   ├── cli/           # omni 命令实现与命令规范
│   ├── shared/        # 跨进程共享类型与逻辑
│   └── packages/      # 进程隔离等 workspace 包
├── native/            # 平台原生模块
├── mobile/            # 独立 lockfile 的 Expo / React Native 应用
├── config/            # 构建、测试、发布和静态检查配置
├── .github/workflows/ # CI、构建与发布工作流
├── agent.py           # 只读 Python Agent
├── build.py           # Python Agent EXE / 安装包构建
└── resources/         # 图标与静态资源
```

## 本地开发

### 环境要求

- Node.js **24**
- pnpm **12.18.0**（由 `package.json` 的 `packageManager` 固定）
- Bun **1.4.4**（由 `config/.bun-version` 固定）
- Python 3 和 C++ 编译工具链，用于 `node-pty` 等原生模块
- 开发移动端时：Xcode 或 Android Studio，以及 Expo Go / Development Client

各平台的详细依赖见 [docs/development.md](docs/development.md)。

### 安装并启动桌面端

```bash
git clone https://github.com/sincalaway/omni.git
cd omni

corepack enable
pnpm install
pnpm -C mobile install --frozen-lockfile

pnpm dev
```

`pnpm dev` 会构建 workspace 包、准备 Electron 原生运行时并启动桌面应用。只开发 Web 渲染器时可以使用：

```bash
pnpm dev:web
```

### 常用命令

| 命令                 | 用途                                         |
| -------------------- | -------------------------------------------- |
| `pnpm build:cli`     | 构建 `omni` CLI                              |
| `pnpm build:desktop` | 类型检查并构建桌面端资源                     |
| `pnpm build`         | 构建桌面端与原生模块                         |
| `pnpm build:win`     | 构建 Windows 安装包                          |
| `pnpm build:mac`     | 构建 macOS 安装包                            |
| `pnpm build:linux`   | 构建 Linux 安装包                            |
| `pnpm typecheck`     | 运行 TypeScript 类型检查                     |
| `pnpm test`          | 运行 Vitest 测试                             |
| `pnpm test:e2e`      | 运行 Playwright Electron E2E 测试            |
| `pnpm check:changed` | 运行当前变更对应的格式、lint、类型和测试门禁 |

> Linux 原生构建和打包需要 Docker；跨架构发布构建前先运行 `pnpm install:release`。

## 移动端开发

移动端拥有独立的 `pnpm-lock.yaml`。先启动桌面端，让 Mobile RPC 服务监听 `6768` 端口，再启动 Metro：

```bash
pnpm -C mobile start
```

构建或运行原生应用：

```bash
pnpm -C mobile android
pnpm -C mobile ios
```

在桌面端 `Settings > Mobile` 中扫码配对。物理设备与桌面端需要处于同一局域网；Android 模拟器使用 `ws://10.0.2.2:6768`。完整说明见 [mobile/README.md](mobile/README.md)。

## Python Agent

Python Agent 用于对本地代码做只读分析，例如梳理架构、定位实现、总结潜在问题。它只允许 `Read`、`Glob`、`Grep`，不能写文件或执行 shell 命令，并会拒绝访问 `.env`、凭证文件、`.git`、`.ssh`、依赖目录等敏感路径。

### 运行

1. 复制 `.env.example` 为 `.env`，设置 `QODER_PERSONAL_ACCESS_TOKEN`。
2. 创建虚拟环境并安装依赖：

```bash
python -m venv .venv

# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
# .venv\Scripts\Activate.ps1

python -m pip install -r requirements.txt
```

3. 执行分析任务：

```bash
python agent.py "分析这个项目的架构，并引用具体文件路径" --cwd . --max-turns 12
```

可用 `--model <model-id>` 指定模型，`--max-turns` 的可选范围为 1–50。

### 构建 Windows 安装包

在已激活的虚拟环境中安装构建依赖，并确保 `ISCC.exe` 位于 `.tools/InnoSetup` 或 `PATH`：

```bash
python -m pip install -r requirements-build.txt -r requirements.txt
python build.py
```

产物：

- `dist/OMNI-Agent/OMNI-Agent.exe`
- `installer/OMNI-Agent-Setup-1.0.0.exe`

也可以通过 GitHub Actions 构建并发布：

- [构建工作流](https://github.com/sincalaway/omni/actions/workflows/build-python-agent-installer.yml)
- [Python Agent 1.0.0 Release](https://github.com/sincalaway/omni/releases/tag/omni-agent-v1.0.0)

## 文档与反馈

- [贡献指南](.github/CONTRIBUTING.md)
- [开发环境指南](docs/development.md)
- [移动端开发指南](mobile/README.md)
- [问题反馈](https://github.com/sincalaway/omni/issues)
- [全部版本](https://github.com/sincalaway/omni/releases)

## License

Omni 基于 [MIT License](LICENSE) 开源。
