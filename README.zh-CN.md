# Agy Kit

将 **Agy Shell** 原生界面增强与 **Skill Copilot** 输入框 Skill 副驾驶合二为一的零依赖 Antigravity 插件：共用一个 Sidecar 进程、一条 CDP 连接、一份注入脚本与统一控制面板。

## 核心功能

1. **侧边栏折叠 48px 图标轨与悬浮展开**（`sidebarHoverRail`）
2. **保留无活跃对话工作区**（`keepEmptyWorkspaces`）—— 工作区下所有对话归档后仍在侧边栏保持可见，支持新建对话、置顶与删除。
3. **全屏侧边栏顶栏统一标签页**（`topBarUnifiedTabs`）
4. **内置浏览器顶栏设备分辨率切换与横竖屏旋转**（`browserToolbar`）
5. **输入框 Skill Copilot 浮层**（`skillCopilot`）—— 仅显示当前对话生效的 Skill，支持 AI 预测下一步、中文卡片翻译（`skills/skill-guide/SKILL.md`）与使用统计。
6. **运行速度统计**（`speedStats`）—— 零依赖本地只读分析 Antigravity 会话数据库与日志，实时展示模型有效输出速度（tok/s）、首字延迟（TTFT）、单步响应耗时（中位/P90）、本地工具耗时、分时段趋势、模型速度对比与 API 断连重试明细（支持输入框快捷浮层、原生控制面板与 Sidecar 辅助面板）。

## 安装与启动

```bash
npm run install-plugin
npm run launch
```

## 开发与校验

- `npm test`：运行全部单元测试与集成测试
- `npm run check`：语法检查主入口与 CLI 脚本
- `npm run sync-guides -- status`：查看或批量生成 Skill 中文卡片
- 默认开启前后端两级热更新（修改前端注入模块自动重新注入，修改后端模块自动校验并重启 Sidecar）；如需关闭可设置环境变量 `AGY_KIT_HOT_RELOAD=0`。

## 数据目录与平滑迁移

- 面板总开关与模块开关：`~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot 数据（`guides.json`、`predictions.json`、`settings.json`、`usage-stats.json`）：`~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
- 首次运行会自动从旧路径 `~/.gemini/antigravity/plugin_data/agy-skill-guide/` 无损复制已有数据（不删除原文件）。
