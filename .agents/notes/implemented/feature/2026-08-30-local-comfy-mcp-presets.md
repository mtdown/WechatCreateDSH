# Agent Note: Local Comfy MCP in presets

Status: implemented

English | [中文](2026-08-30-local-comfy-mcp-presets.zh.md)

## Problem

The standard and marketing presets need local ComfyUI generation tools without forcing users to choose between DSH modes. A single shared MCP namespace cannot be duplicated inside two live preset mounts: `dsh-mcp-client` reserves `serverName` per process so two simultaneously open sessions do not publish colliding `mcp__<serverName>__...` tool names. Putting one global MCP row on the host would avoid the collision but would leak Comfy tools into presets that did not request them.

## Decision

**Standard and marketing each mount a local Comfy MCP client.** Both presets start the first-party `comfy-mcp` stdio server, matching Comfy's local MCP guidance. `standard` uses `serverName: comfy_standard`; `marketing` uses `serverName: comfy_marketing`. The different namespaces let both presets run in the same Web process for side-by-side comparison.

**The optional Comfy CLI path is passed through the environment.** Each row forwards `COMFY_BIN` only when the DSH launch environment already defines a non-empty value. When it is absent, the server relies on its normal `comfy` lookup, which matches upstream examples that omit the variable when `comfy` is already visible.

**Tests do not launch the local server.** The rows are disabled under `NODE_ENV === 'test'`, and the e2e coverage asserts the shipped YAML contains the intended plugin, command, and distinct namespaces. Runtime ComfyUI installation and workflow execution remain user-machine facts, not CI fixtures.

## Alternatives considered

**Use the same `serverName` in both presets.** Rejected because opening standard and marketing sessions together would make the second MCP client fail at load with a duplicate namespace.

**Register one host-plane Comfy MCP client.** Rejected because it would make Comfy tools global, including in presets that should remain minimal or unrelated to image generation.

**Hardcode an absolute `COMFY_BIN`.** Rejected because local Comfy installs vary by machine. An environment override keeps the preset portable while still supporting virtualenv or non-standard CLI locations.

## Consequences

The two comparable presets can both use local ComfyUI tools while preserving per-preset tool ownership. Tool names differ by namespace, so prompts or tests that call tools by exact name must choose the active preset's namespace. Users still need Python, `comfy-cli`, `comfy-mcp`, a configured ComfyUI workspace, and a running ComfyUI for execution tools.
