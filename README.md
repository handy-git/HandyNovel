# HandyNovel

本地小说续写工作台。导入 TXT 后自动分章，逐章提取事实，再根据全部有效事实生成大纲、角色、风格、时间线、伏笔、金手指、世界观与约束等长期记忆，最后基于最近章节和记忆续写下一章。

项目数据会沉淀到工作区的 `HandyNovel/` 目录，浏览器或桌面窗口只是编辑入口。纯自用、本地运行，只分析并延续当前项目的文本特征。

![HandyNovel 工作台](docs/workbench.png)

## 启动

需要 Node.js 22+ 与 pnpm。

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

打开 `http://localhost:3000`。

浏览器模式用于界面调试：选择工作区和 TXT 的对话框由 Electron 提供，浏览器里需要通过 `NOVEL_WORKSPACE_DIR` 指定工作区，或直接启动桌面 App。

```bash
pnpm typecheck
pnpm lint
pnpm build
```

## 桌面 App

Electron 启动内置的 Next standalone 服务，不需要另外开一个 Node 进程。生产环境加载 `.next/standalone/server.js`。

```bash
pnpm desktop:dev    # 启动开发服务并打开桌面窗口
pnpm desktop:pack   # 当前平台的未安装版 App
```

指定平台的未安装版与安装包：

```bash
pnpm desktop:pack:mac   # macOS arm64 未安装版
pnpm desktop:pack:win   # Windows x64 + arm64 未安装版
pnpm desktop:dist:win   # Windows x64 NSIS 安装包
pnpm desktop:dist:mac   # macOS arm64 未安装版
```

macOS 的 `dmg` 与 `zip` 由 GitHub Actions 构建，见「自动发布」。

打包前会执行 `desktop:prepare`：`pnpm build` 生成 `.next/standalone`，再复制静态资源，确保 Electron 生产环境可以离线启动内置 Next 服务。

## AI 配置

在应用的「设置 → 模型」里填写 API Key、Base URL 与模型，「场景」里为事实提取、章节分析、续写等分别绑定模型。Base URL 使用 OpenAI 兼容的 `/v1` 根路径；指向本机 Ollama（端口 11434）时不需要 API Key。

开发环境可以复制 `.env.example` 为 `.env.local`：

```bash
OPENAI_API_KEY=
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
NOVEL_WORKSPACE_DIR=
```

- `OPENAI_API_KEY` 也可以写成 `AI_API_KEY`
- `NOVEL_WORKSPACE_DIR` 可选。填绝对路径后固定工作区，界面里不能再切换；不填时在桌面 App 首页选择工作目录
- `NOVEL_CONFIG_DIR` 可以覆盖全局配置目录

桌面端的全局配置在 `~/.handy-novel`，只保存必要文件：

- `settings.json`：AI 模型、场景模型、提示词、续写字数等全局设置
- `workspace.json`：工作区历史
- `modelStats.json`：模型调用统计
- `server.log`：内置服务启动和运行日志

浏览器开发模式的全局配置默认在 `./.handy-novel`。Electron/Chromium 的运行缓存写到系统临时目录，不放在 `~/.handy-novel`。

未配置可用模型时，提取、分析和续写会提示检查场景绑定，不会产生结果。

## 自动发布

[.github/workflows/release.yml](.github/workflows/release.yml) 在推送 `main` 或手动触发时运行，版本号取自 `package.json` 的 `version`：

- **推送 `main`**：发布预发布版，tag 为 `v<version>-pre.<run_number>`，例如 `v0.0.2-pre.3`。标记为 prerelease，不占用 Latest
- **手动 Run workflow**：发布正式版 `v<version>`，设为 Latest

每次发布会构建：

- macOS arm64：`macos-26`（Apple Silicon）runner，产物为 `dmg` 与 `zip`
- Windows x64：`windows-latest` runner，产物为 NSIS 安装包 `.exe`

构建产物上传到对应的 GitHub Release，已发布版本见 [GitHub Releases](https://github.com/handy-git/HandyNovel/releases)。发新版前先改 `package.json` 的 `version` 并提交。

## 技术栈

- Next.js 16 App Router、React 19、TypeScript、Tailwind CSS 4
- UI：shadcn/ui + Base UI
- 桌面端：Electron，生产环境加载 Next standalone
- 状态：zustand；接口校验：zod；AI 调用：OpenAI 官方 SDK
- 工作区读写：fs-extra；可拖拽布局：react-resizable-panels

TXT 分章在 `lib/novel.ts`。中文网文 TXT 没有足够通用且热门的稳定解析库，目前用项目内实现。

## 工作区结构

```text
小说工作目录/
  HandyNovel/
    项目.json
    原文.txt
    导出.txt
    分析状态.json
    设置.json
    续写任务.json          有人工修订候选稿时才有
    事实/
      第 1 章.json
      第 2 章.json
    记忆/
      摘要.json
      大纲.json
      风格.json
      时间线.json
      伏笔.json
      金手指.json
      世界观.json
      约束.json
      角色.json
    日志/
      章节/
        第 1 章.json
      搜刮/
        第 1-10 章 事实抽取.json
        第 1-10 章 剧情.json
      续写/
        第九章 正文续写.json
        第九章 续写自检.json
```

业务数据都在 `HandyNovel/` 目录里，可以直接备份或同步整个目录。

## 分发注意

当前 macOS 与 Windows 产物都没有代码签名，macOS 首次打开可能需要在「隐私与安全性」里允许，Windows 会弹出 SmartScreen 提示。正式分发前建议补 Apple Developer ID 签名与 Windows 代码签名。

Electron 包体积明显大于 Tauri，这是保留 Next Route Handlers、Node 文件系统读写和 OpenAI 官方 SDK 的代价。
