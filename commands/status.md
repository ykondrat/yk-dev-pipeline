---
description: Show current dev-pipeline pipeline status — phase progress, findings counts, blockers, and suggested next step.
argument-hint: ""
allowed-tools: Read, Glob, Grep, Bash
---

You are producing a STATUS SNAPSHOT of the current dev-pipeline run. Read-only: don't
invoke any phase agent and don't change any file.

## What to do

1. If pipeline-state.json doesn't exist in the working directory, say no pipeline is in
   progress and suggest /start. Stop.
2. Run the summary renderer for every phase:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/summary.js" --all --color=never
   ```
   Paste its output verbatim inside a fenced code block in your reply. The user can't
   see Bash output — only what you write. Don't paraphrase or shorten it.
3. Check the state for problems the renderer doesn't flag and list any you find:
   brainstorm and investigation both present, a phase completed while files in its
   outputs are missing, testing completed with test_counts.failing > 0.
4. SUGGEST THE NEXT STEP in one line:
   - a blocked phase → /continue (routes to implementation fix / test-fix mode);
   - an in-progress phase → /continue (resumes it);
   - everything done → point to the final outputs;
   - a state problem from step 3 → what to fix.