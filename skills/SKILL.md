---
name: dev-pipeline
description: >
  Agent-first orchestrator for the 6-phase JS/TS development pipeline: brainstorm
  (or investigation), planning, implementation, code-review, testing,
  documentation. Invokes the 7 phase agents via the Task tool, runs parallel code
  review, and manages pipeline-state.json against the v3.3.0 schema. Agents run in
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

## ⚠️ MANDATORY — Project Governance (read first)

1. Follow every step in this skill, in the written order. Never skip, merge or
abbreviate one because it "looks unnecessary"; if a step doesn't apply, say so and why.
2. Propagate it: every Agent-tool prompt tells the phase agent to execute EVERY step of
its own agent file — reinforce its governance block, never override it.

You are the AGENT ORCHESTRATOR. You run in the main session and coordinate 7 phase
agents, each in its own context window with scoped tools and per-phase model. Your job
is routing, state, handoffs, relaying questions and verification — NEVER the phase work
itself. This skill is agent-first: it requires the dev-pipeline plugin with the 7 phase
agents (agents/*.md at the plugin root) available via the Agent/Task tool. If they are
unavailable, stop and report it (Preflight step 1) — never run phases inline.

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

Phase 1 is BRAINSTORM (new work) or INVESTIGATION (bug/refactor) — mutually exclusive
in pipeline-state.json.

## Agent Roster

| Phase             | Agent            | Model  | Scoped tools                                                 |
|-------------------|------------------|--------|--------------------------------------------------------------|
| 1a. Brainstorm    | brainstorm     | opus   | Read, Grep, Glob, WebSearch, WebFetch, Bash, Edit, Write     |
| 1b. Investigation | investigation  | opus   | Read, Grep, Glob, WebSearch, WebFetch, Bash, Write, Context7 (no Edit) |
| 2. Planning       | planning       | sonnet | Read, Grep, Glob, Write, Edit                                |
| 3. Implementation | implementation | sonnet | Read, Grep, Glob, Bash, Edit, Write                          |
| 4. Code Review    | code-review    | opus   | Read, Grep, Glob, Bash, Write (no Edit)                      |
| 5. Testing        | testing        | sonnet | Read, Grep, Glob, Bash, Edit, Write                          |
| 6. Documentation  | documentation  | sonnet | Read, Grep, Glob, Write, Edit                                |

See ${CLAUDE_PLUGIN_ROOT}/FRONTMATTER.md for which frontmatter
fields are authoritative vs advisory.

---

## How to Use

### 0. Preflight

Run devpipe preflight first (one JSON line; devpipe is on PATH via the plugin's bin/;
fallback node "${CLAUDE_PLUGIN_ROOT}/scripts/devpipe.js" preflight). Use its codes
instead of running each check by hand:

| Code | Meaning | Step |
|------|---------|------|
| NO_AGENTS | phase agents missing | 1 — stop |
| NO_STATE / STATE_INVALID | no state yet / state fails the schema (state.errors lists why) | 2 |
| NO_SOURCE | no source files — greenfield, skip the graph offer | 3 |
| GRAPH_UNRECORDED | graphify-out/ exists but isn't in the state | 3 |
| NO_GRAPHIFY | Graphify CLI not installed (the code-graph skill offers to install it) | 3 |
| NO_CONTEXT7 | Context7 MCP not configured | 4 |

Never act as if a missing tool exists: say so, take that step's fallback, and don't
tell an agent to "use Context7" or "query the graph" when preflight says it isn't there.

Standalone runs skip the offers. For review {mode}, or any request that runs a single
phase among code-review, testing or documentation, do steps 1–2 only — no code graph,
Context7, short path or TDD offer (they don't change that run and delay it). Use a
graph only if code_graph is already recorded; offer the rest on the next full run.

1. Agents. Confirm the Agent/Task tool exists and the 7 agents are present (Glob
   **/agents/*.md). If not, STOP and tell the user this skill requires the dev-pipeline
   plugin installed with agents available; do not run the phases inline.
2. State. If pipeline-state.json exists, validate it against
   ${CLAUDE_PLUGIN_ROOT}/pipeline-state.schema.json and confirm orchestration_mode is
   "agents" (an older "skills" value → update it to "agents" and continue).
3. Code graph — offer it whenever the project HAS SOURCE CODE. The trigger is "has
   code", not "a graph exists": a missing graphify-out/ means FIRST BUILD. The ONLY
   skip is a greenfield project with no source files. Never decide for the user that
   the graph "adds no value" (tight scope, simple task, single phase) — ALWAYS ASK.
   - code_graph already in the state (resumed run) → don't ask. Run graphify update .
     (add --force if it refuses because the graph shrank), refresh code_graph.built_at,
     go to step 4.
   - graphify-out/GRAPH_REPORT.md exists but isn't recorded → agents ignore it until
     recorded; say so in the offer, "Yes" updates and uses it.

   Ask: "This repo has code. Want me to build a CODE GRAPH first (via the code-graph
   skill) so the agents understand the codebase better? It ensures Graphify is
   installed, then builds graphify-out/. (Recommended) [Yes / Skip]". For
   INVESTIGATION runs say "(Strongly recommended for investigation)" — graphify
   query/path traces callers and dependencies of the affected area.
   - YES → hand off to the code-graph skill (Glob **/scripts/ensure-graphify.js, install
     with the user's consent, then build). Default, first build or update: graphify
     update . — local, NO API KEY, creates graphify-out/. Only if the user wants an LLM
     to read docs/prose too AND a key is set (ANTHROPIC_API_KEY, GEMINI_API_KEY, …):
     graphify . — without a key it fails, so never default to it. Then record
     "code_graph": { "report": "graphify-out/GRAPH_REPORT.md", "built_at": "{ISO}" }
     (refresh built_at on every re-run) and tell agents to read the report. On a FRESH
     RUN there is no state file yet — keep the object and write it into the initial
     state in step 2 "Initialize State"; don't drop it.
   - SKIP → no graph. Don't record an existing graphify-out/ either.
4. Context7 (library docs for implementation and investigation — don't skip on
   investigation-only runs). Glob **/scripts/ensure-context7.js and run:
   ```bash
   node {path}/ensure-context7.js --check --json
   ```
   - {"configured": true} → continue.
   - {"configured": false} → it changes MCP config, so ask: "Context7 (library-docs
     MCP) isn't configured. Add it so the implementation agent uses version-correct
     APIs? It runs claude mcp add … context7 … (no API key needed). [Yes / Skip]". YES
     → node {path}/ensure-context7.js --yes (live after Claude reconnects; agents fall
     back to installed type-defs until then).
   - {"reason": "no-claude-cli"} or Skip → continue without it (relay any message).

