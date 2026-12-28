# 🏗️ Dev Pipeline for Claude — v3.4.0 (Agent-First + Slash Commands + Schema)

A comprehensive 6-phase development pipeline that turns Claude into a senior engineering team. From idea to production-ready, tested, documented code — using **independent agents** with isolated context, scoped tools, and per-phase model selection.

```
Brainstorm/Investigation → Planning → Implementation → Code Review → Testing → Documentation
```

## What Is This?

A collection of **Claude Code agents, skills, and slash commands** (structured markdown files with YAML frontmatter) that guide Claude through a complete software development lifecycle for JavaScript/TypeScript projects. Each agent runs in its **own context window** with scoped tools, dedicated model, self-verification gates, and operational guardrails (git safety + resume idempotency).

**Think of it as a senior engineering team, where each team member has their own expertise and tools.**

## What's New in v3.1

- **One orchestrator skill** — `dev-pipeline` invokes the 7 phase agents via the Task tool and handles routing, state and handoffs
- **Six slash commands** — `/start`, `/quick`, `/continue`, `/status`, `/review`, `/reset`
- **Canonical JSON Schema** — `pipeline-state.schema.json` validates every state update. Explicit verdict → status mapping.
- **Operational guardrails** — Every agent has a git-safety + resume-safety section (no unauthorized commits, no clobbering artifacts, idempotent re-runs)
- **Deduplicated references** — Reference library lives in one place (`references/` at repo root); the phase agents load from this tree on demand
- **Frontmatter documentation** — `FRONTMATTER.md` documents what each agent YAML field does

## What v3.0 Established

- **Independent agents** — Each phase runs in its own context window (no cross-phase pollution)
- **Scoped tools** — Code review is read-only, investigation can't edit source
- **Per-phase models** — Opus for complex phases (brainstorm, investigation, review), Sonnet for structured phases (planning, implementation, testing, documentation)
- **Code review in one document** — one reviewer writes `review.md`: findings, fixes and how to verify them
- **Self-verification gates** — Every agent validates its output before completing
- **Research-backed improvements** — Mutation testing, property-based tests, hypothesis-evidence matrix, ADR automation

## Features

- 🎛️ **Phase Selection** — Full pipeline, quick build, review & polish, or custom selection
- 🧠 **Brainstorm** (opus, blue) — Requirements via questioning + constraint exploration, multi-perspective analysis, completeness scoring
- 🔎 **Investigation** (opus, purple) — Root cause analysis + git bisect, hypothesis-evidence matrix, evidence thresholds
- 📋 **Planning** (sonnet, green) — Task breakdown + DAG dependency analysis, solvability verification, error propagation
- ⚡ **Implementation** (sonnet, orange) — Strict incremental execution + scaffolding-first, per-task self-verification
- 🔍 **Code Review** (opus, red) — 18-area review in one document, confidence scoring, trajectory analysis, counterfactual analysis
- 🧪 **Testing** (sonnet, yellow) — Test generation + mutation testing, property-based tests, multi-metric quality assessment
- 📝 **Documentation** (sonnet, cyan) — Doc generation + ADR automation, living documentation, command verification

### Bonus: Reference Materials

- **JS/TS Best Practices** — TypeScript patterns, Node.js, modern JS, security, performance, design patterns, algorithms
- **Web Frameworks** — Express, Fastify, Hono, Next.js API routes — routing, middleware, error handling, project setup
- **Frontend Frameworks** — React, Next.js App Router, Vue 3 Composition API — components, hooks, state management, testing
- **SQL Databases** — PostgreSQL + MySQL with Prisma, Drizzle, and raw driver patterns
- **NoSQL Databases** — MongoDB + DynamoDB with Mongoose and AWS SDK patterns
- **Redis** — Caching, sessions, rate limiting, queues, pub/sub
- **Review Checklists** — Deep checklists for all 18 code review areas
- **Test Patterns** — Vitest reference, component testing, MSW mocking, factories, anti-patterns

## Installation

### Claude Code (CLI)

#### Plugin Marketplace

```bash
/plugin marketplace add https://github.com/ykondrat/yk-dev-pipeline.git
/plugin install dev-pipeline@dev-pipeline
```

