# Agent Note: 营销 Agent preset

Status: implemented

[English](2026-08-30-marketing-agent-preset.md) | 中文

## 问题

用户需要在标准 DSH Agent 旁边评估一个昭信教育微信公众号 Agent。只把写作 skill 放在某个开发者的 Codex home 下，会让该行为对 DSH preset discovery 不可见，也无法作为一个具名应用模式进行对比。把该行为并入 `standard` 又会让每个新会话都继承营销专用 persona 与参考材料。

## 决策

**由随附的 `marketing` agent preset 持有营销组装。** 该 preset 位于 `apps/cli/config/agent-presets/marketing/`，带有展示元数据，并复用标准 Agent 的工具表层。它的 persona 指明微信公众号起草职责，默认用中文处理公众号稿件，要求模型在昭信文章任务中加载 `zhaoxin-wechat-writer`，并禁止编造发布敏感事实。

**写作 skill 随 preset 一起分发。** 该 preset 包含 `skills/zhaoxin-wechat-writer/`，并从 preset 的 `baseUrl` 配置 `dsh-skill-filesystem.customSkillDirs`，因此挂载 `marketing` 时会把该 skill 注册到该 preset 自己的 skill layer。全局 skill catalog 与标准 preset 不会因为这行配置获得该 skill。

**Web 将 `marketing` 视为已知的随附 preset。** preset 名单测试包含 `marketing`，Web 展示文案映射为它提供中英文名称与说明，preset 设置快照也包含新增的内置行。

## 曾考虑的替代方案

**把用户的 Codex skill 目录作为 DSH 来源。** 不采用：`C:\Users\origin\.codex\skills` 不在 DSH 默认 skill roots 中，也不会随 preset 或后续打包部署一起迁移。

**直接修改标准 preset。** 不采用：标准 Agent 是调教前后对比的基线。营销专用 persona 与参考材料必须保持可选。

**在同一变更中加入微信公众号发布 API。** 不采用：当前功能只注册写作能力。正式发布还需要凭据、草稿/上传/发布工具、AI 自审与人工审批，应该作为单独能力实现。

## 后果

新会话可以把 `marketing` 作为一等 preset 选择，既有会话和标准模式会话保持原来的组装。内置 skill 让风格参考能随已发布 preset 到达各个安装位置；这也意味着被复制的参考示例现在成为仓库内容，在发布或分发前应当接受内容审查。当前 preset 能准备发稿包与发布前审核建议，但它本身不会向微信公众号发布。
