---
description: Run the comprehensive 18-area code review — one reviewer, one review.md; optionally only security, quality or compliance.
argument-hint: "[full | security | quality | compliance]"
allowed-tools: Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Glob, Grep, Bash
---

You are running the CODE-REVIEW PHASE on its own — no prior pipeline run needed.

## Mode

$ARGUMENTS

## What to do

1. PICK THE MODE from the argument (default full):
   - full → all 18 areas.
   - security | quality | compliance → only that group of areas.
   Every mode uses ONE reviewer and writes ONE document, review.md. It reviews what changed,
   including uncommitted work (the reviewer finds the base itself). The older names diff and
   parallel mean full.
2. Invoke the dev-pipeline:dev-pipeline skill with the Skill tool and the argument
   review {mode}. If the Skill tool can't find it, Read
   ${CLAUDE_PLUGIN_ROOT}/skills/SKILL.md.
3. Follow its section 4 "Code Review" and section 3's NEEDS_INPUT and turn-limit rules.
   Don't write review.md or pipeline-state.json yourself — the reviewer does both, including
   the verdict → status mapping (🛑 Block / ⚠️ Request Changes → blocked; ✅ Approve /
   ✅ Approve+ → completed). If no state file exists, the skill creates a minimal one
   with selected_phases: ["code-review"].
4. When it's done, give the user the path of review.md and the verdict, and suggest the
   next step (/continue for fixes if blocked; testing if approved).
