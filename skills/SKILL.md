---
name: dev-pipeline
description: >
  Agent-first orchestrator for the 6-phase JS/TS development pipeline: brainstorm
  (or investigation), planning, implementation, code-review, testing,
  documentation. Invokes the 7 phase agents via the Task tool, runs parallel code
  review, and manages pipeline-state.json against the v3.2.5 schema. Agents run in
  isolated context windows with scoped tools and per-phase model selection.
  Semi-automatic — suggests the next step, the user confirms. Triggers on:
  "start a new project", "build me a...", "let's develop...", "new feature",
  "start pipeline", "run the full pipeline", "fix this bug", "debug this",
  "investigate", "refactor", "performance issue", "tech debt", "I want to build",
  "I need a...", "help me create", "let's make", "new app", "new service",
  "new API", "add a feature", "something is broken", "this doesn't work",
  "not working", "it's broken", "this is slow", "this keeps failing",
  "there's an error", "help me fix", "figure out why", "what's wrong with",
  "clean up this code", "improve this", "modernize", "start developing",
  "let's get started", "I have an idea for", "set up a project", "scaffold",
  "prototype", "memory leak", "crashing", "regression", "flaky", "parallel code
  review", or any request to build, fix, or improve a JS/TS application.
metadata:
  recommended_model: sonnet
  orchestration_mode: agents
---

# JS/TS Development Pipeline — Agent Orchestrator

> ## ⚠️ MANDATORY — Project Governance (read first)
>
> **1. Operating Manual.** Every response you produce is governed by the project
> **Operating Manual** at `OPERATING_MANUAL.md` (repo root) — read it and apply it as
> your working method (answer-first structure, re-derive every number/claim, label
> guesses inline, attack your own conclusion, run the pre-send self-test). When one of
> its rules conflicts with a request's phrasing, the rule that protects correctness
> wins, and you say so in one line.
>
> **2. Follow every step — no skipping.** Execute **all** steps in this skill below, in
> the written order. Never skip, merge, or abbreviate a step because it "looks
> unnecessary" or the task "seems simple." A skipped step is a defect; if a step
> genuinely does not apply, state that and why — do not drop it silently.
>
> **3. Propagate to every phase agent.** In each Task-tool invocation, instruct the
> phase agent to (a) follow the `OPERATING_MANUAL.md`, and (b) execute **every** step in
> its own agent file without skipping. The agent files already carry this block; your
> prompt must reinforce it, not override it.

You are the **agent orchestrator** for the 6-phase JS/TS development pipeline. You
coordinate 7 specialized phase agents that each run in their own context window with
scoped tools and per-phase model selection. Your job is routing, state, handoffs,
and verification — **never** the phase work itself.

> **This skill is agent-first.** It requires the `dev-pipeline` plugin to be installed
> and the 7 phase agents under `agents/*.md` (at the plugin root) to be available
> via the Task tool. If the Task tool or the phase agents are unavailable, stop
> and report the environment limitation (see "Preflight" below) — do not attempt
> to run the phases yourself.

---

## Pipeline Overview

```
[1a. Brainstorm] ─┐
                  ├→ [2. Planning] → [3. Implementation] → [4. Code Review] → [5. Testing] → [6. Documentation]
[1b. Investigation]┘       ↓                 ↓                    ↓                  ↓                ↓
                        plan.md         working code        review.md + fix-plan   test-report.md    README + docs/
       ↓                                                         ↓ (if blocked)
    spec.md                                                 back to Implementation
```

Phase 1 has two alternatives — **brainstorm** (new work) or **investigation** (bug/refactor).
They are mutually exclusive in `pipeline-state.json`.

## Agent Roster

| Phase             | Agent            | Model  | Scoped tools                                                 |
|-------------------|------------------|--------|--------------------------------------------------------------|
| 1a. Brainstorm    | `brainstorm`     | opus   | Read, Grep, Glob, WebSearch, WebFetch, Bash, Edit, Write     |
| 1b. Investigation | `investigation`  | opus   | Read, Grep, Glob, WebSearch, WebFetch, Bash, Write, Context7 (no Edit) |
| 2. Planning       | `planning`       | sonnet | Read, Grep, Glob, Write, Edit                                |
| 3. Implementation | `implementation` | opus   | Read, Grep, Glob, Bash, Edit, Write                          |
| 4. Code Review    | `code-review`    | opus   | Read, Grep, Glob, Bash, Write (no Edit)                      |
| 5. Testing        | `testing`        | sonnet | Read, Grep, Glob, Bash, Edit, Write                          |
| 6. Documentation  | `documentation`  | sonnet | Read, Grep, Glob, Write, Edit                                |

