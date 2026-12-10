# Agy Kit

简体中文 | [English](./README.md)

**Agy Kit** 是一个零外部依赖（`Node.js >= 22.0.0`，仅使用 `node:*` 内置模块）的 Antigravity Desktop 插件套件，将 **原生界面增强（Agy Shell）**、**输入框 Skill 副驾驶 & 上下文健康度顾问（Skill Copilot）** 与 **本地运行速度观测（Runtime Speed Stats）** 统一在同一个 Sidecar 进程、同一条 CDP 连接与同一个原生控制面板中。

---

## 为什么做 Agy Kit

- **零依赖、轻驻留**：不引入任何第三方 npm 包，单 Sidecar + 单条 CDP 连接完成全部注入与后端分析，随 Antigravity 自动适配浅色 / 深色主题变量。
- **聚焦日常高频痛点**：补齐折叠侧边栏、空工作区保留、全屏顶栏多标签、浏览器移动端预览等原生体验细节，并解决「装了一堆 Skill 记不住 / 不知道何时用」「对话太长变慢却不知何时 `/compact` 或新开窗口交接」的问题。
- **克制、高速且可控**：本地数据只读分析，评估明显健康或超限的状态直接走本地规则快路径毫秒级给出结论；预测严格匹配当前对话与改动体量，不搞模板化大 Skill 轰炸。
- **热更新开发体验**：修改前端原生注入模块自动无感热重载，修改后端模块自动语法校验并重启 Sidecar。

---

## 核心功能

### 1. 原生界面增强（Agy Shell）

| 功能 | 开关 Key | 说明 |
| :--- | :--- | :--- |
| **侧边栏折叠图标轨** | `sidebarHoverRail` | 折叠侧边栏后保留 48px 图标轨，鼠标悬停平滑展开完整侧栏，移开自动收起。 |
| **保留空工作区** | `keepEmptyWorkspaces` | 工作区下所有对话都归档后仍在侧边栏保留工作区入口，支持一键新建对话、置顶与移除。 |
| **全屏顶栏统一标签** | `topBarUnifiedTabs` | 右侧辅助面板全屏最大化时，在顶栏统一呈现主对话、文件、审查与终端切换标签。 |
| **浏览器设备分辨率栏** | `browserToolbar` | 在内置浏览器地址栏右侧快速切换手机 / 平板 / 桌面预设尺寸并支持横竖屏旋转。 |
| **Pi 终端对话页** | `terminalConversations` | 在新建对话与工作区旁直接打开 Pi / 终端页面，切走后后台保活并自动同步会话标题与 OSC 状态。 |

### 2. 输入框副驾驶与上下文顾问（Skill Copilot，`skillCopilot`）

在对话框模型选择器旁挂载轻量图标入口，随当前会话状态自动或手动提供协助：

- **上下文健康度评估与一键交接**
  - **按模型档位自适应阈值**：自动识别当前对话模型档位（Pro 档 / Flash 档），综合上下文 Token、未压缩轮数、首字延迟（TTFT）、缓存命中率、工具噪声占比、大输出次数、图片上下文与重复压缩次数触发评估。
  - **本地快路径 + 轻量模型语义判断**：明显健康（直接建议 `keep`）或已超临界线 / 多次压缩失真（直接建议 `handoff`）时由本地确定性规则秒出结论；处于预警区间的对话才调用轻量模型判断是否落在自然断点。
  - **一键落地动作**：支持一键向输入框填入原生 `/compact <保留焦点>` 斜杠命令，或一键提炼当前目标、已确认事实、关键文件与待办生成交接草稿，直接创建新窗口并继承原工作区、运行环境与模型档位。
- **克制且体量匹配的下一步 Skill 预测**
  - **生效范围精准过滤**：按 `工作区 > 全局 > 插件 > 内置` 优先级读取当前会话实际生效的 Skill，自动剔除被动 / 背景规则与内部 Worker 专用 Skill。
  - **改动体量感知与轻重分级**：识别本轮与整段会话的改动规模（`none` / `tiny` / `small` / `medium` / `large`，兼容标准编辑与 `agy-fast` 批量编辑），结合每个 Skill 的重量等级（`light` / `standard` / `heavy`）与 `whenNotToUse` 边界，单次最多推荐 1 个审查类 Skill，微调或讨论阶段不乱推重型流程，输入框提示点仅在出现「强推」或紧急上下文建议时点亮。
  - **原生斜杠联想填入**：点击推荐卡片直接将话术与 `/command` 以原生 mention 节点填入输入框。
