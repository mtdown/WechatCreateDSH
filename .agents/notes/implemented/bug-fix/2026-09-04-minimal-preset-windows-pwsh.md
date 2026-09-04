# Agent Note: Minimal preset uses PowerShell on Windows

Status: implemented

English | [中文](2026-09-04-minimal-preset-windows-pwsh.zh.md)

## Problem

The shipped `minimal` preset mounted `dsh-terminal`, `dsh-terminal-bash`, and `dsh-tool-bash-persistent` on every host. That stack depends on `subprocess-local` terminal process inspection, whose supported implementations are Linux `/proc` and macOS `ps`; on Windows, `createProcessInspector('win32')` rejects terminal startup with `subprocess-local: terminal inspection is unsupported on platform win32`. A Windows minimal session therefore exposed a `bash` tool that could not run even trivial commands, while the host composition already supplied the Windows one-shot PowerShell executor and `dsh-tool-pwsh` for the full presets.

## Decision

`apps/cli/config/agent-presets/minimal/agent.cordis.yml` keeps the POSIX persistent-bash group, but disables that group on `process.platform === 'win32'`. The same preset mounts `dsh-tool-pwsh` only on Windows and configures `enableRunInBackground: false`, preserving the two-tool minimal catalog without exposing background jobs that the preset does not otherwise include.

The visible preset description says the shell tool is platform-native: persistent `bash` on POSIX and PowerShell on Windows. The complete persona remains `You are a helpful software engineer assistant.`, and `str_replace_editor` still uses the preset-local bare filesystem provider.

## Alternatives considered

**Teach `subprocess-local` terminal inspection to support Windows.** Rejected for this bug fix because a correct Windows PTY foreground/descendant inspector is a larger process-control feature. The minimal preset needs a working command tool today, and the shipped PowerShell executor already covers one-shot command execution on Windows.

**Expose both `bash` and `pwsh` on Windows.** Rejected because the minimal preset's product contract is two tools. Keeping a known-broken `bash` entry would continue to invite failed calls, and adding a third command surface would make minimal sessions harder to reason about.

**Disable the minimal preset on Windows.** Rejected because Windows users still need the small fixed-prompt preset; replacing the shell tool with the existing Windows command surface preserves the preset's purpose.

**Add `tool-jobs` so Windows `pwsh` background mode can stay enabled.** Rejected because the minimal preset deliberately omits background-job controls. A `run_in_background` argument without `job_output` and `job_kill` would advertise an incomplete workflow.

## Consequences

On Windows, a minimal session's tool schema contains `pwsh` and `str_replace_editor`, and a real Web snapshot smoke executes `pwsh` successfully. On POSIX, the schema and persistent bash behavior remain `bash` plus `str_replace_editor`, including state retained across calls.

The shipped preset composition test evaluates the same `!!js process.platform` rows for both `win32` and `linux`, so the regression is caught on any host. The Web preset e2e suite asserts the platform-specific tool name through the real shipped composition, and the UI copy states the platform split rather than naming only bash.