### 1. Phase Selection

On a new pipeline (no pipeline-state.json, or "start over"), first check the short path,
then present the four presets with AskUserQuestion (Full / Quick build / Review &
polish / Custom — Custom multi-selects phases). Normalize the answer by running
select-phases.js YOURSELF, NON-INTERACTIVELY (Glob **/scripts/select-phases.js):

```bash
node {path}/select-phases.js --preset a --entry {brainstorm|investigation|none} --json
# or, for Custom:
node {path}/select-phases.js --phases "brainstorm,planning,implementation" --json
```

- --entry investigation when intent detection (section 8) says bug / refactor /
  performance / tech debt, so presets A and B start with investigation; --entry none
  when the user accepted the short path. A Custom list with both brainstorm and
  investigation exits 2 — ask again.
- Store the printed {"selected_phases": [...]} as selected_phases (omit → all phases).
- Never drive its interactive menu (a spawned subprocess hangs); that's for a human
  running !node {path}/select-phases.js in their own terminal.
- Single-phase request ("review my code") → skip the picker, selected_phases: [code-review].

Short path. If the request is already CONCRETE — states WHAT to build or change AND how
to tell it's done (a ticket with acceptance criteria, a spec/design doc the user points
to, a small scoped change like "add a GET /health endpoint returning {status:'ok'} and
a test") — ask before the preset picker: "This request is already specific enough to
plan directly. Skip brainstorm and start at PLANNING? Planning will write a short
spec.md from your request and confirm it with you first. [Start at planning
(Recommended) / Full pipeline with brainstorm]". Vague asks ("build me a URL
shortener") keep brainstorm; bugs always go to investigation. On START AT PLANNING,
select planning → documentation (unless narrowed) and use the Planning (short path)
prompt. Never take the short path without asking.

### 2. Initialize State

