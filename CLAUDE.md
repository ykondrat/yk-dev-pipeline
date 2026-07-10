# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Operating Manual — governs every response (read first)

**Every response produced in this project — by the main model, by any skill in `skills/`, and by every phase agent in `agents/` — is governed by the [`OPERATING_MANUAL.md`](OPERATING_MANUAL.md) at the repo root.** It is the working method (read the request beneath the words; break work into checkable pieces; re-derive every number/claim; label guesses inline; attack your own conclusion; answer-first structure; pre-send self-test), not a checklist to satisfy. When one of its rules conflicts with a request's phrasing, the rule that protects correctness wins — and you say so in one line.

**Follow every step — no skipping.** When running any skill or agent in this project, execute **all** of its described steps in the written order. Never skip, merge, or abbreviate a step because it "looks unnecessary" or the task "seems simple." A skipped step is a defect; if a step genuinely does not apply, state that and why — do not drop it silently. (The orchestrator and each phase agent carry this same block at the top of their own files, because subagents run in isolated context windows and do not inherit this `CLAUDE.md`.)

## Project Overview

This is **not a traditional software project** — it contains no executable code, no dependencies, and no build system. It is a collection of Claude AI **agents and skills** (structured markdown instruction files) that guide Claude through a 6-phase JS/TS development lifecycle:

```
Brainstorm/Investigation → Planning → Implementation → Code Review → Testing → Documentation
```

**Architecture:** Each phase is an independent **agent** running in its own context window with scoped tools and model selection. A single orchestrator skill (`dev-pipeline`) manages routing, state, and handoffs, invoking the phase agents via the Task tool.

## Repository Structure

This repo is a **flat single-plugin layout**: the repo root *is* the plugin. It's still installable via `/plugin marketplace add` because both `.claude-plugin/marketplace.json` and `.claude-plugin/plugin.json` sit at the root, and the marketplace entry points at `"."` as its source.

- `.claude-plugin/marketplace.json` — **Marketplace catalog** (`owner`, `plugins` with `source: "."`). Validated by Claude Code on `/plugin marketplace add`.
- `.claude-plugin/plugin.json` — **Plugin manifest** (`name`, `version`, `description`, `author`). Agents, skills, and commands are auto-discovered from their sibling directories.
- **`agents/`** — **Independent phase agents** (v3.0). Each agent runs in its own context window with scoped tools:
  - `brainstorm.md` — Opus, full tools + web research, blue
  - `investigation.md` — Opus, no Edit (investigate-only), purple
  - `planning.md` — Sonnet, Read/Write/Edit, green
  - `implementation.md` — Opus, full tools, maxTurns 100, orange
  - `code-review.md` — Opus, no Edit (read-only review), red
  - `testing.md` — Sonnet, full tools, maxTurns 80, yellow
  - `documentation.md` — Sonnet, Read/Write/Edit, cyan
  - `FRONTMATTER.md` — single source of truth for which frontmatter fields are authoritative vs advisory
- **`references/`** — **Shared reference library**. Loaded on demand by the phase agents via the Read tool. All reference content lives here, deduplicated:
  - `references/brainstorm/creativity-techniques.md`
  - `references/investigation/investigation-patterns.md`
  - `references/implementation/` — 13 files (clean-code, js-ts, standards, error-handling, code-style, data-structures, gof-patterns, security, databases, frameworks)
  - `references/code-review/` — 4 files: `review-checklists.md`, `reviewer-guidelines.md` (senior-reviewer method: calibration, read-only git-range, verdict), `review-reception.md` (handling feedback on a review — verify, push back, no performative agreement), `requesting-review.md`
  - `references/testing/` — 3 files: `test-patterns.md`, `test-driven-development.md` (strict TDD methodology — loaded by implementation when `tdd` mode is on), `testing-anti-patterns.md`
  - `references/documentation/doc-templates.md`
