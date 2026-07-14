<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# HandyNovel 开发规范

## 0. 协作与回复

- 始终使用中文回复，称呼用户为「彦祖」。
- 需求不明确时先澄清，并明确说明当前假设；发现 Bug 时先分析原因，再给出修复方案。
- 复杂任务开始前说明执行步骤、验证方式和成功标准，过程中保持计划状态与实际进度一致。
- 完成后必须说明潜在问题、风险点和性能影响；未执行的构建、测试或平台验证必须明确写出。
- 回复以可验证结果为准，不用“已经处理”代替构建输出、静态检查、运行状态或文件证据。

## 1. 项目定位与技术栈

- HandyNovel 是本地小说整理、分析与续写工作台，项目、章节、记忆、事实和日志均以工作区文件为事实来源。
- 前端使用 Next.js App Router、React、TypeScript、Tailwind CSS、shadcn/ui 与 Base UI。
- 桌面端使用 Electron，生产环境由 Electron 启动 `.next/standalone/server.js`，再加载本机 Next 服务。
- 服务端能力通过 `app/api` 暴露，文件系统、AI、WebDAV 和持久化逻辑放在 `lib`。
- 包管理器优先使用 pnpm。

## 2. 编码前必须确认

1. 重新阅读需求涉及的入口、调用方、类型和持久化代码，不根据文件名猜测行为。
2. 涉及 Next.js API、构建、路由或运行时能力时，先阅读 `node_modules/next/dist/docs/` 中对应版本文档。
3. 需求不明确时先澄清；存在多种实现时说明复杂度、兼容性和维护成本。
4. 优先选择项目已有框架、组件和辅助函数；标准能力足够时不自行实现替代品。
5. 只修改需求直接相关内容，不顺手重构无关模块，不恢复或覆盖工作区中的既有改动。

## 3. 当前目录职责

### 3.1 页面与 API

- `app/page.tsx`：只挂载 `NovelWorkbench`，不放业务逻辑。
- `app/layout.tsx`：全局主题、元数据和 Toaster。
- `app/api/ai`：统一 AI 请求入口与模型测试。
- `app/api/projects`：项目列表、读取和保存。
- `app/api/workspace`、`workspace-settings`：工作区选择及工作区级设置。
- `app/api/facts`、`logs`：事实和日志读取。
- `app/api/model-stats`、`settings`：全局设置及模型统计。
- `app/api/upload-chapter`、`webdav-sync`：章节上传和 WebDAV 同步。

Route Handler 负责请求校验、状态码和响应组装；可复用的文件、领域或 AI 逻辑应下沉到 `lib`，不要复制到多个路由。

### 3.2 工作台入口与视图

- `components/novel-workbench.tsx`：工作台组合根，只编排状态 Hook、控制器、派生状态和动作，不重新堆积 UI 或长业务流程。
- `novel-workbench/novel-workbench-view.tsx`：页面布局、导航和面板切换。
- `novel-workbench/build-workbench-view-props.ts`：把运行时状态映射成视图 Props，避免组合根出现大段转发代码。
- `project-panel.tsx`、`editor-panel.tsx`、`memory-panels.tsx`：章节、正文、角色和长期记忆视图。
- `ai-panel.tsx`、`ai-run-panel.tsx`、`ai-quick-settings.tsx`：AI 操作、运行状态和快捷配置。
- `settings-panel.tsx`、`analysis-overview-panel.tsx`：设置与分析总览。
- `file-explorer-panel.tsx`、`diff-view-dialog.tsx`、`json-data-view.tsx`：按需加载的辅助视图。

视图组件优先通过 Props 接收数据和命令。不要为了减少 Props 行数引入覆盖整个工作台的全局 Context；只有多个远距离组件确实共享同一稳定状态时才考虑 Context。

### 3.3 客户端状态与控制器

