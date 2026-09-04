# Agent Note: 极简 preset 在 Windows 上使用 PowerShell

Status: implemented

[English](2026-09-04-minimal-preset-windows-pwsh.md) | 中文

## Problem

随附的 `minimal` preset 曾在每个平台上挂载 `dsh-terminal`、`dsh-terminal-bash` 与 `dsh-tool-bash-persistent`。这套栈依赖 `subprocess-local` 的终端进程检查，而已支持的实现只有 Linux `/proc` 与 macOS `ps`；在 Windows 上，`createProcessInspector('win32')` 会以 `subprocess-local: terminal inspection is unsupported on platform win32` 拒绝终端启动。因此 Windows 极简会话暴露了一个连简单命令都无法运行的 `bash` 工具，而宿主组装已经为完整 preset 提供了 Windows 一次性 PowerShell 执行器与 `dsh-tool-pwsh`。

## Decision

`apps/cli/config/agent-presets/minimal/agent.cordis.yml` 保留 POSIX 持久 bash 组，但在 `process.platform === 'win32'` 时禁用该组。同一个 preset 仅在 Windows 上挂载 `dsh-tool-pwsh`，并设置 `enableRunInBackground: false`，在不暴露 preset 里并未配套的后台任务工具的前提下，保留两个工具的极简目录。

可见 preset 说明写明命令工具按平台选择：POSIX 上是持久 `bash`，Windows 上是 PowerShell。完整 persona 仍是 `You are a helpful software engineer assistant.`，`str_replace_editor` 仍使用 preset 本地的裸文件系统提供方。

## Alternatives considered

**让 `subprocess-local` 终端检查支持 Windows。** 拒绝：对这个 bug fix 来说，正确的 Windows PTY 前台/后代进程检查是更大的进程控制功能。极简 preset 现在需要一个可用的命令工具，而随附 PowerShell 执行器已经覆盖 Windows 一次性命令执行。

**在 Windows 同时暴露 `bash` 与 `pwsh`。** 拒绝：极简 preset 的产品约定是两个工具。保留已知损坏的 `bash` 条目会继续诱导失败调用，新增第三个命令入口也会让极简会话更难理解。

**在 Windows 禁用极简 preset。** 拒绝：Windows 用户仍需要小型固定提示词 preset；用现有 Windows 命令入口替换 shell 工具可以保留该 preset 的用途。

**加入 `tool-jobs`，让 Windows `pwsh` 保持后台模式。** 拒绝：极简 preset 刻意不包含后台任务控制。没有 `job_output` 与 `job_kill` 的 `run_in_background` 参数会宣传一条不完整的工作流。

## Consequences

Windows 上，极简会话的工具 schema 包含 `pwsh` 与 `str_replace_editor`，并且真实 Web 快照烟测会成功执行 `pwsh`。POSIX 上，schema 与持久 bash 行为仍是 `bash` 加 `str_replace_editor`，包括跨调用保留状态。

随附 preset 组合测试会在任何宿主上对同一组 `!!js process.platform` 行分别求值为 `win32` 与 `linux`，因此该回归不依赖 Windows 机器才能被抓到。Web preset e2e 套件通过真实随附组装断言平台对应的工具名，UI 文案也写明平台分支，而不是只写 bash。
