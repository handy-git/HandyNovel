# HandyNovel

HandyNovel 是一个本地小说续写工作台，面向在电脑上写长篇小说的作者。导入 TXT 后自动分章，用 AI 从原文提取事实、整理长期记忆，再基于最近章节和记忆续写下一章。项目、章节、事实和日志都以本地文件保存，可以直接用文件管理器查看和备份。

![HandyNovel 工作台](docs/workbench.png)

## 它能做什么

- **管理章节**：导入 TXT 自动分章；搜索、排序章节，切换显示完整标题或只显示章节号；编辑正文，保存草稿。
- **提取事实**：按批次从章节原文提取事件、时间线、角色、设定、伏笔、金手指、世界观、约束与风格。可以暂停、继续。
- **生成长期记忆**：根据全部有效事实生成大纲、角色、风格、时间线、伏笔、金手指、世界观与约束，按状态筛选，逐条修改。章节分析失败时自动重试可用的模型。
- **续写下一章**：基于最近章节和长期记忆生成章节规划、正文草稿和自检结果。生成过程中可以查看进度、耗时与 token 统计。
- **人工修订**：对续写候选稿输入修改要求，让 AI 按意见修订；保留多个版本，可以前后切换、对比差异，满意后保存章节或放弃候选稿。
- **整理格式**：对单章正文整理格式，成功后会保留原文快照，可以还原或对比差异。
- **导出与同步**：把续写内容导出为 TXT；在设置里配置 WebDAV 后点击「立即同步」可把工作目录同步到云端；右键章节可以上传章节到自定义接口。
- **模型与提示词**：在「设置」里管理多个 OpenAI 兼容模型，为事实提取、各类分析、续写等场景分别绑定模型，调整提示词和温度。

## 安装

从 [GitHub Releases](https://github.com/handy-git/HandyNovel/releases) 下载对应平台的安装包：

- macOS（Apple Silicon）：`.dmg`，或 `.zip`
- Windows（x64）：`HandyNovel.Setup.<version>.exe`

安装包目前没有代码签名。macOS 首次打开如果被拦下，到「系统设置 → 隐私与安全性」里允许；Windows 会弹出 SmartScreen 提示，选择「仍要运行」。

也可以从源码运行，需要 Node.js 22+ 与 pnpm：

```bash
pnpm install
pnpm dev
```

打开 `http://localhost:3000`。浏览器里通过 `NOVEL_WORKSPACE_DIR` 指定工作目录；选择文件夹和 TXT 的对话框由桌面 App 提供。

## 快速开始

1. 打开桌面 App，选择一个小说工作目录（或新增工作目录）。
2. 选择工作目录里的 TXT 导入，自动分成章节。
3. 打开「设置 → 模型」，填写 API Key、Base URL 和模型；「场景」里确认各功能使用的模型。使用本机 Ollama（端口 11434）时不需要 API Key。
4. 回到 AI 面板，点击「提取事实」，提取完成后点击「生成记忆」。
5. 点击「续写 1 章」，等待规划、正文和自检完成；需要时可以继续人工修订。
6. 点击「保存章节」写入项目，或点击「导出」保存为 TXT。

全局设置和统计保存在 `~/.handy-novel`，小说项目保存在所选工作目录下的 `HandyNovel/` 文件夹。运行缓存放在系统临时目录，不与小说数据混在一起。

## 配置

在应用的「设置」里可以直接完成大部分配置，不需要改文件。开发环境也可以复制 `.env.example` 为 `.env.local`：

```bash
OPENAI_API_KEY=
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
NOVEL_WORKSPACE_DIR=
```

- `OPENAI_API_KEY`：默认模型的 API Key，也可以写成 `AI_API_KEY`
- `AI_BASE_URL`：OpenAI 兼容的 `/v1` 根路径
- `AI_MODEL`：默认模型名
- `NOVEL_WORKSPACE_DIR`：填绝对路径后固定工作目录，界面里不能再切换
- `NOVEL_CONFIG_DIR`：覆盖全局配置目录

未配置可用模型时，提取、分析和续写会提示检查场景绑定，不会产生结果。

## 数据保存在哪里

```text
工作目录/
  HandyNovel/
    项目.json          章节、记忆和续写草稿
    原文.txt           当前项目原文
    导出.txt           续写内容导出
    分析状态.json      已分析章节进度
    设置.json          工作区级设置
    续写任务.json      未完成的人工修订候选稿
    事实/              按章节保存的事实文件
    记忆/              摘要、大纲、角色、风格、时间线等记忆文件
    日志/              章节分析、事实提取和续写的详细记录
```

`HandyNovel/` 目录可以直接备份、复制或同步到另一台电脑。

## 常见问题

**没有 API Key 能用吗？**

界面可以浏览和编辑已有项目，但事实提取、记忆生成、续写和格式整理都需要先配置可用模型。指向本机 Ollama 时不需要 API Key。

**续写结果不写入项目？**

续写先生成候选稿，点击「保存章节」后才会写入；不满意可以「放弃候选稿」。

**改坏了内容怎么办？**

正文编辑未保存前不会覆盖项目。格式整理成功后会保留原文快照，可以还原；续写候选稿也可以恢复到上一版。

**为什么桌面安装包比较大？**

桌面 App 使用 Electron 加载内置的 Next.js 服务，完整复用现有本地文件读写和 AI 调用能力，体积比 Tauri 大。

## 开发

```bash
pnpm typecheck
pnpm lint
pnpm build
```

桌面开发与打包：

```bash
pnpm desktop:dev    # 启动开发服务并打开桌面窗口
pnpm desktop:pack   # 当前平台的未安装版 App
pnpm desktop:dist:win   # Windows x64 NSIS 安装包
```

推送 `main` 会自动构建并发布预发布版；在 GitHub Actions 手动运行「发布桌面安装包」会按 `package.json` 的 `version` 发布正式版。macOS 用 `macos-26`（Apple Silicon）runner 构建 `dmg` 和 `zip`，Windows 用 `windows-latest` 构建 NSIS `.exe`。

技术栈：Next.js 16、React 19、TypeScript、Tailwind CSS 4、shadcn/ui、Electron、OpenAI SDK。
