# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Follow every step (read first)

**Follow every step — no skipping.** When running any skill or agent in this project, execute **all** of its described steps in the written order. Never skip, merge, or abbreviate a step because it "looks unnecessary" or the task "seems simple." A skipped step is a defect; if a step genuinely does not apply, state that and why — do not drop it silently. (The orchestrator and each phase agent carry this same block at the top of their own files, because subagents run in isolated context windows and do not inherit this `CLAUDE.md`.)

## Project Overview

This is mainly a collection of Claude AI **agents and skills** (structured markdown instruction files) that guide Claude through a 6-phase JS/TS development lifecycle. It also ships **zero-dependency Node scripts** (`scripts/`, `bin/devpipe`) that do the deterministic work — state validation, quality gates, routing, summaries — and **plugin hooks** (`hooks/hooks.json`). There are no npm dependencies and no build step.

```
Brainstorm/Investigation → Planning → Implementation → Code Review → Testing → Documentation
```

**Architecture:** Each phase is an independent **agent** running in its own context window with scoped tools and model selection. A single orchestrator skill (`dev-pipeline`) manages routing, state, and handoffs, invoking the phase agents via the Agent tool (formerly Task). Agents can't talk to the user: they end each turn with a `STATUS: DONE | NEEDS_INPUT | BLOCKED` block, and the orchestrator asks the user and resumes the same agent with SendMessage.

## Repository Structure

This repo is a **flat single-plugin layout**: the repo root *is* the plugin. It's still installable via `/plugin marketplace add` because both `.claude-plugin/marketplace.json` and `.claude-plugin/plugin.json` sit at the root, and the marketplace entry points at `"."` as its source.

- `.claude-plugin/marketplace.json` — **Marketplace catalog** (`owner`, `plugins` with `source: "."`). Validated by Claude Code on `/plugin marketplace add`.
- `.claude-plugin/plugin.json` — **Plugin manifest** (`name`, `version`, `description`, `author`). Agents, skills, and commands are auto-discovered from their sibling directories.
- **`agents/`** — **Independent phase agents** (v3.0). Each agent runs in its own context window with scoped tools:
  - `brainstorm.md` — Opus, full tools + web research, blue
  - `investigation.md` — Opus, no Edit (investigate-only), purple
  - `planning.md` — Sonnet, Read/Write/Edit/Bash, green
  - `implementation.md` — Sonnet, full tools, maxTurns 150, checkpoint after 6 tasks, orange
  - `code-review.md` — Opus, no Edit (read-only review), red
  - `testing.md` — Sonnet, full tools, maxTurns 80, yellow
  - `documentation.md` — Sonnet, Read/Write/Edit/Bash, cyan
  - **Only phase agents may live in `agents/`** — every `.md` there is loaded as an agent (a doc there becomes a phantom agent; `validate-plugin.js` checks this).
- `FRONTMATTER.md` (repo root) — what each agent frontmatter field does and how Claude Code applies it.
- **`references/`** — **Shared reference library**. Loaded on demand by the phase agents via the Read tool. All reference content lives here, deduplicated:
  - `references/brainstorm/creativity-techniques.md`
  - `references/investigation/investigation-patterns.md`
  - `references/implementation/` — 21 files (design principles, clean code, js-ts index, typescript, standards, error-handling, code-style, data-structures, gof-patterns, js language & performance, nodejs, security, SQL / NoSQL / Redis databases, web and frontend frameworks)
  - `references/code-review/` — 4 files: `review-checklists.md`, `reviewer-guidelines.md` (senior-reviewer method: calibration, read-only git-range, verdict), `review-reception.md` (handling feedback on a review — verify, push back, no performative agreement), `requesting-review.md`
  - `references/testing/` — 3 files: `test-patterns.md`, `test-driven-development.md` (strict TDD methodology — loaded by implementation when `tdd` mode is on), `testing-anti-patterns.md`
  - `references/documentation/doc-templates.md`