- **Skill 中文说明书卡片**
  - 配合内置 [skill-guide/SKILL.md](file:///Users/dongyu/Documents/agy/agy-kit/skills/skill-guide/SKILL.md)，支持批量为英文或未翻译的 Skill 生成大白话中文标题、简介、适用场景、不适用边界、轻重等级与示例话术。

### 3. 统一原生控制面板与本地观测

在 Antigravity 左侧边栏挂载 **Agy Kit** 原生控制页面（以及 Sidecar 辅助 Web 面板），包含 6 个视图：

1. **功能与维护**：控制总开关（`enabled`）与 6 个功能模块（含 `terminalConversations`）独立开关、查看实时挂载状态、一键以调试模式重启 Antigravity、检查 GitHub 新版本并一键拉取更新。
2. **运行速度**：零依赖本地只读解析 Antigravity 会话 SQLite 与日志，统计有效输出吞吐（`tok/s`）、TTFT（中位 / P90）、单步响应耗时、本地工具执行耗时、分时段趋势、各模型速度对比以及 API 错误与重试明细。
3. **Skill 指南**：按分类浏览、搜索当前工作区生效的 Skill 中文卡片，一键补齐待生成说明书或复制话术。
4. **使用统计**：追踪各 Skill 在全局与当前会话的调用频次与最近使用记录。
5. **运行记录**：审计每次预测、上下文评估、任务交接与卡片生成的触发方式、模型通道、耗时、Token 拆分与结果摘要。
6. **模型设置**：
   - **Antigravity 内置模型**：支持 `flash_lite` / `flash` / `pro`（上下文评估自动路由至 `flash_lite` 以保证响应速度，交接摘要可单独指定模型）。
   - **直连 API**：支持配置 **Gemini API**（Gemini 2.5 Flash 系列在非交接任务默认关闭 `thinkingBudget` 以降低延迟）或 **OpenAI 兼容接口**，彻底免去临时会话的系统上下文冷启动耗时。
   - **自动化开关**：独立控制「自动预测下一步」与「自动评估上下文」。

---

## 快速开始

### 环境要求

- **Node.js** `>= 22.0.0`（使用了内置 `node:sqlite` 等标准库）
- **Antigravity Desktop**（支持 macOS 与 Linux）

### 安装与启动

```bash
git clone git@github.com:dongyu-will/agy-kit.git
cd agy-kit

# 1. 安装插件（软链接到 ~/.gemini/config/plugins/agy-kit；若已有目录可加 --force 备份替换）
npm run install-plugin

# 2. 以调试端口模式启动或重启 Antigravity Desktop
npm run launch
```

> **提示**：插件通过 CDP 注入前端组件，因此需要 Antigravity 带有 `--remote-debugging-port` 启动；除 `npm run launch` 外，在插件已开启但处于非调试模式时，也可以在控制面板中一键重启进入调试模式。

### 卸载

```bash
npm run uninstall-plugin
```

---

## 架构概览

项目采用清晰的三层分离设计：

1. **Sidecar 与后端分析层**（`sidecars/kit/main.mjs`、`lib/*.mjs` 中非 `native-*` / `ui-tokens` 模块）
   - 基于 `node:http`、`node:sqlite`、`node:fs`、`node:child_process` 实现设置持久化、本地 SQLite/JSONL 统计分析、Skill 扫描、预测与上下文顾问、运行记录、自动更新与文件热更新监控。
2. **CDP 宿主与运行时桥接**（`lib/cdp-host.mjs`、`lib/client-runtime.js`）
   - 通过 `buildInjectedSource()` 剥离浏览器侧模块的 ESM 语法并打包为自包含脚本注入 Antigravity 本地 `https:` loopback 页面，通过 `Runtime.addBinding`（`__agyKitBridge`）与 Sidecar 双向通信。
3. **原生 UI 组件层**（`lib/ui-tokens.mjs`、`lib/native-*.mjs`）
   - 遵循宿主 Design Tokens 的纯 DOM 组件，每个组件均实现 `dispose({ preserveHotState })` 以支持热更新无缝替换，不残留节点与监听器。

---

## 本地数据与隐私

所有数据仅保存在本机，不会上传到第三方服务（配置了直连 API Key 时仅向你指定的 API Endpoint 发起请求）：

- 插件总开关与模块开关：`~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot 与上下文顾问数据：`~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
  - `guides.json`：Skill 中文说明书卡片
  - `predictions.json`：按会话缓存的下一步预测结果
  - `context-advice.json`：按会话缓存的上下文健康度评估结果
  - `run-history.json`：预测 / 评估 / 交接 / 卡片生成的运行与消耗记录
  - `settings.json`：模型通道与自动化偏好配置
  - `usage-stats.json`：Skill 使用频次统计
- **旧版数据平滑迁移**：首次运行会自动从 `~/.gemini/antigravity/plugin_data/agy-skill-guide/` 无损复制历史文件（不删除原文件）。

---

## 开发与校验

```bash
# 全量语法检查、注入脚本编译检查与测试套件（node:test）
npm run check && npm test

# 查看或批量同步 Skill 中文说明书状态
npm run sync-guides -- status
```

- 默认开启前后端两级热更新；如需关闭，在启动环境设置 `AGY_KIT_HOT_RELOAD=0`。

---

## License

[MIT](./LICENSE)
