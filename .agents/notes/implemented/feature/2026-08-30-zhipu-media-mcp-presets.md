# Agent Note: Zhipu media MCP in presets

Status: implemented

English | [中文](2026-08-30-zhipu-media-mcp-presets.zh.md)

## Problem

The standard and marketing presets need direct model-facing media generation through Zhipu AI without changing the core loop. The GLM-Image image API is synchronous, while CogVideoX-3 video generation is asynchronous and must be queried through the async-result endpoint. The presets also run side by side during comparison, so the MCP namespaces must not collide, and the user's API key must not be stored in shipped configuration.

## Decision

**A bundled local MCP server wraps only the Zhipu media operations.** `apps/cli/config/mcp/zhipu-media.mjs` is shipped with the CLI config files and uses only Node built-ins plus `fetch`, so it does not add a package dependency for a small stdio bridge. It exposes `generate_image` for `glm-image` and `generate_video` for `cogvideox-3`. The video tool can start a new request, poll until success, or check an existing `task_id`.

**Standard and marketing mount separate MCP clients.** `standard` uses `serverName: zhipu_media_standard`; `marketing` uses `serverName: zhipu_media_marketing`. The public tool names therefore stay deterministic and per-preset, such as `mcp__zhipu_media_standard__generate_image` and `mcp__zhipu_media_marketing__generate_video`.

**Credentials stay in the launch environment.** The preset rows forward `ZHIPUAI_API_KEY`, `ZAI_API_KEY`, or `ZHIPU_API_KEY` only when one is already present. The MCP server also accepts `ZHIPUAI_BASE_URL` or `ZAI_BASE_URL`, defaulting to `https://open.bigmodel.cn/api`. Missing credentials are reported as an MCP tool error at call time rather than causing preset boot to fail.

## Alternatives considered

**Register native DSH tools instead of MCP.** Rejected because the requested integration point is MCP, and the existing MCP client already owns namespacing, protocol adaptation, and tool registration for external capabilities.

**Use one shared host-plane Zhipu MCP row.** Rejected because the tools would become ambient for every preset in the Web process rather than belonging only to standard and marketing.

**Store the API key in shipped config.** Rejected because checked-in or packaged configuration must not contain secrets. Environment forwarding lets local launches use a key without making it part of the source tree.

## Consequences

The two comparable presets receive the same Zhipu media abilities under different namespaces, while minimal and other presets remain unchanged. The MCP bridge stays small and portable, but it now owns the API field mapping and polling behavior, so model changes or endpoint changes must update the script and its tests together. Real generation still depends on a valid local environment variable and Zhipu account access; tests cover protocol listing, missing-credential behavior, and preset wiring without spending API credits.