- `use-workspace-session.ts`：工作区进入、切换、离开和 TXT 导入。
- `use-project-storage.ts`：项目列表、读取与保存。
- `use-project-editor.ts`、`use-chapter-mutations.ts`：编辑、章节上传和删除。
- `use-workbench-settings.ts`、`use-workbench-ui-state.ts`：设置加载与纯 UI 状态。
- `use-analysis-state.ts`：AI 任务通用进度、Agent 状态和重试信号。
- `use-workbench-ai-runtime.ts`：组合章节分析、续写、记忆梳理、格式整理和事实分析控制器。
- `use-chapter-analysis-controller.ts`：章节分析主流程。
- `use-continuation-controller.ts`：续写阶段、流式预览和模型重试。
- `use-memory-compaction-controller.ts`：记忆梳理。
- `use-formatting-controller.ts`：章节格式整理及原文恢复。
- `use-chapter-agent-retry.ts`、`chapter-analysis-batch-retry.ts`：Agent 与批次重试。
- `chapter-analysis-stream.ts`：章节分析 NDJSON 事件消费和并行重试收拢。

控制器管理副作用和流程状态；纯转换、格式化、类型判断应放到同目录的 `*-utils.ts`、`analysis-format.ts` 或 `analysis-agent-utils.ts`，避免 Hook 同时承担 UI、网络和数据转换。

### 3.4 领域、存储与 AI

- `lib/novel.ts`：小说、章节、记忆领域类型及纯合并/转换逻辑。
- `lib/novel-store.ts`：跨组件的项目和续写预览状态。
- `lib/workspace.ts`：工作区项目、事实和日志文件读写。
- `lib/desktop-settings.ts`、`app-settings.ts`、`workspace-settings.ts`：桌面、全局和工作区设置，三者职责不可混用。
- `lib/model-stats.ts`：模型调用统计。
- `lib/webdav.ts`：WebDAV 客户端和同步实现。
- `lib/response-lines.ts`：统一读取流式响应和 NDJSON 半行缓存；不得在控制器中重复实现 `TextDecoder` 读取循环。
- `lib/ai/shared.ts`：Provider、Schema、AI JSON 解析、日志和共享归一化能力。
- `lib/ai/agents/*/index.ts`：各 Agent 的执行与流式协议。
- `lib/ai/agents/*/prompts.ts`：较长提示词与提示词上下文构造，避免 Agent 执行文件再次膨胀。

客户端代码不得直接导入 `node:fs`、`fs-extra` 或其他仅服务端可用模块；必须通过 Route Handler 调用服务端能力。

### 3.5 Electron 与打包脚本

- `electron/main.cjs`：窗口生命周期、内置 Next 服务、系统对话框和路径打开。
- `electron/preload.cjs`：仅暴露经过约束的桌面 IPC API，不开启页面 Node 集成。
- `scripts/prepare-standalone.cjs`：复制静态资源、Route runtime 和 Next 运行依赖。
- `scripts/copy-standalone-node-modules.cjs`：打包后解引用顶层 pnpm 包链接，同时排除 `.pnpm` backing store，防止依赖重复进入安装包。
- `scripts/skip-node-modules.cjs`：跳过 electron-builder 依赖重建。
- `scripts/clean-mac-output.cjs`：清理 macOS 历史产物。

根 `node_modules` 已在 electron-builder 的 `files` 中排除，Next 运行依赖只应来自 `.next/standalone/node_modules`。不要取消该排除，也不要重新复制整个项目依赖。不要仅凭体积直接删除 `@next/swc-*`、Sharp 或 Next traced dependency；裁剪运行依赖前必须生成候选目录并实际启动首页和核心 API。

## 4. 关键行为不变量