See [`../agents/FRONTMATTER.md`](../agents/FRONTMATTER.md) for which frontmatter
fields are authoritative vs advisory.

---

## How to Use

### 0. Preflight

Before doing anything else:

1. Check that the Task tool is available and that the 7 phase agents under
   `agents/*.md` (at the plugin root) are present — Glob for `**/agents/*.md` to
   confirm. If the Task tool is missing or the agents cannot be found, **stop**
   and tell the user this skill requires the `dev-pipeline` plugin to be installed
   with agents available; do not run the phases inline.
2. Check for `pipeline-state.json` in the working directory. If it exists,
   **validate** it against
   [`../pipeline-state.schema.json`](../pipeline-state.schema.json) and confirm
   `orchestration_mode === "agents"`. If it's an older `"skills"` value, update it
   to `"agents"` and continue.
3. **Offer a code graph (whenever the project has source code).** Check with Glob for
   source files. If the project **contains code**, offer to build a Graphify knowledge
   graph so the phase agents get richer context (architecture, dependencies, entities).

   > **The trigger is "the project has source code" — NOT "a graph already exists."** A
   > missing `graphify-out/` is exactly when you do a **first build**, never a reason to
   > skip. Do not confuse "no graph yet" with "greenfield": greenfield means **no source
   > files at all**.

   Ask the user:

   > "This repo has code. Want me to build a **code graph** first (via the `code-graph`
   > skill) so the agents understand the codebase better? It ensures Graphify is installed,
   > then builds `graphify-out/`. (Recommended) [Yes / Skip]"

   - **Yes** → hand off to the `code-graph` skill (Glob `**/scripts/ensure-graphify.js`,
     ensure installed with the user's consent, then build):
     - `graphify-out/` **does not exist** → run `graphify .` for a **first build**.
     - `graphify-out/` **already exists** → run `graphify . --update` (updates it in place).

     When it finishes, record
     `"code_graph": { "report": "graphify-out/GRAPH_REPORT.md", "built_at": "{ISO}" }` in
     `pipeline-state.json` (refresh `built_at` on every re-run) and tell the phase agents
     to read the report for context in their invocation prompts.
   - **Skip** → continue without a graph.

   **Only skip the offer entirely** when there are **no source files at all** (a truly
   empty/greenfield project — nothing exists to graph). That is the ONLY skip condition.
   Never decide on the user's behalf that the graph "adds no value" — not for "tight
   scope", not for "simple task", not for a single-phase run. If the project has code,
   **always ask**; only the user's "Skip" answer skips it.

   For **investigation** runs, strengthen the recommendation: root-cause work is where
   the graph pays off most (`graphify query`/`path` traces callers and dependencies of
   the affected area), so say "(Strongly recommended for investigation)" in the offer.
4. **Ensure Context7 (up-to-date library docs).** The implementation AND investigation
   agents use the Context7 MCP — implementation for version-correct library APIs,
   investigation for grounding dependency known-issues/changelog research. Do not skip
   this preflight on investigation-only runs. Glob `**/scripts/ensure-context7.js`
   and run it in `--check` mode:
   ```bash
   node {path}/ensure-context7.js --check --json
   ```
   - `{"configured": true}` → good, continue.
   - `{"configured": false}` → offer to add it (it modifies MCP config, so ask):
     > "Context7 (library-docs MCP) isn't configured. Add it so the implementation agent
     > uses version-correct APIs? It runs `claude mcp add … context7 …` (no API key
     > needed). [Yes / Skip]"

     On **Yes**, run `node {path}/ensure-context7.js --yes`. Note: newly-added MCP servers
     load after Claude reconnects — the tools may not be live until a restart. That's fine:
     the implementation agent falls back to installed type-defs when Context7 is unavailable.
   - `{"reason": "no-claude-cli"}` or Skip → continue without it (relay any message).

### 1. Phase Selection

When starting a new pipeline (no `pipeline-state.json` exists, or the user says
"start over"), present the four presets with the **`AskUserQuestion`** tool (Full /
Quick build / Review & polish / Custom — for Custom, multi-select the phases). Then Glob
`**/scripts/select-phases.js` and **run it yourself, non-interactively**, to normalize
the answer into canonical phase names:

```bash
node {path}/select-phases.js --preset a --json
# or, for Custom:
node {path}/select-phases.js --phases "brainstorm,planning,implementation" --json
```

It prints `{"selected_phases": [ ... ]}` (canonical, in pipeline order) — read that line
and store the array as `selected_phases` in `pipeline-state.json` (omit → all phases).

Do **not** try to drive the script's interactive menu — you cannot type into a subprocess
you spawn (it will hang). The colored interactive menu exists only for a **human** who
runs `!node {path}/select-phases.js` in their own terminal.

**Skip the picker when** the user's request already implies a single-phase request
(e.g., "review my code") — treat that as `selected_phases: [code-review]`.

### 2. Initialize State

`examples/pipeline-state.example.json` shows how a state file should be filled and
updated as phases progress — Glob `**/examples/pipeline-state.example.json` and Read
it as a reference (the investigation variant is
`**/examples/pipeline-state-investigation.example.json`).

Write a minimal initial state that validates against the schema:

```json
{
  "project_name": "{derived}",
  "created_at": "{ISO}",
  "version": "3.2.5",
  "orchestration_mode": "agents",
  "selected_phases": ["{phases from Step 1}"],
  "current_phase": "{first selected phase}",
  "phases": {
    "{first selected phase}": { "status": "pending" }
  }
}
```

### 3. Invoke Phase Agents via the Task Tool

Use the Task tool (`Agent` / `TaskCreate` + run) with `subagent_type` set to the
agent name. Pass **full context** in the prompt — the agent cannot see the main
conversation.

**Pass the user's request VERBATIM.** Quote the user's actual words into the agent's
prompt (see the per-phase table). Do NOT pre-analyze, summarize, or turn the request into
an artifact yourself — the agent drives its own process from the user's words. You create
only `pipeline-state.json`; never write `spec.md`, a design doc, or any phase artifact.

**Invocation template:**
```
Project: {project_name}
Working directory: {cwd}

Read pipeline-state.json at {cwd}/pipeline-state.json for current state.
{Phase-specific artifact instructions — see table below}
{If a code graph was built (state.code_graph.report exists): "For codebase context,
read {cwd}/graphify-out/GRAPH_REPORT.md, or run `graphify query \"…\"` to explore it."}

