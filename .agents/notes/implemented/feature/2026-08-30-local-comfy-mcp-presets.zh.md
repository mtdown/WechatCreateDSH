# Agent Note: preset 中的本地 Comfy MCP

Status: implemented

[English](2026-08-30-local-comfy-mcp-presets.md) | 中文

## 问题

标准 preset 与营销 preset 都需要本地 ComfyUI 生成工具，同时不能迫使用户在两种 DSH 模式之间二选一。一个共享 MCP namespace 不能在两个活跃 preset 挂载中重复使用：`dsh-mcp-client` 会按进程保留 `serverName`，避免两个同时打开的会话发布相互冲突的 `mcp__<serverName>__...` 工具名。把一个全局 MCP 行放到宿主上可以避开冲突，但会把 Comfy 工具泄漏给没有请求它们的 preset。

## 决策

**标准与营销分别挂载一个本地 Comfy MCP client。** 两个 preset 都启动第一方 `comfy-mcp` stdio server，与 Comfy 的本地 MCP 指南一致。`standard` 使用 `serverName: comfy_standard`；`marketing` 使用 `serverName: comfy_marketing`。不同 namespace 让两个 preset 能在同一个 Web 进程里并排对比运行。

**可选 Comfy CLI 路径通过环境变量传递。** 每一行只在 DSH 启动环境已经定义非空 `COMFY_BIN` 时转发该变量。没有该变量时，server 依靠常规 `comfy` 查找，这与上游示例中 `comfy` 已可见时省略该变量的做法一致。

**测试不会启动本地 server。** 这些行在 `NODE_ENV === 'test'` 下禁用，e2e 覆盖只断言随附 YAML 包含预期插件、命令和不同 namespace。运行时的 ComfyUI 安装与 workflow 执行仍然是用户机器上的事实，而不是 CI fixture。

## 曾考虑的替代方案

**在两个 preset 中使用同一个 `serverName`。** 不采用：同时打开标准与营销会话时，第二个 MCP client 会因 namespace 重复而加载失败。

**注册一个宿主层面的 Comfy MCP client。** 不采用：这会让 Comfy 工具成为全局工具，包括出现在本应保持极简或与图像生成无关的 preset 中。

**硬编码绝对 `COMFY_BIN`。** 不采用：本地 Comfy 安装路径因机器而异。环境变量覆盖能保持 preset 可移植，同时支持 virtualenv 或非标准 CLI 位置。

## 后果

两个可对比 preset 都能使用本地 ComfyUI 工具，同时保持工具归属仍按 preset 隔离。工具名会因 namespace 不同而不同，因此按精确工具名调用的提示词或测试必须选择当前 preset 的 namespace。用户仍需要 Python、`comfy-cli`、`comfy-mcp`、已配置的 ComfyUI workspace，以及正在运行的 ComfyUI，才能使用执行类工具。