1. `project` 在 SSR、首次 hydration 和未选择工作区时允许为 `null`。禁止用 `project!` 掩盖空状态；项目面板 Props 只在项目存在时构造。
2. NDJSON 可能按任意字节边界分块，必须使用 `readResponseLines` 保留未完成半行。
3. 章节分析中 Agent 重试可与主响应流并行。主流报错时先等待并合并已启动的重试，不能直接丢弃已恢复结果。
4. 续写切换 Provider 时复用已完成的 plan、draft 和 review，只从失败阶段继续；不得无条件重跑所有阶段。
5. 记忆梳理只校准已有记忆条目，不新增、删除、合并或改写条目集合；摘要和已分析章节 ID 必须保留。
6. 格式整理只有成功完成后才保存原文快照，失败结果不能覆盖可恢复版本。
7. 工作区文件是业务数据，Electron/Chromium 运行缓存是临时数据，两者不得写入同一目录。
8. Provider、重试、统计和 Agent 状态更新应使用已有共享工具，避免不同控制器出现不一致规则。

## 5. 代码规模与拆分规则

- 单个 TypeScript/TSX/CJS 文件不得超过 1000 行。
- 单个函数、组件或 Hook 不得超过 200 行；接近上限时优先按业务阶段或职责拆分。
- 不为拆分而拆分。只有几行且只被一个调用点使用的逻辑优先内联，避免无意义跳转。
- 一个模块只承担一个主要职责，但同一流程的紧密步骤可以保留在同一模块。
- 方法和变量使用能表达业务含义的短名称，方法名尽量不超过 10 个单词，避免重复上下文和超长命名。
- 注释只解释并发、重试、数据不变量、框架限制和不直观取舍，不复述代码表面行为。
- 新增模块后检查入向引用；没有框架入口、动态导入或实际调用的文件应删除。
- 内部类型和辅助函数默认不导出，只有跨模块使用时才扩大导出面。

## 6. 依赖与代码量原则

优先级如下：

1. 保持功能和数据兼容。
2. 使用框架、标准库和项目已有组件。
3. 保持低耦合与单一职责。
4. 减少重复代码、无用导出和无入口文件。
5. 在以上条件满足后再优化安装包体积。

- 添加依赖前先确认现有依赖或平台 API 无法完成需求，并说明新增体积和维护成本。
- 删除依赖前搜索 TS、TSX、CJS、CSS、构建脚本及动态导入；CSS 构建依赖不能只按 TypeScript import 判断。
- 类型声明包放在 `devDependencies`；运行时实际使用的包放在 `dependencies`。
- 不以手写复杂实现替换成熟框架能力来换取少量体积。
- 不通过大范围 Context、重复 DTO 或转发包装来机械减少表面代码行数。

## 7. 修改与验证

常规修改按需执行：

```bash
pnpm exec prettier --write <本次修改文件>
pnpm typecheck
pnpm lint
git diff --check
```

- 未明确要求时，不主动执行完整构建或测试；但修复构建错误、修改 SSR/路由、Next 配置、Electron 或打包脚本时，必须执行对应构建验证。
- Next 生产构建使用项目脚本 `pnpm build`，当前固定为 webpack 构建。
- 桌面产物验证至少包括：`pnpm desktop:prepare`、对应平台目录包、启动内置服务、首页与核心只读 API 返回成功。
- 前端结构性修改需要检查 hydration 控制台、图片加载和目标桌面视口溢出。
- 修改规模约束相关代码后，审计全部源码文件行数和函数长度，不能只检查改动文件。
- 项目没有要求时不提交、不暂存；不得回滚与当前任务无关的用户改动。

如果 pnpm 因本地 `node_modules` 安装状态不一致而在验证前要求重建，先说明影响并处理依赖状态，不要把包管理器错误误判为源码错误。

## 8. 完成标准

完成前逐项确认：

- 需求功能和原有数据格式保持不变。
- SSR 空状态、客户端 hydration 和核心交互无运行时错误。
- TypeScript、ESLint、格式与 diff 检查通过。
- 没有超过规模上限的文件或函数。
- 没有无入口模块、废弃依赖、重复流读取器或无意义导出。
- Electron 能启动最新 standalone，核心 API 可访问。
- 说明潜在问题、平台风险和性能影响。
