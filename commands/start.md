---
description: Kick off a fresh dev-pipeline pipeline run — brainstorm/investigation → planning → implementation → code-review → testing → documentation.
argument-hint: "[feature description | bug to fix | refactor target]"
allowed-tools: Read, Write, Edit, Glob, Grep, Bash, Task
---

You are invoking the **dev-pipeline pipeline orchestrator** for a new pipeline run.

## User request

$ARGUMENTS

## What to do

1. **Run the orchestrator.** Load
   [`skills/SKILL.md`](../skills/SKILL.md) (or the
   `dev-pipeline` skill) and follow its routing rules.

2. **Detect intent** from the request above:
   - Ambiguous / new-feature / greenfield → start at **brainstorm** (Phase 1a).
   - Bug / refactor / debugging / performance → start at **investigation** (Phase 1b).
   - Pure review / tests / docs on existing code → route directly to that phase.

3. **Phase selection.** Present the four presets with **`AskUserQuestion`** (Full /
   Quick build / Review & polish / Custom — for Custom, multi-select the phases). Then
   Glob `**/scripts/select-phases.js` and **run it yourself, non-interactively**, to
   normalize the answer into canonical phase names:
   ```bash
   node {path}/select-phases.js --preset a --json
   # or, for Custom:
   node {path}/select-phases.js --phases "brainstorm,planning,implementation" --json
   ```
   Read the `{"selected_phases": [ ... ]}` line and use that array. (Do **not** try to run
   the script's interactive menu — you can't type into it. The colored interactive menu
   is only for a human running `!node {path}/select-phases.js` themselves.)

   Also confirm (inline or via `AskUserQuestion`) the detected entry phase (brainstorm vs
   investigation) and the working directory for artifacts (`./` vs a subfolder).

4. **Initialize `pipeline-state.json`** against
   [`pipeline-state.schema.json`](../pipeline-state.schema.json) with:
   - `project_name` derived from the request or cwd
   - `version: "3.2.6"`
   - `orchestration_mode: "agents"` (falls back to `"skills"` only if agents unavailable)
   - `selected_phases` from the user's answer
   - `current_phase` = the chosen entry phase, `status: "pending"`

   **This is the ONLY file you create here.** Do NOT write `spec.md`, a design doc, or any
   analysis of the request — that is the agent's job.

5. **Invoke the first phase agent** via the Task tool with the scoped subagent (e.g.
   `brainstorm`, `investigation`). **Pass the user's request from "## User request" above
   VERBATIM** into the agent's prompt — e.g. for brainstorm: *"This is a new project. The
   user wants to build: {the exact $ARGUMENTS text}"*; for investigation: *"The user wants
   to fix/debug: {exact text}"*. Do NOT re-interpret, summarize, or pre-analyze it — the
   agent drives its own questioning from the user's words. Do NOT execute phase work
   yourself.

6. **After the agent completes**, surface its outputs (file paths), update
   `pipeline-state.json`, run the work summary so it shows in the CLI
   (`node {path}/scripts/summary.js {phase}`), and ask whether to continue to the next
   selected phase.

Resume-safety: if `pipeline-state.json` already exists in the working directory, refuse
to overwrite — tell the user to use `/continue` or `/reset` instead.