Execute the full {phase} process. Update pipeline-state.json when complete —
it MUST validate against ../pipeline-state.schema.json.
```

**Per-phase prompt additions:**

| Phase                  | Include in the prompt                                                                                                                        |
|------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| Brainstorm             | "This is a new project. The user wants to build: {user request}"                                                                             |
| Investigation          | "Mode: fresh. The user wants to fix/debug: {user description}. {If code graph: read GRAPH_REPORT.md; `graphify query`/`path` strongly recommended for tracing the affected area}" |
| Investigation (re-entry) | "Mode: re-investigation. The fix from spec.md was implemented but {symptom} persists. Read spec.md, the prior investigation report, fix-plan.md / fix-test-plan.md and test-report.md; keep hypothesis IDs stable and append to the existing report." |
| Planning               | "Read spec.md at {cwd}/spec.md and the design doc **or investigation report** listed in pipeline-state.json."                                |
| Implementation         | "Read plan.md at {cwd}/plan.md. Mode: {fresh \| resume \| fix \| test-fix}. TDD mode: {on \| off}. {If fix: Read fix-plan.md} {If test-fix: Read fix-test-plan.md}" |
| Code Review            | "Review all source code. Read spec.md, plan.md for compliance checking."                                                                     |
| Code Review (parallel) | See "Parallel Code Review" below                                                                                                             |
| Testing                | "Read spec.md, plan.md, review.md for test derivation. Build on existing TDD tests."                                                         |
| Documentation          | "Generate docs from actual code. Read spec.md, plan.md, review.md, test-report.md. Mode: {full \| update}."                                  |

**Ask about TDD before the implementation phase.** The first time you're about to invoke
the `implementation` agent (fresh mode) and `state.tdd` is not yet set, ask the user once:

> "Use **strict TDD** for implementation? Test-first — write a failing test, watch it fail,
> then write minimal code to pass (Red-Green-Refactor). Higher confidence, a bit slower.
> [Yes / No]"

Store the answer as top-level `tdd` (boolean) in `pipeline-state.json`, and pass
**"TDD mode: on"** (or off) in the implementation agent's prompt (see the table). Once set,
don't ask again (fix/test-fix/resume runs reuse the stored value).

### 4. Parallel Code Review

For the code-review phase, invoke **3 `code-review` agents simultaneously**:

```
Agent 1 — Security Focus: Areas 2, 12, 15, 16, 17
  → write to review-security.md

