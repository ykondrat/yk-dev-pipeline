# How to Use YK Dev Pipeline

This guide shows you how to use the pipeline agents and skills in different environments.

## Table of Contents
1. [Using in Claude Code (CLI) — Agent Mode (v3.0+)](#using-in-claude-code-cli)
2. [Slash Commands](#slash-commands)
3. [Using Agents Standalone](#using-agents-standalone)
4. [Using in Claude.ai Projects](#using-in-claudeai-projects)
5. [Using in Claude.ai Chat](#using-in-claudeai-chat)
6. [Skill Invocation Methods](#skill-invocation-methods)
7. [Common Workflows](#common-workflows)
8. [Pipeline State Schema](#pipeline-state-schema)

---

## Using in Claude Code (CLI)

### Installation

```bash
# Add the marketplace, then install the plugin
/plugin marketplace add git@github.com:ykondrat/dev-pipeline.git
/plugin install dev-pipeline@dev-pipeline
```

After installation, restart Claude Code to apply changes.

To verify installation:
```bash
/plugin list
```

To uninstall:
```bash
/plugin uninstall dev-pipeline
```

### Invocation in Claude Code

After installation, Claude Code automatically detects the plugin skills. You can invoke them:

#### Skill invocation (main entry)
```
@dev-pipeline
```

This invokes the orchestrator, which invokes the 7 phase agents via the Task tool. Each phase runs as an agent in its own context window. The orchestrator requires the Task tool and the phase agents to be available; if they are not, it stops and reports the limitation rather than running phases inline.

#### Pipeline slash commands

The plugin registers six slash commands for explicit control:

```
/start Build me a URL shortener
/quick Fix the typo in the login error
/continue
/status
/review
/reset
```

See the [Slash Commands](#slash-commands) section below for details.

#### Natural Language Trigger
Just describe what you want — the orchestrator detects your intent and routes to the correct phase:

```
"Build me a REST API for a blog"
→ Orchestrator detects build-something intent → Phase 1a (Brainstorm)

"Build me an API, skip review and docs"
→ Orchestrator extracts selected_phases via Rule 0 → Brainstorm (phases: brainstorm, planning, implementation, testing)

"Fix this bug in the auth module"
→ Orchestrator detects fix-something intent → Phase 1b (Investigation)

"Review this code I just wrote"
→ Phase 4 (Code Review) — works standalone

"Write tests for my API"
→ Phase 5 (Testing) — works standalone

"Next step" / "Continue"
→ Orchestrator reads pipeline-state.json → routes to next incomplete phase (respects selected_phases)
```

---

## Slash Commands

Five commands ship with the plugin for explicit pipeline control. Each is a markdown file under `commands/` at the repo root.

### `/start <description>`

Kick off a fresh pipeline run. The command uses `AskUserQuestion` to let you select entry phase (brainstorm / investigation) and which of the 7 phases to include, then invokes the correct agent via the Task tool.

```
/start Build me a REST API for a task manager
/start Investigate the flaky payments webhook
```

Resume-safety: refuses to overwrite an existing `pipeline-state.json`. Use `/continue` or `/reset` instead.

### `/quick <small change>`

One small change without the pipeline: one agent edits the code, runs the type check and the related tests, and reports. No spec, plan, review or `pipeline-state.json`, so you can use it while a pipeline is in progress.

```
/quick Fix the typo in the login error message
/quick Raise the request timeout to 10 seconds
```

The agent stops and suggests `/start` if the change needs more than 3 source files or a new dependency, touches authentication, payments, migrations or a public API contract, or is a bug with an unclear cause. Nobody reviews a quick change: read the diff, or run `/review`.

### `/continue [note]`

Resume from the current `pipeline-state.json`. The command reads the state, determines the next action (next pending phase, resume in-progress phase, or enter fix loop if a phase is `blocked`), and invokes the corresponding agent. An optional `note` is passed as extra context to the next agent.

```
/continue
/continue prioritize performance fixes
```

### `/status`

Read-only snapshot. Reads `pipeline-state.json`, validates it against the schema, and prints per-phase progress, findings counts, blockers, and a suggested next step. Never invokes agents.

```
/status
```

### `/review [full | security | quality | compliance]`

Trigger code review standalone — works on any codebase, no prior pipeline required.

| Mode                                  | Behavior                                                                                                    |
|---------------------------------------|-------------------------------------------------------------------------------------------------------------|
| `full` (default)                      | One `code-review` agent, all 18 areas → `review.md`                                                         |
| `security` / `quality` / `compliance` | The same single agent, only that group of areas → `review.md`                                               |

```
/review
/review security
```

### `/reset [confirm]`

Archive the current pipeline artifacts (`pipeline-state.json`, `spec.md`, `plan.md`, `review.md`, `test-report.md`, etc.) to `.pipeline-archive/<timestamp>/` so a fresh run can start. Source code and tests are never touched. Requires explicit confirmation (either the literal `confirm` argument or an `AskUserQuestion` answer).

```
/reset
/reset confirm
```

---

## Work Summaries

Every phase agent prints a **pretty, colored, emoji summary of its work** at handoff,
via the zero-dependency `scripts/summary.js` CLI. It reads `pipeline-state.json` and
parses the phase's artifact files (`review.md`, `test-report.md`, `plan.md`, …).

Run it yourself anytime for the full-color terminal view:

```bash
!node scripts/summary.js code-review     # summarize one phase
!node scripts/summary.js --all           # every phase + pipeline progress
!node scripts/summary.js                 # defaults to the current phase
```

Options: `--all`, `--cwd <dir>`, `--color=auto|always|never`, `--ascii`, `--no-artifacts`.

> **Color note:** ANSI color renders in a real terminal (TTY). When an agent runs the
> script automatically (piped), it auto-degrades to clean emoji/plain text — no raw
> escape codes. Run it yourself with `!` for the fully-colored version.

Example (`--all`):

```
🔍  CODE REVIEW  ·  ✅ completed  ·  1h 0m  ·  ✅ Approve+
──────────────────────────────────────────────────────────
  Findings   🔴 0 critical  🟡 0 major  🔵 4 minor  ⚪ 7 nitpick
  Top findings
      CR-001  🔵 Minor  Missing timeout on redirect DB fallback
  Outputs    📄 review.md

  Pipeline   🧠✅ → 📋✅ → ⚡✅ → 🔍✅ → 🧪⏳ → 📝◻
```

---

## Code Graph (Graphify)

A standalone skill, **`code-graph`**, builds and queries a knowledge graph of a codebase
using [Graphify](https://github.com/Graphify-Labs/graphify) — a local Python CLI
(`graphifyy` on PyPI, no DB/server). Invoke it with phrases like *"build a code graph of
this repo"*, *"graphify this codebase"*, or *"query the code graph"*.

**Auto-install:** on first use it checks `graphify --version`; if Graphify is missing it
runs `scripts/ensure-graphify.js`, which installs `uv` (if needed) and then
`uv tool install graphifyy` — user-space, no sudo, **after asking you**. You can also run
the bootstrap yourself:

```bash
!node scripts/ensure-graphify.js --check     # detect only (installs nothing)
!node scripts/ensure-graphify.js --dry-run   # show the install plan
!node scripts/ensure-graphify.js --yes       # install without the prompt
```

Once installed, the skill builds `graphify update .` → summarizes `graphify-out/GRAPH_REPORT.md`
→ answers via `graphify query "…"`, `graphify explain "…"`, `graphify path "A" "B"`.

> Named `code-graph` (not `graphify`) and installs the CLI only (never runs
> `graphify install`), so it won't collide with Graphify's own bundled `/graphify` skill.

---

## Using Agents Standalone

Each pipeline agent can be used independently without the full pipeline:

### Via @-mention
Type `@` in Claude Code and select from the agent list:
```
@brainstorm — Run a brainstorming session for a new feature
@investigation — Investigate a bug or performance issue
@planning — Break a spec into tasks
@implementation — Execute a plan
@code-review — Review code (read-only, 18 areas)
@testing — Write comprehensive tests
@documentation — Generate project docs
```

### Via CLI flag
```bash
claude --agent dev-pipeline:brainstorm
claude --agent dev-pipeline:code-review
claude --agent dev-pipeline:testing
```

### Code Review
One `code-review` agent reviews the change and writes one document, `review.md`. Each
finding says what is wrong, how to fix it and how to verify the fix, so the implementation
agent works from the same file. Everything the reviewer needs first (scope, risk tier, check
results, full diff) comes from one command, `devpipe review-pack`.

### Turn Limits and Checkpoints
Each agent has a turn limit (`maxTurns`). When an agent reaches it, the orchestrator
continues the same agent without asking you. Implementation also hands over to a fresh agent
after every 6 tasks, because a long context makes every turn slower and more expensive.

### Where the Time Goes
`devpipe stats` shows how long the phase agents work: runs, median minutes, turns and output
tokens, with one row per phase, effort and model. Ask Claude to run it. It reads the Claude
Code transcripts on your machine.

```
devpipe stats                      # this project
devpipe stats --all                # every project
devpipe stats --since 2026-12-28   # runs from this date on
```

### Isolated Agent Context
Each phase runs as an agent in its own context window with scoped tools — no cross-phase pollution. This is the only execution mode; the orchestrator invokes agents via the Task tool.

> **Claude Code only.** The pipeline is agent-first and needs the Task tool to
> invoke the phase agents. Environments without it (Claude.ai Projects uploads,
> plain claude.ai chat) cannot run the agents — install the plugin in Claude Code
> (CLI, desktop, or IDE extension) to use the pipeline.

---

## Skill Invocation Methods

### Trigger Phrases

The pipeline uses an **orchestrator-first** architecture. Most requests go through the `dev-pipeline` orchestrator skill, which detects intent and routes to the correct phase. Phases 4-6 also work as standalone triggers.

#### Orchestrator-Handled Triggers

| Intent                 | Example Phrases                                                            | Routes To                      |
|------------------------|----------------------------------------------------------------------------|--------------------------------|
| **Build something**    | "build me a...", "I want to build", "new feature", "new project"           | Brainstorm (1a)                |
| **Fix/debug/refactor** | "fix this bug", "debug this", "refactor", "performance issue", "tech debt" | Investigation (1b)             |
| **Continue pipeline**  | "next step", "continue", "go ahead"                                        | Next incomplete phase          |
| **Check status**       | "what's the status?", "where are we?"                                      | Pipeline state summary         |
| **Fix (review)**       | "fix the issues", "address the feedback"                                   | Implementation (fix mode)      |
| **Fix (tests)**        | "fix failing tests", "fix test failures"                                   | Implementation (test-fix mode) |

#### Direct Phase Triggers

| Phase                 | Direct Triggers                                      | Notes              |
|-----------------------|------------------------------------------------------|--------------------|
| **1a. Brainstorm**    | "brainstorm", "brainstorm phase", "let's brainstorm" | Explicit name only |
| **1b. Investigation** | "investigation phase", "investigate this"            | Explicit name only |
| **2. Planning**       | "planning phase", "create a plan"                    | Requires spec.md   |
| **3. Implementation** | "implementation phase", "execute the plan"           | Requires plan.md   |
| **4. Code Review**    | "review this code", "code review", "check my code"   | Works standalone   |
| **5. Testing**        | "write tests", "add tests", "testing phase"          | Works standalone   |
| **6. Documentation**  | "write docs", "generate docs", "documentation phase" | Works standalone   |

### How the Orchestrator Decides

The orchestrator applies these rules in order:

0. **Phase selection from natural language.** If the request includes phase exclusion/inclusion language ("skip review and docs", "just brainstorm and plan"), extract `selected_phases` without showing the menu. Phase names are normalized (e.g., "impl" → implementation, "cr" → code-review, "docs" → documentation).
1. **Pipeline state takes priority.** If `pipeline-state.json` exists with an active pipeline, check if the request relates to the current pipeline before starting a new one.
2. **Build-something intent → Brainstorm.** Keywords: "build", "create", "develop", "new feature", "new project", "add a feature", "I want to make".
3. **Fix-something intent → Investigation.** Keywords: "fix", "bug", "broken", "debug", "refactor", "slow", "performance", "tech debt", "optimize", "root cause".
4. **Explicit phase name → that phase directly.** "brainstorm" → Brainstorm, "investigate" → Investigation, "plan" → Planning, etc.
5. **Has artifacts → skip to appropriate phase.** User provides spec → Planning. User provides plan → Implementation. Code exists but no spec/plan → Code-Review, Testing, or Documentation as requested.

### Pipeline State Awareness

Skills automatically check `pipeline-state.json`:

```
"Continue from where we left off"
→ Claude reads pipeline-state.json and resumes

"What's the status?"
→ Claude shows current phase and completed work

"Skip to testing"
→ Claude jumps to Phase 5 but notes skipped phases
```

### Continuation Logic

When you say "next step", "continue", or "go ahead", the orchestrator reads `pipeline-state.json` and routes to the next action. If `selected_phases` is present, phases not in the list are skipped when resolving the next pending phase.

| Current State                                          | Next Action                                                                                             |
|--------------------------------------------------------|---------------------------------------------------------------------------------------------------------|
| No pipeline-state.json                                 | Show Phase Selection Menu, then ask: new project (brainstorm) or investigate existing code?             |
| brainstorm/investigation: completed, planning: pending | Start Planning                                                                                          |
| planning: completed, implementation: pending           | Start Implementation                                                                                    |
| implementation: completed, code-review: pending        | Start Code-Review                                                                                       |
| code-review: completed (approved), testing: pending    | Start Testing                                                                                           |
| code-review: blocked                                   | Start Implementation (fix mode — reads review.md)   — always, regardless of `selected_phases`           |
| testing: completed, documentation: pending             | Start Documentation                                                                                     |
| testing: blocked                                       | Start Implementation (test-fix mode — reads fix-test-plan.md) — always, regardless of `selected_phases` |
| documentation: completed                               | Pipeline complete — summarize and suggest new work                                                      |
| Any phase: in-progress                                 | Resume that phase                                                                                       |

**Note:** Fix loops (code-review blocked → implementation, testing blocked → implementation) always activate even if implementation wasn't in the selected phases — these are mandatory recovery loops.

---

## Common Workflows

### Phase Selection

When starting a new pipeline, Claude presents a phase selection menu:

```
Claude: "Which phases do you want to include?"
  [A] Full pipeline (all phases) — recommended
  [B] Quick build (brainstorm → planning → implementation)
  [C] Review & polish (code review → testing → documentation)
  [D] Custom — pick individual phases

You: "B"  →  Runs brainstorm, planning, implementation only
You: "D"  →  Claude asks which phases, e.g., "brainstorm, planning, testing"
```

You can also skip the menu entirely using natural language:

```
"Build me an API, skip review and docs"
→ selected_phases: [brainstorm, planning, implementation, testing]

"Just brainstorm and plan this"
→ selected_phases: [brainstorm, planning]

"Full pipeline"
→ selected_phases: all phases (menu skipped)
```

Phase names are flexible — "impl", "cr", "docs", "bs", "inv", "3", "4" all work.

### Workflow 1: Full Pipeline (New Project)

```bash
# In Claude Code or Claude.ai
You: "Build me a REST API for a blog with posts and comments"

Claude: [Invokes the brainstorm agent]
  → Asks questions about requirements
  → Proposes approaches
  → Generates spec.md + design doc
  → Creates pipeline-state.json

You: "Yes, proceed to planning"

Claude: [Invokes the planning agent]
  → Reads spec.md and design doc
  → Breaks into 12 tasks with dependencies
  → Generates plan.md + archives to docs/plans/

You: "Start implementing"

Claude: [Invokes the implementation agent]
  → Reviews plan critically
  → Detects tech stack
  → Executes tasks in batches (3 at a time)
  → Runs quality gates (tsc, build, lint, tests)
  → Verifies acceptance criteria

You: "Review the code"

Claude: [Invokes the code-review agent]
  → Reviews across 18 areas
  → Generates review.md (findings with fixes)
  → Either approves or blocks with fixes

You: "Write tests"

Claude: [Invokes the testing agent]
  → Writes unit, integration, e2e tests
  → Runs tests, fixes failures
  → If tests keep failing after 2 attempts, asks:
    "Skip failing tests or go back to implementation?"
  → Achieves >80% coverage
  → Generates test-report.md

You: "Generate docs"

Claude: [Invokes the documentation agent]
  → Generates README, API docs, architecture
  → Creates deployment guide
  → Adds JSDoc to exports
```

### Workflow 2: Jump to Specific Phase

```bash
# Review existing code
You: "Review my TypeScript API code"

Claude: [Invokes the code-review agent directly]
  → Reads all code
  → Reviews across 18 areas
  → Generates review.md

# Write tests for existing code
You: "Write comprehensive tests for src/api/"

Claude: [Invokes the testing agent directly]
  → Detects test runner
  → Writes tests
  → Runs and fixes them

# Generate docs for existing project
You: "Generate documentation for this codebase"

Claude: [Invokes the documentation agent directly]
  → Detects project type
  → Generates all docs from actual code
```

### Workflow 3: Iterate on a Phase

```bash
# After code review finds issues
Claude: "Code review blocked. Found 2 critical and 5 major issues."

You: "Fix them"

Claude: [Re-invokes the implementation agent]
  → Reads review.md
  → Fixes issues in order
  → Re-runs quality gates

You: "Re-review"

Claude: [Re-invokes the code-review agent for a re-review]
  → Reviews only changed code
  → Verifies fixes
  → Updates review.md
```

### Workflow 3b: Test Failure Recovery

```bash
# Tests keep failing after fix attempts
Claude: "3 tests are still failing after fix attempts.
  What would you like to do?"
  1. Go back to implementation
  2. Skip failing tests
  3. Keep trying

# Option 1: Go back to implementation
You: "Go back to implementation"

Claude: [Generates fix-test-plan.md]
  → Documents each failing test, root cause, and suggested fix
  → Sets testing status to "blocked" in pipeline-state.json
  → Hands off to implementation phase

Claude: [Re-invokes the implementation agent]
  → Reads fix-test-plan.md
  → Fixes the underlying code issues
  → Re-runs quality gates

You: "Re-run tests"

Claude: [Re-invokes the testing agent]
  → Re-runs all tests including previously failing ones
  → Generates updated test-report.md

# Option 2: Skip failing tests
You: "Skip them"

Claude: [Marks failing tests as .todo('reason')]
  → Documents skipped tests in test-report.md
  → Continues with coverage report
  → Proceeds to documentation
```

### Workflow 4: Pipeline State Management

```bash
# Check current status
You: "Where are we in the pipeline?"

Claude: "Currently in implementation phase. Completed:
  ✓ Brainstorm (spec.md, design doc)
  ✓ Planning (plan.md + docs/plans/, 15 tasks)
  ⏳ Implementation (9/15 tasks complete)
  ⏸ Code Review (pending)
  ⏸ Testing (pending)
  ⏸ Documentation (pending)"

# Resume after interruption
You: "Continue"

Claude: [Reads pipeline-state.json]
  → Resumes at Task 10 in implementation
  → Picks up where it left off

# Reset and start over
You: "Start over from scratch"

Claude: [Resets pipeline-state.json]
  → Begins at Phase 1 (brainstorm)
```

---

## Advanced Usage

### Customize Phase Behavior

You can override defaults by being explicit:

```bash
# Change coverage target
"Write tests with >90% coverage target"

# Use specific test framework
"Write tests using Jest instead of Vitest"

# Skip quality gates (not recommended)
"Implement without running linters"

# Change batch size
"Implement 5 tasks per batch instead of 3"
```

### Access Reference Materials

Agents load the references they need on demand, but you can request them explicitly:

```bash
"Show me the JS/TS best practices reference"
→ Reads references/implementation/js-ts-best-practices.md

"What are the code review checklists?"
→ Reads references/code-review/review-checklists.md

"Show database patterns for PostgreSQL"
→ Reads references/implementation/databases-sql-core.md

"Show me Express/Fastify patterns"
→ Reads references/implementation/frameworks-web.md

"Show me React patterns"
→ Reads references/implementation/frameworks-frontend.md

"Show me Vitest and test patterns"
→ Reads references/testing/test-patterns.md
```

### Parallel Phase Execution (Advanced)

Normally phases run sequentially because later phases depend on earlier ones (testing
uses code-review findings, documentation uses test reports). However, for existing
projects where phases are independent, you can request parallel execution:

```bash
"Review the code AND write tests in parallel"
→ Claude spawns two agents:
   - Agent 1: code-review agent
   - Agent 2: testing agent
```

> **Caveat**: Only parallelize phases that don't depend on each other's output.
> For example, testing and documentation can run in parallel on existing code,
> but code-review should complete before testing in a fresh pipeline (since
> test failures may stem from review findings).

---

## Pipeline State File

The pipeline creates `pipeline-state.json` at your project root:

```json
{
  "project_name": "blog-api",
  "created_at": "2026-02-13T10:30:00Z",
  "selected_phases": ["brainstorm", "planning", "implementation", "code-review", "testing", "documentation"],
  "current_phase": "implementation",
  "phases": {
    "brainstorm": {
      "status": "completed",
      "completed_at": "2026-02-13T10:45:00Z",
      "outputs": ["spec.md", "docs/plans/2026-02-13-blog-api-design.md"]
    },
    "planning": {
      "status": "completed",
      "completed_at": "2026-02-13T11:00:00Z",
      "outputs": ["plan.md", "docs/plans/2026-02-13-blog-api-plan.md"],
      "task_count": 15,
      "phase_count": 4
    },
    "implementation": {
      "status": "in-progress",
      "started_at": "2026-02-13T11:05:00Z",
      "completed_tasks": [1, 2, 3, 4, 5, 6, 7, 8, 9],
      "current_task": 10,
      "tech_stack": {
        "runtime": "Node.js 20",
        "language": "TypeScript 5.3",
        "framework": "Express",
        "database": "PostgreSQL",
        "orm": "Prisma"
      }
    },
    "code-review": { "status": "pending" },
    "testing": { "status": "pending" },
    "documentation": { "status": "pending" }
  }
}
```

This file helps Claude:
- Remember progress across sessions
- Resume from interruptions
- Skip completed and deselected phases
- Track outputs, decisions, and which phases were selected

---

## Tips for Best Results

1. **Trust the Process**: Let each phase complete before moving to the next
2. **Review Incrementally**: During brainstorm and planning, validate in small chunks
3. **Use Phase Selection**: Choose "Quick build" for prototypes or "Full pipeline" for production code — don't manually skip phases
4. **Use Quality Gates**: Implementation runs types + related tests after each batch and the full gate (build, lint, all tests, `npm audit` if dependencies changed) once at the end — it keeps going between batches and only pauses when a check keeps failing or the plan must change
5. **Fix Review Issues**: Don't proceed to testing until code review approves
6. **Handle Test Failures**: If tests keep failing, choose "go back to implementation" to fix root causes rather than skipping
7. **Be Specific**: The more context you provide, the better the results
8. **Read the Outputs**: Check spec.md, plan.md, review.md - they guide the next phase

---

## Troubleshooting

### "Skill not found"
- **Claude Code**:
  - Run `/plugin list` to verify installation
  - If not listed, reinstall with `/plugin marketplace add git@github.com:ykondrat/dev-pipeline.git` then `/plugin install dev-pipeline@dev-pipeline`
  - Restart Claude Code after installation
- **Claude.ai**: Re-upload the skills folder to your project knowledge

### "Missing spec.md"
- You jumped to planning without brainstorming
- Either provide your own spec.md or run brainstorm first

### "Quality gates failing"
- This is intentional - fix the issues before proceeding
- Don't ask Claude to skip quality gates

### "Pipeline state out of sync"
- Delete `pipeline-state.json` and start fresh
- Or manually edit it to set the correct phase

---

## Examples

### Example 1: E-commerce API
```
You: "Build an e-commerce API with products, cart, and checkout"

[Full pipeline runs]
├─ Brainstorm: Explores payment methods, inventory, user auth
├─ Planning: 23 tasks across 5 phases → plan.md + docs/plans/
├─ Implementation: Builds API with Stripe integration
├─ Code Review: Finds 1 critical security issue, 3 major issues
├─ Implementation (fixes): Resolves all issues
├─ Code Review: Approves
├─ Testing: 127 tests, 94% coverage
└─ Documentation: README, API docs, deployment guide

Output: Production-ready e-commerce API in ~2 hours
```

### Example 2: React Component Library
```
You: "I want to build a React component library with design tokens"

[Brainstorm only]
Claude: Asks about:
  - Target frameworks (React, Vue, Svelte?)
  - Build system (Rollup, Vite, tsup?)
  - Documentation (Storybook?)
  - Theming approach

→ Generates spec.md with decisions
```

### Example 3: Code Review for PR
```
You: "Review this PR using the code-review agent"

[Code review only]
Claude:
  - Reviews all changed files
  - Checks against 18 areas
  - Generates review.md with findings
  - Categorizes by severity
  - Provides fix suggestions

Output: Comprehensive review report in ~5 minutes
```

---

## Pipeline State Schema

`pipeline-state.json` is the single source of truth for pipeline progress. Every agent and orchestrator updates it, and every update must validate against [`pipeline-state.schema.json`](pipeline-state.schema.json) (JSON Schema draft-07).

Key invariants enforced by the schema:

- `brainstorm` and `investigation` are mutually exclusive — never both keys in `phases`.
- `version`, `created_at`, `project_name`, `current_phase`, `phases` are required.
- Code-review verdict → status mapping: `🛑 Block` / `⚠️ Request Changes` → `blocked`; `✅ Approve` / `✅ Approve+` → `completed`.
- Testing may not be `completed` while `test_counts.failing > 0` (agent rule — not schema-enforced, but checked by the agent and orchestrator).

You can validate a state file locally with any JSON Schema draft-07 validator, e.g.:

```bash
npx ajv validate -s pipeline-state.schema.json -d pipeline-state.json
```

---

## Next Steps

- Read [CLAUDE.md](CLAUDE.md) for repository-specific guidance
- Check [examples/](examples/) for example artifacts: pipeline state, plan, review, fix plans, test report
- Review the orchestrator `skills/SKILL.md` and the phase agent files under `agents/`
- Read reference materials in `references/` (shared library, deduplicated)
- See [`FRONTMATTER.md`](FRONTMATTER.md) for what each agent YAML field does

---

**Ready to start?** Just say: `"Let's build something with dev-pipeline"` — or run `/start` if you prefer the explicit command flow.