- **`commands/`** — **Slash commands** — `/start`, `/quick`, `/continue`, `/status`, `/review`, `/reset`. Each is a markdown file with YAML frontmatter defining the command.
- **`bin/devpipe`** — on the Bash tool's PATH when the plugin is installed; runs `scripts/devpipe.js`. Subcommands (compact JSON unless noted): `state validate|get|set|merge|init` (schema-validated state writes — agents never hand-edit the state), `next` (next action incl. fix-loop cap), `preflight` (all preflight checks with codes like `NO_AGENTS`, `GRAPH_UNRECORDED`), `stack`, `gate fast|final [--record <phase>]` (quality gate, prints only failure lines), `plan list|task|next-batch`, `review-scope` (base + changed files incl. uncommitted), `review-pack` (scope + check results + full diff in one temp file for the reviewer), `coverage`, `doc-drift`, `stats` (a table: time, turns and tokens per phase, effort and model, from the local Claude Code transcripts). Code in `scripts/lib/cmd/*.js`.
- **`hooks/hooks.json`** — plugin hooks: `SubagentStop` → `summary.js --hook` (shows each finished phase's summary to the user as a system message); `PreToolUse` Bash → `git-guard.js` (blocks `git add/commit/stash/checkout/…` inside pipeline agents — the pipeline never commits).
- **`scripts/`** — **Zero-dependency Node helper CLIs** (run via `node scripts/<x>.js`):
  - `select-phases.js` — phase picker. Non-interactive: `--preset a|b|c|d`, `--phases …`, `--entry brainstorm|investigation|none`; rejects brainstorm + investigation together.
  - `summary.js` — **work-summary** renderer: reads `pipeline-state.json` (+ parses the phase's artifact files) and prints a per-phase summary with a pipeline-progress footer. Runs from the `SubagentStop` hook (`--hook`), from `/status` (`--all`), and as the orchestrator's paste-in fallback. Flags: `--all`, `--cwd`, `--state <file>`, `--hook`, `--color=auto|always|never`, `--ascii`, `--no-artifacts`. Exit 1 = no state, 2 = unknown phase.
  - `devpipe.js` — the `devpipe` CLI (see `bin/devpipe`).
  - `git-guard.js` — the PreToolUse git hook.
  - `validate-plugin.js` — repo checks: script syntax, agent frontmatter, roster vs frontmatter, every referenced path exists, examples vs schema, version consistency, hooks config. Run before every commit; CI runs it (`.github/workflows/validate.yml`).
  - `ensure-graphify.js` — **Graphify bootstrap** for the `code-graph` skill. Detects `graphify --version`; if missing, probes `uv`/`python3`/`pipx`, picks a method (prefers installing `uv` → `uv tool install graphifyy`), prints the plan and installs on confirmation. User-space only (no sudo). Flags: `--check` (detect only), `--dry-run`, `--yes`, `--method=uv|pipx|pip`, `--json`, `--color`.
  - `ensure-context7.js` — **Context7 MCP bootstrap** (used by the orchestrator Preflight). Detects context7 via `claude mcp list`; if missing, adds it with `claude mcp add --scope user context7 -- npx -y @upstash/context7-mcp` (http fallback; optional `--api-key`), on confirmation. Flags: `--check`, `--dry-run`, `--yes`, `--scope`, `--transport`, `--api-key`, `--json`, `--color`. Newly-added MCP servers load after Claude reconnects.
  - `lib/` — shared modules: `render.js` (colors/badges/bars/header/footer + `PHASE_META` source of truth), `state.js` (locate/load state; stops at the git root), `artifacts.js` (defensive markdown parsers), `schema-validate.js` (draft-07 subset validator), `cli-util.js`, `cmd/*.js` (devpipe subcommands), `phases/*.js` (7 per-phase renderers).
- **`evals/`** — `claude plugin eval` suite for the orchestrator's decisions (short-path offer, bug → investigation, unrecorded graph, review finds a planted bug). See `evals/README.md`. Run it before and after any prompt shortening.
- **`pipeline-state.schema.json`** — **Canonical JSON Schema (draft-07)** for `pipeline-state.json`. Every phase agent validates its state updates against this schema. Documents the verdict → status mapping.
- **`skills/`** — Two skills:
  - `skills/SKILL.md` — **Agent orchestrator** (`dev-pipeline`). Invokes the 7 phase agents via the Task tool, relays questions, continues agents that hit their turn limit, and manages schema-validated `pipeline-state.json`. Requires the plugin installed with agents available via the Task tool; if they are not, it stops and reports the limitation rather than running phases inline.
  - `skills/code-graph/SKILL.md` — **`code-graph`** (standalone). Builds and queries a codebase knowledge graph with [Graphify](https://github.com/Graphify-Labs/graphify) (a local Python CLI, `graphifyy` on PyPI). Preflight ensures the Graphify CLI is installed — running `scripts/ensure-graphify.js` to install it if missing — then builds the graph and answers questions via `graphify query/explain/path`. Independent of the pipeline; named `code-graph` (not `graphify`) to avoid colliding with Graphify's own bundled `/graphify` skill.
- `examples/` — Example artifacts: `pipeline-state.example.json`, `pipeline-state-investigation.example.json`, `plan.example.md`, `review.example.md`, `fix-test-plan.example.md`, `test-report.example.md`.
- `TESTING.md` — **Testing guide**: test prompts per agent, output quality criteria, regression markers.

## Build / Test / Lint

No build step and no npm dependencies. The checks:

```bash
node scripts/validate-plugin.js          # structure, paths, schema, versions — must pass
node --test tests/*.test.js              # devpipe CLI and git-guard behaviour — must pass
claude plugin validate . --strict        # Claude Code's own plugin validator
claude plugin eval . --scaffold --allow-tools Bash Write Edit --runs 1 --max-cost-usd 5 --no-publish   # behaviour evals (paid model calls)
```

"Testing" an agent also means running it in a real Claude conversation and checking it
follows the instructions — see `TESTING.md`.

## File Formats

**Agent files** (`agents/*.md`) use:
1. YAML frontmatter (`name`, `description`, `model`, `tools`, `disallowedTools`, `color`, plus optional `effort`, `maxTurns`, `memory` — all honored by Claude Code). See `FRONTMATTER.md`.
2. Markdown body as the agent's system prompt
3. Process steps, reference loading instructions, operational guardrails (git safety + idempotency), self-verification gates

**Skill file** (`skills/SKILL.md`, the orchestrator) uses:
1. YAML frontmatter (`name`, `description`, optional `metadata`)
2. Markdown with clear hierarchical sections
3. Code examples in fenced blocks with language tags
4. Tables for severity guidance and pattern catalogs

**Slash command files** (`commands/*.md`) use:
1. YAML frontmatter (`description`, `argument-hint`, `allowed-tools`)
2. Markdown body used as the prompt body when the command is invoked
3. `$ARGUMENTS` placeholder for user-supplied input

**State schema** (`pipeline-state.schema.json`) is JSON Schema draft-07 — every agent and the orchestrator must produce state that validates against it.

## Key Conventions

- **Agents run in isolated context** — each phase agent has its own context window, scoped tools, and model
- **One reviewer, one document** — a single code-review agent writes `review.md`; its structure is defined only by `examples/review.example.md`
- **Turn limits and checkpoints** — a turn-limit cutoff is never DONE: the orchestrator resumes the same agent. Implementation ends with `STATUS: CHECKPOINT` after 6 tasks and a fresh agent resumes
- **Quick path** — `/quick` runs one implementation agent in `Mode: quick`: no state, no artifacts, no review. `summary.js --hook` and `devpipe stats` recognise it by that prompt line (`scripts/lib/transcript.js`)
- **Batched calls** — agents put independent tool calls in one turn (guardrails §7)
- **Shared reference library** — `references/` directory at plugin root, loaded on demand by agents via Read/Glob
- **Artifact chaining** — each phase produces files the next reads (spec.md → plan.md → code → review.md → test-report.md → docs)
- **Fix input** — fix mode reads the findings in `review.md`; testing produces `fix-test-plan.md`
- **Failure recovery loops** — code review/testing can block → implementation → re-review/re-test
- **Pipeline state** tracked in `pipeline-state.json` (v3.0 adds `version`, `orchestration_mode`; later: `code_graph`, `tdd`)
- **TDD opt-in** — the orchestrator asks "use strict TDD?" before the implementation phase and stores `tdd` (boolean) in state. When true, the implementation agent follows `references/testing/test-driven-development.md` test-first for all production-logic tasks, overriding the plan's per-task test modes.
- **Review severity levels**: 🔴 Critical, 🟡 Major, 🔵 Minor, ⚪ Nitpick
- **Self-verification gates** — every agent verifies its own output before completing; "checks pass" is only claimed with a recorded `gate_results` entry (`devpipe gate … --record`)
- **Never commit** — no agent stages or commits; changes stay unstaged for the user (enforced by `git-guard.js`)
- **Agent ↔ user relay** — agents end turns with a STATUS block; the orchestrator asks the user and resumes the agent
- **State only via `devpipe state`** — validated writes; never hand-edited
- **Plain prose for agents** — in `agents/`, `skills/`, `commands/` and `references/` (except `references/documentation/doc-templates.md`) instruction text has no markdown emphasis: no `**`, `*`, inline backticks or `>` quotes; use CAPS for the few words that need weight. Keep headings, lists, tables, YAML frontmatter and fenced code blocks (code examples, output templates, the ```` ```json findings ```` block). Output templates and `examples/` keep their formatting because they shape user-facing files. Parsers (`devpipe plan`, `artifacts.js`) accept plan lines with or without bold.
- **Per-agent improvements** — brainstorm: constraint exploration, multi-perspective; investigation: git bisect, hypothesis matrix; planning: task DAG, solvability; implementation: incremental execution, scaffolding-first; code-review: confidence scoring, trajectory analysis; testing: mutation testing, property-based; documentation: ADR automation, living docs

## Editing Agents

When modifying agents, preserve:
- The YAML frontmatter — authoritative fields (`name`, `description`, `model`, `tools`, `disallowedTools`, `color`) must be present and correct
- Tool scoping (code-review has no Edit, investigation has no Edit)
- Operational guardrails section (git safety + resume/idempotency)
- The self-verification gate at the end
- Reference loading instructions (Glob pattern + Read)
- Governance rule 2 (the STATUS block) and the never-commit git rules
- Artifact production and `pipeline-state.json` updates through `devpipe state` (validated against `pipeline-state.schema.json`)
- Run `node scripts/validate-plugin.js` after editing

## Editing the Orchestrator Skill

`skills/SKILL.md` (`dev-pipeline`) is the single orchestrator skill. When modifying it, preserve:
- The YAML frontmatter format (`name`, `description`, `metadata`)
- The agent-first preflight (it requires the Task tool + phase agents and stops if they're unavailable)
- Agent-tool invocation with full context passed in each agent prompt, and the NEEDS_INPUT relay (ask → resume the same agent)
- Single-reviewer code review (one agent, one `review.md`) and the turn-limit / CHECKPOINT rules
- The artifact chaining between phases
- Severity emoji conventions
- The "suggest next phase, wait for confirmation" interaction pattern
- Schema-validated `pipeline-state.json` updates

**After modifying an agent or the orchestrator, consult `TESTING.md`.**

## Editing Slash Commands

- Slash commands live in `commands/*.md`. Filename (minus `.md`) is the command name.
- Keep the `allowed-tools` list conservative — do not grant tools the command doesn't actually need.
- `$ARGUMENTS` interpolates user input; treat it as untrusted.
- Destructive commands (e.g., `/reset`) must confirm via `AskUserQuestion` unless the user supplies the literal `confirm` token.

## Adding New Content

- **New agents** go in `agents/` with full frontmatter (see `FRONTMATTER.md`)
- **New reference materials** go in `references/{phase}/`
- **New review checklist areas** go in `references/code-review/review-checklists.md`
- **The orchestrator skill (`skills/SKILL.md`) must be updated** when you add/remove phases or change agent names
- **The JSON schema must be updated** if you add new per-phase state fields — every agent's state update is validated against it