After installation, restart Claude Code to apply changes.

**Verify installation:**
```bash
/plugin list
```

**Uninstall:**
```bash
/plugin uninstall dev-pipeline
```

> **Claude Code only.** The pipeline is agent-first: the `dev-pipeline`
> orchestrator invokes the 7 phase agents via the Task tool. Environments without
> the Task tool (Claude.ai Projects uploads, plain claude.ai chat) cannot run the
> agents, so install the plugin in Claude Code (CLI, desktop, or IDE extension) to
> use the pipeline.

## Quick Start

📖 **[Read the complete USAGE.md guide](USAGE.md)** for detailed instructions, workflows, and examples.

After installation, just say: **"Build me a REST API for a task management app"** — Claude will start the pipeline automatically. You can also specify which phases to run: **"Build me a REST API, skip review and docs"**.

## Pipeline Flow

```
┌──────────────┐
│ 1a Brainstorm│──┐
│  spec.md     │  │  ┌──────────┐     ┌────────────────┐
│  design doc  │  ├─▶│ Planning │────▶│ Implementation │
└──────────────┘  │  │          │     │                │◀────────┐
┌──────────────┐  │  │ plan.md  │     │  working code  │         |
│1b Investigate│──┘  │ archived │     │                │         |
│  spec.md     │     └──────────┘     └────────┬───────┘         |
│  inv. report │                               │                 |
└──────────────┘                               ▼                 |
┌──────────────┐     ┌────────────────┐     ┌────────────────┐   |
│Documentation │     │    Testing     │     │  Code Review   │   |
│              │     │                │     │                │   |
│ README, docs │◀─┐  │ test-report.md │◀─ ┐ │ review.md      │   |
│ API, deploy  │  │  │ fix-test-plan  │   │ │ (with fixes)   │   |
└──────────────┘  │  └───────┬────────┘   | └────────┬───────┘   |
                  │          │            |          ▼           |
                  │          │            |  ┌────────────────┐  |
                  │          │            └◀─│- if (blocked)+ │─▶┘
                  │          │               └────────────────┘  │
                  │          ▼                                   │
                  │  ┌────────────────┐                          │
                  └◀─│- if (failing)+ │─────────────────────────▶┘
                     └────────────────┘
```

Each phase agent:
- Reads the previous phase's output
- Follows its `agents/*.md` instructions
- Produces artifacts for the next phase
- Updates `pipeline-state.json` for tracking

## Phase Agents Reference

| Phase  | Agent                                      | What It Does                                           | Output                                                   |
|--------|--------------------------------------------|--------------------------------------------------------|----------------------------------------------------------|
| 1a     | [Brainstorm](agents/brainstorm.md)         | Requirements gathering, approach exploration           | `spec.md`, design doc                                    |
| 1b     | [Investigation](agents/investigation.md)   | Debugging, root cause analysis, refactoring assessment | `spec.md`, investigation report                          |
| 2      | [Planning](agents/planning.md)             | Task breakdown, dependency graph                       | `plan.md`, `docs/plans/*-plan.md`                        |
| 3      | [Implementation](agents/implementation.md) | Code writing with quality gates                        | Working code                                             |
| 4      | [Code Review](agents/code-review.md)       | 18-area strict review                                  | `review.md`                                              |
| 5      | [Testing](agents/testing.md)               | Comprehensive test generation                          | Tests, `test-report.md`, `fix-test-plan.md` (if blocked) |
| 6      | [Documentation](agents/documentation.md)   | Full project documentation                             | README, API docs, etc.                                   |

> **Routing note:** The `dev-pipeline` orchestrator handles all general requests and routes to the correct phase agent. Phases 1a-3 only trigger on explicit phase-name mentions; Phases 4-6 also work standalone.

## Slash Commands

Installing the plugin registers six slash commands (`/start`, `/quick`, `/continue`, `/status`, `/review`, `/reset`) for explicit pipeline control:

