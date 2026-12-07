# Agy Kit

将 **Agy Shell** 原生界面增强与 **Skill Copilot** 输入框 Skill 副驾驶合二为一的零依赖 Antigravity 插件：共用一个 Sidecar 进程、一条 CDP 连接、一份注入脚本与统一控制面板。

## 核心功能

1. **侧边栏折叠 48px 图标轨与悬浮展开**（`sidebarHoverRail`）
2. **全屏侧边栏顶栏统一标签页**（`topBarUnifiedTabs`）
3. **内置浏览器顶栏设备分辨率切换与横竖屏旋转**（`browserToolbar`）
4. **输入框 Skill Copilot 浮层**（`skillCopilot`）—— 仅显示当前对话生效的 Skill，支持 AI 预测下一步、中文卡片翻译（`skills/skill-guide/SKILL.md`）与使用统计。
5. **输入框对话上下文余量**（`contextMeter`）—— 在输入框旁实时显示当前会话上下文剩余容量，点击可查看条形/10×10 网格 Token 分布、缓存命中率、压缩节省与一键插入 `/compact`。

## 安装与启动

```bash
npm run install-plugin
npm run launch
```

## 开发与校验

- `npm test`：运行全部单元测试与集成测试
- `npm run check`：语法检查主入口与 CLI 脚本
- `npm run sync-guides -- status`：查看或批量生成 Skill 中文卡片
- 设置环境变量 `AGY_KIT_HOT_RELOAD=1` 可开启前后端两级热更新。

## 数据目录与平滑迁移

- 面板总开关与模块开关：`~/.gemini/antigravity/plugin_data/agy-kit/settings.json`
- Skill Copilot 数据（`guides.json`、`predictions.json`、`settings.json`、`usage-stats.json`）：`~/.gemini/antigravity/plugin_data/agy-kit/skill-copilot/`
- 首次运行会自动从旧路径 `~/.gemini/antigravity/plugin_data/agy-skill-guide/` 无损复制已有数据（不删除原文件）。
