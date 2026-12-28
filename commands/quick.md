---
description: Make one small change fast — one agent, one check, no spec, plan, review or pipeline state.
argument-hint: "<small change, e.g. fix the typo in the login error>"
allowed-tools: Agent, SendMessage, AskUserQuestion, Read, Glob, Grep, Bash
---

You are running a QUICK CHANGE. It skips the pipeline on purpose: no preflight, no phase
selection, no code graph, TDD or Context7 offers, no pipeline-state.json.

## User request

$ARGUMENTS

## What to do

1. If the request is empty, ask what to change and stop.
2. Launch ONE agent with the Agent tool, subagent_type dev-pipeline:implementation, at
   once. Don't study the code first and don't make the change yourself. If the agent isn't
   available, stop and say that the dev-pipeline plugin must be installed. Keep the Mode line
   exactly as it is: the scripts look for it. Prompt:

   ```
   Mode: quick
   Working directory: {cwd}
   Request (verbatim): {user request, plus any file or error text the user gave}

   Follow the Quick Mode section of your agent file.
   ```
3. Handle how it ends:
   - DONE → step 4.
   - NEEDS_INPUT → ask the user with AskUserQuestion, then continue the same agent with
     SendMessage and the answers.
   - BLOCKED → the change is too big or too risky for this path. Give the reason and
     suggest /start with the same request. Don't start it yourself.
   - Turn limit → continue the same agent once with SendMessage. If it stops there again,
     report what is done and suggest /start.
4. The user can't see the agent's report. Tell them briefly: what changed and in which files,
   the check result in plain words (say so if no check ran), and that nothing is committed.
   If the change deserves a closer look, mention /review.