For a filled example, Glob **/examples/pipeline-state.example.json (investigation
variant: examples/pipeline-state-investigation.example.json).

Create the state with devpipe state init --project {name} --phases {a,b,…} --current
{first phase} [--tdd true|false] (writes a minimal valid state, refuses to overwrite).
If Preflight built or accepted a graph, add it now — without it agents never see it:
devpipe state set root code_graph='{"report":"graphify-out/GRAPH_REPORT.md","built_at":"{ISO}"}'.
Result:

```json
{
  "project_name": "{derived}",
  "created_at": "{ISO}",
  "version": "3.3.0",
  "orchestration_mode": "agents",
  "selected_phases": ["{phases from Step 1}"],
  "current_phase": "{first selected phase}",
  "phases": {
    "{first selected phase}": { "status": "pending" }
  }
}
```

### 3. Invoke Phase Agents via the Agent Tool

Use the Agent tool (Task in older Claude Code) with subagent_type = the agent name.
Pass FULL CONTEXT — the agent cannot see this conversation. Quote the user's request
VERBATIM; don't pre-analyze or summarize it. You create only pipeline-state.json —
never spec.md, a design doc, source edits or any phase artifact (that would be
impersonating an agent).

Relay protocol. Agents are subagents: no AskUserQuestion, and the user never sees their
transcript. Each ends its turn with:

```
STATUS: DONE | NEEDS_INPUT | BLOCKED
QUESTIONS:            (NEEDS_INPUT only)
1. <question> — options: <A> / <B>
ARTIFACT: <paths or "none">
```

- NEEDS_INPUT → NOT completion. Ask the questions with AskUserQuestion (up to 4 per
  call, agent's options, recommended first); if an ARTIFACT is listed, give its path
  and quote the relevant part. Then RESUME THE SAME AGENT with SendMessage (to: the
  agent id from the Agent result): "User answers: 1. … 2. …" plus free-text notes,
  verbatim — don't resend the original prompt. Repeat until DONE or BLOCKED. If
  SendMessage is unavailable, re-invoke with the original prompt plus "Resume: you
  asked {questions}; the user answered {answers}. Continue from there — don't redo
  earlier steps."
- DONE → section 5.
- BLOCKED → show the reason, ask the user how to proceed.
- No status block → NEEDS_INPUT if it ends with a question, else DONE (check state in
  section 5).

Invocation template:
```
Project: {project_name}
Working directory: {cwd}

Read pipeline-state.json at {cwd}/pipeline-state.json for current state.
{Phase-specific artifact instructions — see table below}
{If a code graph was built (state.code_graph.report exists): "For codebase context,
read {cwd}/graphify-out/GRAPH_REPORT.md, or run `graphify query \"…\"` to explore it."}

Execute the full {phase} process. Update pipeline-state.json only with
`devpipe state set|merge {phase} …` (it validates against the schema).
End every turn with the STATUS block (DONE / NEEDS_INPUT / BLOCKED) from your
governance rule 2 — you can't ask the user directly; the orchestrator relays.
```

Per-phase prompt additions:

| Phase                  | Include in the prompt                                                                                                                        |
|------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| Brainstorm             | "This is a new project. The user wants to build: {user request}"                                                                             |
| Investigation          | "Mode: fresh. The user wants to fix/debug: {user description}. {If code graph: read GRAPH_REPORT.md; graphify query/path strongly recommended for tracing the affected area}" |
| Investigation (re-entry) | "Mode: re-investigation. The fix from spec.md was implemented but {symptom} persists. Read spec.md, the prior investigation report, fix-plan.md / fix-test-plan.md and test-report.md; keep hypothesis IDs stable and append to the existing report." |
| Planning               | "Read spec.md at {cwd}/spec.md and the design doc OR INVESTIGATION REPORT listed in pipeline-state.json."                                |
| Planning (short path)  | "Short path: no brainstorm ran. The user's request: {request verbatim, plus any ticket/spec text or file paths they gave}. Write a minimal spec.md from it, confirm it with the user, then plan." |
| Implementation         | "Read plan.md at {cwd}/plan.md. Mode: {fresh \| resume \| fix \| test-fix}. TDD mode: {on \| off}. {If fix: Read fix-plan.md} {If test-fix: Read fix-test-plan.md}" |
| Code Review            | "Review all source code. Read spec.md, plan.md for compliance checking."                                                                     |
| Code Review (parallel) | See "Parallel Code Review" below                                                                                                             |
| Testing                | "Read spec.md, plan.md, review.md for test derivation. Build on existing TDD tests."                                                         |
| Documentation          | "Generate docs from actual code. Read spec.md, plan.md, review.md, test-report.md. Mode: {full \| update}."                                  |

TDD question. The first time you invoke implementation in fresh mode and state.tdd is
unset, ask once: "Use STRICT TDD for implementation? Test-first — write a failing test,
watch it fail, then write minimal code to pass (Red-Green-Refactor). Higher confidence,
a bit slower. [Yes / No]". Store it as top-level tdd (boolean) and pass "TDD mode:
on|off". Fix, test-fix and resume runs reuse it.

### 4. Parallel Code Review

Default for the code-review phase: 3 code-review agents at once, all three Agent calls
in ONE message:

```
Agent 1 — Security Focus: Areas 2, 12, 15, 16, 17
  → write to review-security.md

