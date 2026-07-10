# HandyNovel

本地小说续写工作台。导入 TXT 后自动分章，逐章搜刮并沉淀大纲、角色、风格、金手指、世界观与伏笔，再基于最近章节续写下一章。

项目数据会沉淀到工作区的 `HandyNovel/` 目录，浏览器或桌面窗口只是编辑入口。

当前假设：纯自用、本地运行、只分析并延续当前项目文本特征，不做公开分发和现实作者仿写。

## 启动

```bash
npm run dev
```

打开 `http://localhost:3000`。

## 桌面 App

本项目已改造成 Electron + Next standalone 桌面 App。这里选择 Electron 而不是 Tauri，原因是当前项目已经依赖 Next Route Handlers、Node 文件系统读写和 OpenAI 官方 SDK；Electron 可以直接复用这些能力。Tauri 更轻，但需要把服务端文件读写、AI 调用和工作区 API 迁到 Rust 或 sidecar，当前改造成本更高。

开发调试：

```bash
npm run desktop:dev
```

生成本机未安装版 App：

```bash
npm run desktop:pack
```

只生成 macOS arm64 未安装版：

```bash
npm run desktop:pack:mac
```

只生成 Windows x64 / arm64 未安装版：

```bash
npm run desktop:pack:win
```

macOS M 系列芯片安装包：

```bash
npm run desktop:dist:mac
```

Windows x64 / arm64 安装包：

```bash
npm run desktop:dist:win
```

打包前会执行 `desktop:prepare`，生成 `.next/standalone` 并复制静态资源到 standalone 内部，确保 Electron 生产环境可以离线启动内置 Next 服务。

当前已验证：

- macOS arm64 安装包：项目根目录 `HandyNovel-mac-arm64.dmg`
- macOS arm64 压缩包：项目根目录 `HandyNovel-mac-arm64.zip`
- macOS arm64 未安装版：`dist/mac-arm64/HandyNovel.app`
- Windows x64 未安装版资源布局：`dist/win-unpacked`

Windows arm64 脚本和配置已补齐；当前 macOS 环境下 Windows arm64 解包阶段耗时过长，建议在 Windows 机器或 CI 上执行 `npm run desktop:pack:win` 做最终产物验证。

## AI 配置

不配置 key 时会使用本地模拟结果，方便先调 UI。

```bash
cp .env.example .env.local
```

然后填写：

```bash
OPENAI_API_KEY=
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
NOVEL_WORKSPACE_DIR=
```

`AI_BASE_URL` 使用 OpenAI-compatible `/v1` 根路径即可。

`NOVEL_WORKSPACE_DIR` 可选。如果要像 Codex 一样固定到某个小说工作目录，可以填绝对路径，例如 `/Users/handy/小说工作目录`。不配置时，桌面 App 首页只选择工作目录，不会把小说项目默认写进 `~/.handy-novel`。

桌面 App 的全局配置目录是 `~/.handy-novel`，只用于保存必要的全局文件：

- `settings.json`：AI 模型、场景模型、提示词、续写字数等全局设置
- `workspace.json`：上次选择的工作目录
- `server.log`：内置服务启动和运行日志

Electron/Chromium 的运行缓存会写到系统临时目录，不放在 `~/.handy-novel`。

## 开源库选型

- UI：shadcn/ui + Base UI
- 状态持久化：zustand
- 工作区文件读写：fs-extra
- 工作区目录名：slugify
- 导出下载：file-saver
- 接口校验：zod
- AI 调用：OpenAI 官方 SDK
- 可拖拽布局：react-resizable-panels
- TXT 导入：react-dropzone

TXT 分章和本地启发式分析暂时保留在 `lib/novel.ts`。中文网文 TXT 分章没有足够通用且热门的稳定库，后续如果接入更成熟的解析器，再替换这部分。

## 工作区结构

```text
小说工作目录/
  HandyNovel/
    项目/
      项目.json
      原文.txt
      导出.txt
      分析状态.json
      事实/
        1.json
        2.json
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
          第 1-10 章.json
        搜刮/
          第 1-10 章 事实抽取.json
          第 1-10 章 剧情.json
        续写/
          chapter-0001 续写 章节规划.json
          chapter-0001 续写 正文续写.json
          chapter-0001 续写 续写自检.json
```

## 分发注意

当前 macOS 产物没有 Developer ID 签名；纯自用可以直接运行，正式分发前建议补 Apple Developer ID 签名和 Windows 代码签名。

Electron 包体积会明显大于 Tauri，这是保留 Next/Node 服务端能力的代价。后续如果要压缩体积，可以把工作区 API 和 AI 调用下沉到更小的本地服务，再考虑迁回 Tauri。
