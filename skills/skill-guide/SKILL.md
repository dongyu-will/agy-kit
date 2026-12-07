---
name: skill-guide
copilot-role: background
description: >-
  Explain installed Antigravity skills in plain Chinese: answer "what skills do I have",
  "which skill should I use for X", "when to use which skill", and incrementally generate or
  update the Chinese guide cards shown in the Skill Copilot composer popover ("更新 skill 说明书").
---

# Skill Copilot

这个 Skill 配合 **Skill Copilot** 输入框「Skill」浮层面板使用，**只看当前对话实际生效/可用的 Skill**（自动结合当前对话的工作区 `.agents/skills` / `skills.json` 与已启用的全局/插件/内置 Skill，排除已停用插件并按 Antigravity 加载优先级去重），提供两个核心工作流：

- **工作流 A：场景问答与推荐** — 当用户问“我装了哪些 skill？”、“我想做 X 该用哪个 skill？”、“A 和 B 两个 skill 有什么区别？”时使用。
- **工作流 B：增量生成/更新中文说明书** — 当用户说“更新 skill 说明书”、“生成 skill 中文卡片”或新装/更新了 skill 时使用。

所有数据都在本地，无需任何外部 API Key。同步脚本路径：
`~/.gemini/config/plugins/agy-kit/scripts/sync-guides.mjs`

---

## 工作流 A：场景问答与推荐

1. **查看当前对话生效的 Skill 与现有说明书**：
   为当前对话 `Active Workspaces` 中的每个工作区传一次 `--workspace "<workspace-path>"`（多工作区可重复传参；若当前对话未打开工作区则省略）：
   ```bash
   node ~/.gemini/config/plugins/agy-kit/scripts/sync-guides.mjs status --workspace "<cwd>"
   ```
   （脚本默认只返回当前对话已启用且优先级去重后的可用 Skill。）
2. **精准匹配并回答**：
   - 从 `items` 中筛选最贴合当前对话场景的 1～3 个 Skill。
   - 若某候选 Skill 的中文卡片还未生成（`guideStatus !== "fresh"`），用 `read_file` 快速查看其 `filePath` 确认细节后再回答，不要靠名字猜。
   - 用大白话向用户说明：
     1. **推荐哪个 Skill**（带名称与是否支持 `/命令`）。
     2. **什么时候用 / 为什么选它**（如果有容易混淆的同类 Skill，一并说清区别）。
     3. **直接怎么开口**（给出 1～2 句可以直接复制发送的话术）。
   - 引导用户在聊天输入框旁点击 **「Skill」** 按钮即可打开「Skill Copilot」浮层查看中文说明与下一步预测。

---

## 工作流 B：增量生成/更新中文说明书

1. **查询当前对话待生成或原文已变更的 Skill**：
   同样为当前对话 `Active Workspaces` 中的每个工作区传 `--workspace "<workspace-path>"`（无工作区时省略）：
   ```bash
   node ~/.gemini/config/plugins/agy-kit/scripts/sync-guides.mjs list-pending --limit 15 --workspace "<cwd>"
   ```
2. **分批阅读并提炼“人话中文卡片”**：
   - 若 `totalPending === 0`，直接告诉用户所有已启用 Skill 的中文说明书已是最新。
   - 否则，用 `read_file` 读取返回列表中每个 `filePath`（通常读前 120 行即可掌握核心用途与触发边界）。
   - 为每个 Skill 提炼以下 JSON 字段（注意：**写给人类看的大白话**，不要机械直译英文，也不要堆内部术语）：
     - `hash`: 必须原样保留 `list-pending` 返回的 `hash`，用于增量去重校验。
     - `title`: 简短中文标题（如 `浏览器自动化`、`UI 排版规范`、`工作流编排`）。
     - `category`: 从以下 7 个场景分类中选最贴切的一个：
       `界面与设计` | `前端与浏览器` | `开发与代码` | `AI 与媒体` | `自动化与工作流` | `Antigravity 管理` | `其他`
     - `summary`: 一句话说清楚它是干嘛的（20～45 字）。
     - `whenToUse`: 2～3 条“什么时候该用它”的具体场景。
     - `prompts`: 2～3 句可以直接复制发给 Agent 的中文/命令话术（若 `slashCommand` 非空，至少保留一条带 `slashCommand` 或自然口语触发示例）。
     - `distinction`: （可选）如果容易和另一个 Skill 混淆，用一句话点破区别（例如“改单个页面交互看 `better-ui`，全面体检整套界面再换 `better-interface`”）。
     - `copilotRole`: （可选）填 `"action"`（主动招式：需要用户触发的任务/评审/工作流）或 `"background"`（后台规范：仅作背景约束、文档参考或底层机制，不在主面板重点推荐）。
3. **写回缓存**：
   通过标准输入将 JSON 传给 `sync-guides.mjs apply`（原子写入 `guides.json`，面板会自动刷新）：
   ```bash
   node ~/.gemini/config/plugins/agy-kit/scripts/sync-guides.mjs apply <<'EOF'
   {
     "guides": {
       "global:better-layout": {
         "hash": "此处填 list-pending 的 hash",
         "title": "页面布局与响应式设计",
         "category": "界面与设计",
         "summary": "调整页面结构、对齐、响应式断点与多语言排版空间，避免改窗口尺寸时错位。",
         "whenToUse": [
           "新页面需要规划信息层级和栅格对齐时",
           "页面在窄屏/侧栏或翻译成英文/中文后出现挤压换行时"
         ],
         "prompts": [
           "帮我按 better-layout 检查这个页面在窄屏下的布局和对齐",
           "/better-layout 优化当前页面的响应式结构"
         ],
         "distinction": "管结构与响应式用 better-layout；管字体大小与行高用 better-typography。",
         "copilotRole": "action"
       }
     }
   }
   EOF
   ```
4. **循环直到全部完成**：
   如果 `totalPending > 15`，继续调用 `list-pending --limit 15` 处理下一批，直到 `totalPending === 0`。完成后汇总告诉用户本次更新了多少个 Skill 的中文说明书，并提示用户可点击输入框旁的「Skill」按钮在「Skill Copilot」浮层中查看最新中文卡片。
