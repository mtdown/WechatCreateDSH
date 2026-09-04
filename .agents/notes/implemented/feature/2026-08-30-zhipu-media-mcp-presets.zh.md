# Agent Note: preset 中的智谱媒体 MCP

Status: implemented

[English](2026-08-30-zhipu-media-mcp-presets.md) | 中文

## 问题

标准 preset 与营销 preset 需要通过智谱 AI 直接获得模型可见的媒体生成能力，同时不能改动核心 loop。GLM-Image 图像接口是同步接口，而 CogVideoX-3 视频生成是异步接口，必须通过 async-result 端点查询结果。两个 preset 还会在对比调教效果时并排运行，因此 MCP namespace 不能冲突，用户的 API key 也不能写入随附配置。

## 决策

**一个随 CLI 配置分发的本地 MCP server 只封装智谱媒体操作。** `apps/cli/config/mcp/zhipu-media.mjs` 跟随 CLI 配置文件一起交付，只使用 Node 内建能力和 `fetch`，因此这个小型 stdio 桥接不新增 package 依赖。它暴露 `generate_image` 调用 `glm-image`，暴露 `generate_video` 调用 `cogvideox-3`。视频工具可以发起新请求、轮询到成功，也可以用已有 `task_id` 查询。

**标准与营销分别挂载独立 MCP client。** `standard` 使用 `serverName: zhipu_media_standard`；`marketing` 使用 `serverName: zhipu_media_marketing`。公开工具名因此保持确定性且按 preset 区分，例如 `mcp__zhipu_media_standard__generate_image` 与 `mcp__zhipu_media_marketing__generate_video`。

**凭据只来自启动环境。** preset 行只在环境中已经存在 `ZHIPUAI_API_KEY`、`ZAI_API_KEY` 或 `ZHIPU_API_KEY` 时转发对应变量。MCP server 还接受 `ZHIPUAI_BASE_URL` 或 `ZAI_BASE_URL`，默认指向 `https://open.bigmodel.cn/api`。缺少凭据会在工具调用时作为 MCP tool error 返回，而不是让 preset 启动失败。

## 曾考虑的替代方案

**注册 DSH 原生工具而不是 MCP。** 不采用：本次要求的集成点是 MCP，而现有 MCP client 已经负责外部能力的 namespace、协议适配与工具注册。

**使用一条共享的宿主层智谱 MCP 行。** 不采用：这会让工具成为 Web 进程里的全局能力，而不是只归属于标准与营销 preset。

**把 API key 存入随附配置。** 不采用：提交或打包的配置不能包含密钥。环境变量转发让本地启动可以使用 key，同时不会让它进入源码树。

## 后果

两个可对比 preset 获得相同的智谱媒体能力，但位于不同 namespace；minimal 与其他 preset 不受影响。MCP 桥接保持小而可移植，但它现在拥有 API 字段映射与轮询行为，因此模型或端点变化时必须同时更新脚本和测试。真实生成仍依赖有效的本地环境变量和智谱账号权限；测试覆盖协议列出、缺少凭据时的行为和 preset 接线，不消耗 API 额度。
