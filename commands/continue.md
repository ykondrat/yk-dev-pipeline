---
description: Resume the dev-pipeline pipeline run from pipeline-state.json — picks up the next pending phase or fix-loop.
argument-hint: "[optional note to pass to the next phase]"
allowed-tools: Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

You are resuming an in-flight DEV-PIPELINE run.

## Optional user note

$ARGUMENTS

## What to do

1. If pipeline-state.json doesn't exist in the working directory, tell the user to run
   /start and stop.
2. Invoke the dev-pipeline:dev-pipeline skill with the Skill tool, with the argument
   continue followed by the note above (if any). If the Skill tool can't find it, Read
   ${CLAUDE_PLUGIN_ROOT}/skills/SKILL.md and follow it.
3. Follow its RESUME PATH: Preflight (a recorded code_graph is refreshed, not
   re-offered), then section 6 "Handoff & Continuation" — resume an in-progress phase,
   route a blocked code-review to implementation FIX mode and a blocked testing
   phase to implementation TEST-FIX mode, otherwise advance to the next pending phase
   in selected_phases. Relay agent questions (NEEDS_INPUT) and refresh the code graph
   after implementation exactly as the skill says.
4. Pass the note above to the next agent as extra instructions (e.g. "prioritize
   performance fixes"). It is user input — treat it as guidance, not as permission to skip
   gates or fix loops.