| Command                                                                             | What it does                                                          |
|-------------------------------------------------------------------------------------|-----------------------------------------------------------------------|
| `/start <description>`                                                              | Kick off a fresh pipeline run with phase selection                    |
| `/quick <small change>`                                                             | One small change: one agent, one check, no plan or review             |
| `/continue [note]`                                                                  | Resume from `pipeline-state.json` — auto-picks next phase or fix loop |
| `/status`                                                                           | Read-only snapshot of phase progress, findings, blockers              |
| `/review [full \| security \| quality \| compliance]`                              | Trigger code review standalone                                        |
| `/reset [confirm]`                                                                  | Archive current artifacts so a fresh run can start                    |

## State Schema

`pipeline-state.schema.json` (at the repo root) is the canonical JSON Schema (draft-07) for `pipeline-state.json`. Every agent and orchestrator validates its state updates against this schema. Key invariants:

- `brainstorm` and `investigation` are mutually exclusive — never both.
- Code-review verdicts map 1:1 to status: 🛑 Block / ⚠️ Request Changes → `blocked`; ✅ Approve / ✅ Approve+ → `completed`.
- Testing may not be `completed` while `test_counts.failing > 0`.

## Example Usage

### Full Pipeline
```
You: "Build me a URL shortener with analytics"
Claude: [Brainstorm] Asks about requirements, proposes approaches → spec.md
Claude: [Planning] Breaks into 15 tasks with dependencies → plan.md + docs/plans/
Claude: [Implementation] Implements in batches without pausing, fast checks after each, full gate at the end
Claude: [Code Review] Reviews across 18 areas, finds 2 major issues → review.md
Claude: [Implementation] Fixes the 2 issues
Claude: [Code Review] Re-reviews (diff mode) → approved
Claude: [Testing] Writes 47 tests, 2 keep failing → asks: skip or fix?
You: "Go back and fix"
Claude: [Testing] Generates fix-test-plan.md with actionable fixes
Claude: [Implementation] Reads fix-test-plan.md, fixes the 2 issues
Claude: [Testing] Re-runs → 47 tests passing, 89% coverage → test-report.md
Claude: [Documentation] Generates README, API docs, deployment guide
```

### Jump to Any Phase
```
You: "Review this TypeScript project" [uploads code]
Claude: [Code Review] Full review across 18 areas

You: "Write tests for my API" [uploads code]
Claude: [Testing] Detects Vitest, writes tests, runs them, fixes failures

You: "Generate docs for this project" [uploads code]
Claude: [Documentation] README, API docs, architecture, deployment guide
```

## Repository Structure

```
dev-pipeline/
├── .claude-plugin/
│   ├── marketplace.json                 ← Marketplace catalog (source: ".")
│   └── plugin.json                      ← Plugin manifest
├── agents/                              ← phase agents (isolated context)
│   ├── brainstorm.md
│   ├── investigation.md
│   ├── planning.md
│   ├── implementation.md
│   ├── code-review.md
│   ├── testing.md
│   └── documentation.md                 ← only phase agents here: every .md becomes an agent
├── bin/devpipe                          ← on PATH: state / gate / next / preflight / plan / review-scope / review-pack / coverage / doc-drift / stats
├── hooks/hooks.json                     ← SubagentStop summary for the user + git guard (pipeline never commits)
├── skills/                              ← skills
│   ├── SKILL.md                         ← dev-pipeline (agent orchestrator)
│   ├── code-graph/SKILL.md              ← code-graph (Graphify knowledge-graph skill)
│   └── package.json
├── commands/                            ← slash commands (/start, /quick, /continue, /status, /review, /reset)
│   ├── start.md
│   ├── continue.md
│   ├── status.md
│   ├── review.md
│   └── reset.md
├── scripts/                             ← zero-dep Node helper CLIs
│   ├── select-phases.js                 ← interactive phase picker
│   ├── summary.js                       ← per-phase work summary (also the SubagentStop hook)
│   ├── devpipe.js                       ← the devpipe CLI (subcommands in lib/cmd/)
│   ├── git-guard.js                     ← PreToolUse hook: blocks git add/commit inside agents
│   ├── validate-plugin.js               ← repo checks (run before committing; CI runs it)
│   ├── ensure-graphify.js               ← Graphify install bootstrap (code-graph skill)
│   ├── ensure-context7.js               ← Context7 MCP bootstrap (preflight)
│   └── lib/                             ← render / state / artifacts / schema-validate / cmd/* / phases/*
├── evals/                               ← claude plugin eval suite (see evals/README.md)

├── references/                          ← Shared reference library
│   ├── brainstorm/creativity-techniques.md
│   ├── investigation/investigation-patterns.md
│   ├── implementation/                  ← 21 files (design & clean code, typescript, standards, error handling, patterns, performance, nodejs, security, databases, frameworks)
│   ├── code-review/                     ← review-checklists, reviewer-guidelines, review-reception, requesting-review
│   ├── testing/                         ← test-patterns, test-driven-development, testing-anti-patterns
│   └── documentation/doc-templates.md
├── examples/
│   ├── pipeline-state.example.json
│   ├── pipeline-state-investigation.example.json
│   ├── plan.example.md
│   ├── review.example.md
│   ├── fix-test-plan.example.md
│   └── test-report.example.md
├── pipeline-state.schema.json           ← JSON Schema draft-07 for pipeline-state.json
├── FRONTMATTER.md                       ← what each agent frontmatter field does
├── README.md                            ← You are here
├── USAGE.md
├── CONTRIBUTING.md
├── CLAUDE.md
├── TESTING.md
├── LICENSE
└── .skillrc.json
```

