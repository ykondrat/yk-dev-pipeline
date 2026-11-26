---
description: Run the comprehensive 18-area code review — parallel by default (security/quality/compliance), or full / one focus / diff only.
argument-hint: "[parallel | full | security | quality | compliance | diff]"
allowed-tools: Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Glob, Grep, Bash
---

You are running the CODE-REVIEW PHASE on its own — no prior pipeline run needed.

## Mode

$ARGUMENTS

## What to do

1. PICK THE MODE from the argument (default parallel):
   - parallel → 3 focus reviewers (security, quality, compliance) at once, then one
     consolidation reviewer → review.md + fix-plan.md.
   - full → one reviewer covering all 18 areas.
   - security | quality | compliance → one focus reviewer → review-{focus}.md.
   - diff → review only what changed (the reviewer finds the base itself — merge-base
     with the default branch, including uncommitted work; never assume origin/main).
2. Invoke the dev-pipeline:dev-pipeline skill with the Skill tool and the argument
   review {mode}. If the Skill tool can't find it, Read
   ${CLAUDE_PLUGIN_ROOT}/skills/SKILL.md.
3. Follow its section 4 "Parallel Code Review" (or its single-reviewer fallback) and
   section 3's NEEDS_INPUT relay. Don't merge the focus files or write
   pipeline-state.json yourself — the consolidation reviewer does both, including the
   verdict → status mapping (🛑 Block / ⚠️ Request Changes → blocked; ✅ Approve /
   ✅ Approve+ → completed). If no state file exists, the skill creates a minimal one
   with selected_phases: ["code-review"].
4. When it's done, give the user the paths of review.md and fix-plan.md and the
   verdict, and suggest the next step (/continue for fixes if blocked; testing if
   approved).