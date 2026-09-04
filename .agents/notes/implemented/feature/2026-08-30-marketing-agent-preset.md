# Agent Note: Marketing agent preset

Status: implemented

English | [中文](2026-08-30-marketing-agent-preset.zh.md)

## Problem

Users need to evaluate a Zhaoxin Education WeChat public-account agent beside the standard DSH agent. Keeping the writer skill only under one developer's Codex home makes that behavior invisible to DSH preset discovery and impossible to compare as a named application mode. Folding the behavior into `standard` would also make every new session inherit marketing-specific persona and reference material.

## Decision

**A shipped `marketing` agent preset owns the marketing composition.** The preset lives under `apps/cli/config/agent-presets/marketing/`, carries display metadata, and reuses the standard agent tool surface. Its persona names WeChat public-account drafting, defaults public-account work to Chinese, asks the model to load `zhaoxin-wechat-writer` for Zhaoxin article work, and forbids inventing publication-sensitive facts.

**The writer skill travels with the preset.** The preset includes `skills/zhaoxin-wechat-writer/` and configures `dsh-skill-filesystem.customSkillDirs` from the preset `baseUrl`, so mounting `marketing` registers the skill into that preset's skill layer. The global skill catalog and the standard preset do not gain the skill from this row.

**Web treats `marketing` as a known shipped preset.** The preset roster test includes `marketing`, the Web display-copy map localizes it in English and Chinese, and the preset settings snapshots include the additional built-in row.

## Alternatives considered

**Use the user's Codex skill directory as the DSH source.** Rejected because `C:\Users\origin\.codex\skills` is outside DSH's default skill roots and would not travel with the preset or a later packaged deployment.

**Patch the standard preset.** Rejected because the standard agent is the baseline for before-and-after comparison. Marketing-specific persona and reference material must stay opt-in.

**Add the WeChat publishing API in the same change.** Rejected because the present feature registers writing capability only. Direct publishing needs credentials, draft/upload/publish tools, AI self-review, and human approval as a separate capability.

## Consequences

New sessions can choose `marketing` as a first-class preset while existing and standard-mode sessions keep their previous composition. The bundled skill makes style references available wherever the shipped preset is installed, which also means the copied reference examples are now repository content and should be reviewed before publication or distribution. The current preset prepares draft packages and pre-publication review guidance; it does not by itself publish to WeChat.