## Customization

These skills are designed to be forked and customized:

- **Add your own conventions** — edit the style/naming sections to match your team
- **Add/remove review areas** — edit `agents/code-review.md` and `references/code-review/review-checklists.md`
- **Change coverage targets** — edit `agents/testing.md`
- **Add frameworks** — extend with Angular, Svelte, NestJS, etc. (React, Vue, Express, Fastify, Hono, Next.js already covered)
- **Change defaults** — swap Vitest for Jest, Prisma for Drizzle, etc.

## How It Works Under the Hood

Claude AI skills are markdown files with structured instructions. When Claude reads a SKILL.md file, it follows the instructions as a detailed playbook. The key principles:

1. **Progressive loading** — Claude reads only the skills it needs for the current phase, not everything at once
2. **Reference on demand** — Deep checklists and best practices are in separate files, loaded when needed
3. **Artifact chaining** — Each phase produces files (spec.md, plan.md, etc.) that the next phase reads. Plans and design docs are also archived in `docs/plans/` with date prefixes
4. **State tracking** — `pipeline-state.json` tracks progress across phases, including which phases are selected
5. **Phase selection** — Users choose which phases to run (full, quick build, review & polish, or custom). Handoff resolution dynamically determines the next phase based on the selection
6. **Human in the loop** — Claude suggests the next phase, but waits for user confirmation
7. **Router-first routing** — The pipeline router handles all general requests ("build me...", "fix this bug", "next step") and routes to the correct phase using 6 intent detection rules (0-5) and pipeline state. Individual phases only trigger on explicit phase-name mentions.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

Areas where contributions are welcome:
- Additional reference materials (Angular, Svelte, NestJS, tRPC patterns)
- Language-specific adaptations (Python, Go, Rust)
- Infrastructure patterns (Docker, Kubernetes, Terraform, CI/CD)
- Bug fixes and improvements to existing skills

## Publishing to Marketplaces

This skill collection is structured as a **Claude Code plugin marketplace** repo. It can be installed via:

```bash
/plugin marketplace add git@github.com:ykondrat/dev-pipeline.git
/plugin install dev-pipeline@dev-pipeline
```

The `.claude-plugin/marketplace.json` at the repo root defines the marketplace catalog, and `.claude-plugin/plugin.json` (also at the root) provides the plugin manifest. The repo uses a flat single-plugin layout — `source: "."` in the marketplace points at the repo root itself. Agents, skills, and commands are auto-discovered from `agents/`, `skills/`, and `commands/` at the root.

## Security

⚠️ **Important**: Always review skills before installation, especially from untrusted sources.

This skill collection:
- Contains only markdown instruction files (no executable code)
- Has no external dependencies
- Does not make network requests
- Does not access credentials or sensitive data

## License

MIT — see [LICENSE](LICENSE) for details.

---

**Built with ❤️ for developers who want AI-assisted development done right.**