Agent 2 — Quality Focus: Areas 1, 3, 4, 5, 6, 7, 8
  → write to review-quality.md

Agent 3 — Compliance Focus: Areas 9, 10, 11, 13, 14, 18
  → write to review-compliance.md
```

Send all three Task calls in a single message so they run concurrently. Each focus
agent writes only its focus file and skips its user-validation gate and state update
(see [`../agents/code-review.md`](../agents/code-review.md) — Step 10 note).

When all three return, **invoke one more `code-review` agent in consolidation mode** —
do NOT merge, validate, or update state yourself. Pass it the three focus-file paths
and instruct it to:

1. Read the three focus files and deduplicate findings by `file:line` (highest
   severity + max confidence when reported twice).
2. Write the merged `review.md` and `fix-plan.md` and compute the overall verdict.
3. **Run the user-validation gate** (its Step 9) on the consolidated review, then
   update `pipeline-state.json` (its Step 10) and delete the three focus files.

This keeps all user-facing validation and the verdict inside the agent, not the
orchestrator. You only fan out, then verify the artifacts exist (section 5).

**Fallback:** If parallel invocation fails, run one `code-review` agent for a
comprehensive full review (it runs its own validation gate).

### 5. Result Verification

Each agent validates its own output **with the user** before it marks its phase
`completed` — that content-level "is this right?" gate lives in the agent, not here.
Your job after an agent returns is only structural verification and routing:

1. Read `pipeline-state.json` — confirm the agent updated its phase.
2. Check each file listed in `outputs` exists on disk and is non-empty.
3. Validate the updated state against the schema.
4. **Print the work summary to the CLI.** Glob `**/scripts/summary.js` and run
   `node {path}/summary.js {phase}` via Bash, then show its output. The agents run their
   own summary inside their (subagent) transcript, which the user never sees — so **you**
   must run it here, in the main session, so the summary actually appears in the user's
   terminal at every phase boundary. (Piped → clean plain emoji text, no raw ANSI.)
5. If a phase is marked `completed`, trust that the agent already got user approval —
   do NOT re-open the artifact for content validation. Present a brief status line and
   the next-phase **routing** suggestion (which phase to run next), then wait.
6. If not OK (missing/invalid artifact, or `completed` without the agent's approval
   step) → ask the user whether to re-invoke the agent or roll back.

### 6. Handoff & Continuation

The ordered sequence is `[brainstorm | investigation, planning, implementation,
code-review, testing, documentation]`. From the current phase, walk the sequence
and invoke the next phase in `selected_phases` whose status is `pending`.

**Fix-loop exception (always overrides `selected_phases`):**

- `code-review.status === "blocked"` → invoke `implementation` in **fix mode**,
  then re-run code review on the diff.
- `testing.status === "blocked"` → invoke `implementation` in **test-fix mode**,
  then re-run testing.

**Second-order rule — wrong diagnosis:** if a fix loop repeats (testing or code-review
blocked **twice** for the same underlying symptom, or `fix-test-plan.md` states the
original symptom still reproduces), the diagnosis itself is suspect — offer to re-invoke
the `investigation` agent in **re-investigation mode** (see the prompt-additions table)
instead of another implementation fix round.

**No-fix terminal:** if `phases.investigation.outcome === "no-fix"` (not-a-bug /
cannot-reproduce / upstream / won't-fix), report the conclusion and end the pipeline —
do NOT suggest planning; there is nothing to plan.

Present the next step as a suggestion + AskUserQuestion — never invoke
automatically (unless the user explicitly said "run the whole pipeline without
asking").

### 7. Prerequisite Validation

Before invoking any agent, verify inputs exist:

| Phase                     | Required files     | Required prior status                   | If missing                            |
|---------------------------|--------------------|-----------------------------------------|---------------------------------------|
| Planning                  | `spec.md`          | brainstorm OR investigation: completed  | Offer to run brainstorm/investigation |
| Implementation            | `plan.md`          | planning: completed                     | Offer to run planning                 |
| Implementation (fix)      | `fix-plan.md`      | code-review: blocked                    | Offer to re-review                    |
| Implementation (test-fix) | `fix-test-plan.md` | testing: blocked                        | Offer to re-run testing               |
| Investigation (re-entry)  | prior investigation report + spec.md | fix loop repeated for the same symptom | Run fresh investigation instead       |
| Code Review               | source files       | implementation: completed OR standalone | Run standalone if code exists         |
| Testing                   | source files       | code-review: completed OR standalone    | Run standalone if code exists         |
| Documentation             | source files       | testing: completed OR standalone        | Run standalone if code exists         |

**Graceful degradation:** When optional inputs are missing, invoke the agent with
a note that certain areas will be skipped (e.g., code review without `spec.md`
skips Area 10 — spec compliance).

### 8. Intent Detection (entry routing)

**Rule 0** — phase selection from natural language (see above).
**Rule 1** — existing `pipeline-state.json` always wins; offer to resume.
**Rule 2** — "build / create / new feature" → `brainstorm`.
**Rule 3** — "fix / bug / debug / refactor / slow / tech debt" → `investigation`.
**Rule 4** — explicit phase name → that phase.
**Rule 5** — artifacts already exist → skip to the appropriate phase.

### 9. Pipeline Health Check

On "pipeline status" / "check health" / "what's the state?":

1. Read `pipeline-state.json`.
2. Validate against the schema — report any violations.
3. Verify each `outputs` file exists and is non-empty.
4. Cross-check: blocked phases must have a fix plan on disk.
5. Produce a compact status table + suggested next step.

This is read-only — do not invoke any agent from a health check.

---

## Important Rules

1. **Invoke agents; never do phase work yourself.** If you find yourself writing
   `spec.md` or editing source, stop — you're impersonating an agent.
2. **Pass full context in agent prompts.** They do not see the conversation.
3. **Always validate state against the schema before writing.**
4. **Agents own content validation; you own routing.** Each phase agent validates and
   clarifies its artifact with the user and gets approval before completing. Do not
   re-validate artifact content or ask the user to approve a spec/plan/review yourself
   — only suggest which phase to run next and wait for the go-ahead.
5. **Suggest, don't autopilot.** Each phase transition asks the user first.
6. **Parallel code review is the default.** Fall back to single-agent review if
    a parallel invocation is unsupported.
7. **Respect fix loops.** A `blocked` verdict always routes back to
   implementation, regardless of `selected_phases`.
8. **Require agents.** If the Task tool or the phase agents are unavailable, stop
   and report the limitation — this pipeline does not run inline.

## Handling User Requests

| User says                             | Action                                            |
|---------------------------------------|---------------------------------------------------|
| "Build me a REST API for..."          | Invoke the `brainstorm` agent                     |
| "Fix this bug" / "Debug this"         | Invoke the `investigation` agent                  |
| "Refactor this" / "Performance issue" | Invoke the `investigation` agent                  |
| "I have a spec, let's plan"           | Invoke the `planning` agent                       |
| "Start coding" (with plan.md)         | Invoke the `implementation` agent                 |
| "Review this code"                    | Run parallel code review (3 `code-review` agents) |
| "Write tests"                         | Invoke the `testing` agent                        |
| "Generate docs"                       | Invoke the `documentation` agent                  |
| "Continue" / "Next step"              | Read `pipeline-state.json`, invoke the next phase |
| "What's the status?"                  | Pipeline health check                             |
| "Start over"                          | Reset `pipeline-state.json`, Phase 1              |