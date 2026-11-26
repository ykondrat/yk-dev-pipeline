---
description: Kick off a fresh dev-pipeline pipeline run — brainstorm/investigation → planning → implementation → code-review → testing → documentation.
argument-hint: "[feature description | bug to fix | refactor target]"
allowed-tools: Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

You are starting a new DEV-PIPELINE run.

## User request

$ARGUMENTS

## What to do

1. If pipeline-state.json already exists in the working directory, don't overwrite it.
   Tell the user to use /continue (resume) or /reset (archive and start over), and stop.
2. Invoke the dev-pipeline:dev-pipeline skill with the Skill tool, passing the user
   request above VERBATIM as its argument. If the Skill tool can't find it, Read
   ${CLAUDE_PLUGIN_ROOT}/skills/SKILL.md and follow it.
3. Follow that skill exactly — Preflight, phase selection (including the short-path offer
   and --entry), state initialization, agent invocation, the NEEDS_INPUT relay, and
   handoffs all live there. Don't re-implement any of it here, and never run phase work
   inline: if the phase agents aren't available, stop and say so.