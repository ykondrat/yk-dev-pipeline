# Changelog

All notable changes to this plugin. Versions follow [semver](https://semver.org/).

## [3.4.0] — 2026-12-28

Faster runs and fewer interruptions. Upgrading: a pipeline started with 3.3.0 can continue;
its fix rounds now read `review.md`, and an old `fix-plan.md` is ignored.

### Fixed
- **Fix loop.** After a finished fix, `devpipe next` returns the blocked review or test
  phase for a re-run. Before, it started another fix round. An interrupted fix resumes in
  the same round.
- **Empty gate.** `devpipe gate final` fails when there is nothing to run. An empty fast
  gate is no longer recorded as evidence.
- **Review scope.** `devpipe review-scope` lists the pipeline's own artifacts under
  `ignored`. They no longer raise the risk tier.
- **Resume.** The implementation agent sets its phase to `in-progress` at the start. A
  phase's first `devpipe state` write without a status now starts the phase.
- **Git guard.** It also blocks `checkout`, `switch`, `pull` and destructive `branch`
  flags, and finds git calls in `bash -c`, `if`/`for` bodies, `xargs` and `sudo`. Creating
  a branch, `stash list|show` and `merge-base` are allowed.
- **Plan dependencies.** `devpipe plan` reads `Tasks 3, 4, 5`, `Tasks 3-5` and bare
  numbers. Before, only `Task N` worked.
- **Finding outcomes.** The re-review reads them from the implementation phase, where they
  are written.
- **Agent roster.** Tools in `skills/SKILL.md` match the agents; `validate-plugin.js`
  checks it.

### Changed
- **Code review: one reviewer, one document.** One agent writes `review.md`. Before, three
  reviewers wrote three files and a fourth agent merged them; in real runs the merge took as
  long as the reviews or longer. `fix-plan.md` is gone: every finding in `review.md` has its fix
  and how to verify it. The structure is defined only in `examples/review.example.md`.
  Removed: `devpipe findings`, the `parallel` and `diff` modes of `/review`, and the separate
  re-check of blocking findings (the reviewer now does it before writing).
- **Turn limits.** brainstorm 80, investigation 100, planning 50, implementation 150,
  code-review 100. An agent that reaches its limit is resumed without asking the user, and
  is no longer mistaken for a finished one.
- **Effort.** implementation and code-review use `high` instead of `max`.
- **Implementation checkpoints.** After 6 tasks a fresh agent takes over the rest.
- **Fewer turns.** Agents batch independent tool calls. Implementation checks types and
  related tests once per batch instead of after every task.

### Added
- **`/quick`.** One small change with one agent and one check. No spec, plan, review or
  state. The agent refuses changes that are too big or risky for it.
- **`devpipe stats`.** Time, turns and output tokens per phase, effort and model, from the
  local Claude Code transcripts.
- **`devpipe review-pack`.** Scope, risk tier, check results and the full diff in one file. It
  reuses a passing final gate when nothing changed since; `--since-review` shows only the
  files changed by a fix round.
- **Tests.** `tests/` covers the CLI and the git guard. Run them with `node --test tests/*.test.js` and in CI.

## [3.3.0] — 2026-11-26

All version strings are bumped together; `node scripts/validate-plugin.js` checks that
they match.

### Added
- **`devpipe` CLI** (`bin/devpipe`, on PATH when the plugin is installed). Its
  subcommands do the deterministic work agents used to do by reading files and
  reasoning:
  - `state`: schema-validated writes
  - `gate fast|final`: prints only failure lines
  - `next`: routing
  - `preflight`: checks with named codes
  - `stack`, `plan`, `review-scope`, `findings merge`, `coverage`, `doc-drift`
- **Plugin hooks** (`hooks/hooks.json`):
  - a `SubagentStop` hook shows each finished phase's work summary to the user;
  - a `PreToolUse` git guard blocks `git add` / `commit` / `stash` and similar inside
    pipeline agents.
- **Agent ↔ user relay.** Agents end every turn with
  `STATUS: DONE | NEEDS_INPUT | BLOCKED`. The orchestrator asks the user and resumes the
  same agent. Agents have no `AskUserQuestion`, so their approval gates previously had
  no working path.
- **Short path.** A concrete request can skip brainstorm; planning writes a minimal
  `spec.md` and confirms it first.
- **Phase selection takes an entry phase.** `select-phases.js --entry
  brainstorm|investigation|none`; presets now pick investigation for bugs, and the script
  rejects brainstorm + investigation together.
- **Review findings re-check.** Critical and major findings are re-checked by a cheap
  read-only verifier before they can block.
- **Confidence threshold.** Only findings scored ≥ 80/100 are reported, with an explicit
  false-positive list.
- **Fix-loop cap.** Round 3 escalates implementation to opus; after that, open findings
  are parked with a reason.
- **Evidence rule.** A phase claims passing checks only with a recorded `gate_results`
  entry.
- **Bad/good repro.** Investigation turns its reproduction into the fix's pass condition.
- **Repo checks.** `scripts/validate-plugin.js` plus a CI workflow
  (`.github/workflows/validate.yml`).
- **`evals/`.** A `claude plugin eval` suite for routing and review decisions.
- **`CHANGELOG.md`.**
- **Shared agent rules.** `references/shared/guardrails.md` holds the rules every agent
  shares: the user relay, never committing, state via `devpipe state`, no faking a missing
  tool, the code graph, and reference loading.
- **Reference index.** `references/INDEX.md` maps topics to the file and section that
  covers them, so agents read single sections instead of whole files.
- **Style check.** `validate-plugin.js` gained a `style` check: lines over 80 characters,
  `==`/`!=`, `catch {}` / `catch (e)`, and `var`.

### Changed
- **Implementation keeps going between batches.** It pauses only when a gate fails
  twice, the plan has to change, or a stop condition applies. It no longer asks you to
  confirm the batch size or the detected stack.
- **Lighter checks per batch.**
  - Each batch: types plus the tests related to the changed files.
  - At the end: build, lint, the full suite, and `npm audit` only if dependencies changed.
- **Fewer reference files at startup.** Implementation reads 2–4 up front and searches
  the rest on demand.
- **Models and effort.**
  - Implementation runs on Sonnet.
  - Planning, testing and documentation run at `effort: high`.
- **No agent ever commits.** Changes stay unstaged for the user, and code review reviews
  the working tree, including uncommitted work.
- **Schema.**
  - New `skipped` status.
  - The fields agents already wrote are now part of the schema.
  - The documentation, testing and planning templates now validate.
- **Slash commands.** `/start`, `/continue` and `/review` hand off to the orchestrator
  skill instead of re-implementing it; `/review` is parallel by default; `/status`
  pastes the `summary.js --all` output; `/reset` archives the real artifacts.
- **`summary.js`.**
  - New `--state <file>` and `--hook` flags.
  - It exits non-zero on errors.
  - It no longer looks above the git root.
- **Plugin paths.** Paths into the plugin use `${CLAUDE_PLUGIN_ROOT}` instead of `../`
  links, which didn't resolve from users' projects.
- **Code graph.** The graph is refreshed after implementation, an existing unrecorded
  `graphify-out/` is offered for use, and the build uses `graphify update .`, which needs
  no API key.
- **`FRONTMATTER.md`.** Moved from `agents/` to the repo root, where it no longer loads
  as a phantom agent. Its field table now matches what Claude Code actually honours.

- **Agent prompts are 34% shorter** (4,285 → 2,811 lines). The governance blocks, git and
  state rules, code-graph paragraphs and reference lists moved to the shared files; the
  repeated "key principles" were folded into the steps.
  - Evals: routing cases unchanged at 100%. See `evals/README.md`.
- **Review depth follows the change's risk.** `devpipe review-scope` sets a LOW / MEDIUM /
  HIGH tier; a small, low-risk diff is reviewed only on the areas it touches, and a
  critical finding raises the tier.
- **Plain prose for agents.** Instruction text in `agents/`, `skills/`, `commands/` and
  `references/` has no markdown emphasis. Code blocks, output templates and `examples/`
  keep their formatting.
- **JS follows `references/implementation`.** All scripts were refactored without
  changing behaviour, checked against 77 recorded outputs: lines ≤ 80, short functions,
  `===`, `catch (error)`, named constants, `UsageError`.
- **Preflight finds nested source files** when `git ls-files` fails (it reported
  `NO_SOURCE`).
- **`state set` with a `__proto__` key** no longer touches `Object.prototype`.
- **`--preset constructor`** and hook input `agent_type: "constructor"` no longer crash.

### Removed
- `OPERATING_MANUAL.md` and every reference to it.
- The invisible "print your work summary" step inside every agent. The hook does this
  now.

## Earlier versions

See the git history: `v3.2.6` (implementation rules), `v3.2.5` (investigation agent),
`v3.2.4` (agent effort), `v3.2.3` (references), `v3.2.2` (code-graph skill), `v3.2.1`
(commands renamed), `v3.2.0` (agents), `v2.0.0` (phase selection), `v1.x` (skills).