- **`commands/`** — **Slash commands** — `/start`, `/continue`, `/status`, `/review`, `/reset`. Each is a markdown file with YAML frontmatter defining the command.
- **`scripts/`** — **Zero-dependency Node helper CLIs** (run via `node scripts/<x>.js`):
  - `select-phases.js` — interactive colored phase picker (used by `/start` + the orchestrator).
  - `summary.js` — pretty, colored, emoji **work-summary** renderer: `node scripts/summary.js <phase>` reads `pipeline-state.json` (+ parses the phase's artifact files) and prints a per-phase summary with a pipeline-progress footer. Each phase agent runs it at handoff. Flags: `--all`, `--cwd`, `--color=auto|always|never`, `--ascii`, `--no-artifacts`.
  - `ensure-graphify.js` — **Graphify bootstrap** for the `code-graph` skill. Detects `graphify --version`; if missing, probes `uv`/`python3`/`pipx`, picks a method (prefers installing `uv` → `uv tool install graphifyy`), prints the plan and installs on confirmation. User-space only (no sudo). Flags: `--check` (detect only), `--dry-run`, `--yes`, `--method=uv|pipx|pip`, `--json`, `--color`.
  - `ensure-context7.js` — **Context7 MCP bootstrap** (used by the orchestrator Preflight). Detects context7 via `claude mcp list`; if missing, adds it with `claude mcp add --scope user context7 -- npx -y @upstash/context7-mcp` (http fallback; optional `--api-key`), on confirmation. Flags: `--check`, `--dry-run`, `--yes`, `--scope`, `--transport`, `--api-key`, `--json`, `--color`. Newly-added MCP servers load after Claude reconnects.
  - `lib/` — shared modules: `render.js` (colors/badges/bars/header/footer + `PHASE_META` source of truth), `state.js` (locate/load state), `artifacts.js` (defensive markdown parsers), `phases/*.js` (7 per-phase renderers).
- **`pipeline-state.schema.json`** — **Canonical JSON Schema (draft-07)** for `pipeline-state.json`. Every phase agent validates its state updates against this schema. Documents the verdict → status mapping.
- **`skills/`** — Two skills:
  - `skills/SKILL.md` — **Agent orchestrator** (`dev-pipeline`). Invokes the 7 phase agents via the Task tool, coordinates parallel code review, and manages schema-validated `pipeline-state.json`. Requires the plugin installed with agents available via the Task tool; if they are not, it stops and reports the limitation rather than running phases inline.
  - `skills/code-graph/SKILL.md` — **`code-graph`** (standalone). Builds and queries a codebase knowledge graph with [Graphify](https://github.com/Graphify-Labs/graphify) (a local Python CLI, `graphifyy` on PyPI). Preflight ensures the Graphify CLI is installed — running `scripts/ensure-graphify.js` to install it if missing — then builds the graph and answers questions via `graphify query/explain/path`. Independent of the pipeline; named `code-graph` (not `graphify`) to avoid colliding with Graphify's own bundled `/graphify` skill.
- `examples/` — Example artifacts: `pipeline-state.example.json`, `pipeline-state-investigation.example.json`, `plan.example.md`, `review.example.md`, `fix-plan.example.md`, `fix-test-plan.example.md`, `test-report.example.md`.
- `TESTING.md` — **Testing guide**: test prompts per agent, output quality criteria, regression markers.

## No Build/Test/Lint Commands

There are no package.json, build tools, or test runners. "Testing" an agent means running
it in a real Claude conversation and verifying Claude follows the instructions correctly.
See `TESTING.md` for the full testing guide.

## File Formats

**Agent files** (`agents/*.md`) use:
1. YAML frontmatter (`name`, `description`, `model`, `tools`, `disallowedTools`, `color`, plus advisory `effort`, `maxTurns`, `memory`). See `agents/FRONTMATTER.md` for which are authoritative vs advisory.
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
- **Parallel code review** — orchestrator invokes 3 code-review agents simultaneously (security, quality, compliance)
- **Shared reference library** — `references/` directory at plugin root, loaded on demand by agents via Read/Glob
- **Artifact chaining** — each phase produces files the next reads (spec.md → plan.md → code → review.md → test-report.md → docs)
- **Fix plan files** — code review produces `fix-plan.md`, testing produces `fix-test-plan.md`
- **Failure recovery loops** — code review/testing can block → implementation → re-review/re-test
- **Pipeline state** tracked in `pipeline-state.json` (v3.0 adds `version`, `orchestration_mode`, `agent_results`; later: `code_graph`, `tdd`)
- **TDD opt-in** — the orchestrator asks "use strict TDD?" before the implementation phase and stores `tdd` (boolean) in state. When true, the implementation agent follows `references/testing/test-driven-development.md` test-first for all production-logic tasks, overriding the plan's per-task test modes.
- **Review severity levels**: 🔴 Critical, 🟡 Major, 🔵 Minor, ⚪ Nitpick
- **Self-verification gates** — every agent verifies its own output before completing
- **Per-agent improvements** — brainstorm: constraint exploration, multi-perspective; investigation: git bisect, hypothesis matrix; planning: task DAG, solvability; implementation: incremental execution, scaffolding-first; code-review: confidence scoring, trajectory analysis; testing: mutation testing, property-based; documentation: ADR automation, living docs

## Editing Agents

When modifying agents, preserve:
- The YAML frontmatter — authoritative fields (`name`, `description`, `model`, `tools`, `disallowedTools`, `color`) must be present and correct
- Tool scoping (code-review has no Edit, investigation has no Edit)
- Operational guardrails section (git safety + resume/idempotency)
- The self-verification gate at the end
- Reference loading instructions (Glob pattern + Read)
- Artifact production and `pipeline-state.json` updates that validate against `pipeline-state.schema.json`

## Editing the Orchestrator Skill

`skills/SKILL.md` (`dev-pipeline`) is the single orchestrator skill. When modifying it, preserve:
- The YAML frontmatter format (`name`, `description`, `metadata`)
- The agent-first preflight (it requires the Task tool + phase agents and stops if they're unavailable)
- Task-tool invocation with full context passed in each agent prompt
- Parallel code review (3 `code-review` agents, then dedup + merge)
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

- **New agents** go in `agents/` with full frontmatter (see `agents/FRONTMATTER.md`)
- **New reference materials** go in `references/{phase}/`
- **New review checklist areas** go in `references/code-review/review-checklists.md`
- **The orchestrator skill (`skills/SKILL.md`) must be updated** when you add/remove phases or change agent names
- **The JSON schema must be updated** if you add new per-phase state fields — every agent's state update is validated against it