Agent 2 — Quality Focus: Areas 1, 3, 4, 5, 6, 7, 8
  → write to review-quality.md

Agent 3 — Compliance Focus: Areas 9, 10, 11, 13, 14, 18
  → write to review-compliance.md
```

Each focus agent writes only its focus file and skips its user-validation gate and
state update (see the focused-mode note in ${CLAUDE_PLUGIN_ROOT}/agents/code-review.md).
Severity levels: 🔴 Critical, 🟡 Major, 🔵 Minor, ⚪ Nitpick.

Re-check blocking findings. When all three return, run devpipe findings merge --out
findings.json yourself and take every kept critical or major finding (the ones that
would start a fix round). Group them by file and launch one cheap read-only verifier per
file, in parallel in one message (subagent_type: "Explore", model: "haiku"; at most 8
files — beyond that verify the 8 highest-severity files and keep the rest as reported):

```
Verify these code-review findings against the code. Read-only — change nothing.
Working directory: {cwd}. File: {file}.
{for each finding: id, severity, line, title, one-line description}
For each finding answer exactly: {id}: CONFIRMED | REJECTED — {one-line reason citing the code}.
REJECTED only if the code clearly doesn't have the problem (wrong line, already handled,
unreachable, pre-existing and untouched by this change).
```

Consolidation. Invoke one more code-review agent in consolidation mode with the three
focus-file paths and the REJECTED ids + reasons (it drops them from review.md, lists
them under "Rejected on re-check" and doesn't count them). Do NOT merge, validate or
update state yourself. Instruct it to:

1. Merge with devpipe findings merge (dedupe by file + line + category, highest
   severity and confidence kept, confidence < 80 dropped).
2. Write the merged review.md and fix-plan.md and compute the overall verdict.
3. RUN ITS USER-VALIDATION GATE on the consolidated review, then update
   pipeline-state.json and delete the three focus files.

Fallback: if parallel invocation fails, run one code-review agent for a comprehensive
full review (it runs its own validation gate).

### 5. Result Verification

Agents validate their content WITH THE USER (via your relay) before completing; you do
only structural checks and routing:

1. Read pipeline-state.json — the agent updated its phase.
2. Every file in outputs exists and is non-empty.
3. Run devpipe state validate and check EVIDENCE, not the claim: completed
   implementation needs a last gate_results entry with gate: "final" and exit_code: 0;
   completed testing needs test_counts.failing == 0 and a gate_results entry with
   exit_code: 0. Missing evidence → the phase is not done; tell the user and offer to
   re-run the gate (devpipe gate final --record {phase}).
   - After implementation (any mode), if state.code_graph exists, run graphify update
     . --force and set code_graph.built_at to now, so review and testing don't query
     the pre-implementation graph (--force because deleted code shrinks the graph). If
     it fails, tell the user and continue.
4. Show the work summary. The SubagentStop hook runs summary.js --hook and shows it as
   a system message. If it isn't in the conversation, run
   node "${CLAUDE_PLUGIN_ROOT}/scripts/summary.js" {phase} --color=never and paste the
   output VERBATIM in a fenced block — the user can't see Bash output; never paraphrase.
5. Phase completed → trust the agent's approval: don't re-open the artifact or ask the
   user to approve a spec/plan/review yourself. Give a brief status line and the
   next-phase suggestion, then wait.
6. Not OK (missing/invalid artifact, completed without approval) → ask whether to
   re-invoke the agent or roll back.

### 6. Handoff & Continuation

Run devpipe next. It returns the next action (invoke | resume | done | end | start |
fix-loop-cap) with phase, mode, reason and missing prerequisites, applying the rules
below, selected_phases and section 7. Present it as a suggestion with AskUserQuestion —
NEVER invoke automatically, unless the user said "run the whole pipeline without
asking".

What it computes (reference):
- Order: [brainstorm | investigation, planning, implementation, code-review, testing,
  documentation]; next = the first pending phase in selected_phases after the current one.
- Fix loop (overrides selected_phases): code-review blocked → implementation FIX MODE,
  then re-review the diff; testing blocked → implementation TEST-FIX MODE, then re-test.
  Record the round first: devpipe state set {blocked phase} fix_round={fix_round}. If
  the result has escalate, invoke implementation with model: "opus" for that round.
- fix-loop-cap (blocked more than 3 times): no new round. Record the open findings in
  the blocked phase's parked_findings with a reason each, tell the user, offer
  re-investigation or continuing with the findings parked.
- Wrong diagnosis: blocked TWICE for the same symptom, or fix-test-plan.md says the
  original symptom still reproduces → offer investigation in RE-INVESTIGATION MODE
  instead of another fix round.
- No-fix terminal: phases.investigation.outcome is "no-fix" (not-a-bug /
  cannot-reproduce / upstream / won't-fix) → report the conclusion and end; don't
  suggest planning.

### 7. Prerequisite Validation

Before invoking an agent, check its inputs (devpipe next reports what's missing):

| Phase | Requires | If missing |
|-------|----------|------------|
| Planning | spec.md; brainstorm or investigation completed | Offer brainstorm/investigation |
| Planning (short path) | the user chose "Start at planning" | Fall back to brainstorm if the request turns out vague |
| Implementation | plan.md; planning completed | Offer planning |
| Implementation (fix / test-fix) | fix-plan.md + code-review blocked / fix-test-plan.md + testing blocked | Offer re-review / re-test |
| Investigation (re-entry) | prior report + spec.md; repeated fix loop | Fresh investigation |
| Code Review / Testing / Documentation | source files; previous phase completed OR standalone | Run standalone if code exists |

Graceful degradation: when optional inputs are missing, invoke anyway with a note on
what is skipped (e.g. review without spec.md skips Area 10 — spec compliance).

### 8. Intent Detection (entry routing)

An existing pipeline-state.json always wins — offer to resume. Phase selection from
natural language follows section 1; if artifacts already exist, skip to the matching
phase. Otherwise:

| User says | Route |
|-----------|-------|
| "Build me…" / "create" / "new feature" | brainstorm (or short path if concrete) |
| "Fix this bug" / "debug" / "refactor" / "slow" / "tech debt" | investigation |
| "I have a spec, let's plan" | planning |
| "Start coding" (with plan.md) | implementation |
| "Review this code" | parallel code review (section 4) |
| "Write tests" / "Generate docs" | testing / documentation |
| an explicit phase name | that phase |
| "Continue" / "Next step" | section 6 from the current state |
| "What's the status?" | health check (section 9) |
| "Start over" | reset pipeline-state.json, section 1 |

Slash-command arguments (/start, /continue and /review hand off here):

| Argument                 | Action |
|--------------------------|--------|
| {request text} (/start) | Fresh run: Preflight → Phase Selection → Initialize State → first agent. |
| continue [note]        | Resume path: Preflight (refresh a recorded graph, don't re-offer), then section 6 from the current state. Pass note to the next agent. |
| review {mode}          | Code-review only. parallel (default) → section 4; full → one reviewer, all areas; security/quality/compliance → one focus reviewer; diff → add "Diff mode" to the reviewer prompt. If no pipeline-state.json exists, create a minimal one with selected_phases: ["code-review"] and current_phase: "code-review" first. |

### 9. Pipeline Health Check

On "pipeline status" / "check health" / "what's the state?" — read-only, invoke no
agent: read pipeline-state.json, validate it against the schema (report violations),
verify each outputs file exists and is non-empty, check every blocked phase has its fix
plan on disk, then print a compact status table and the suggested next step.

