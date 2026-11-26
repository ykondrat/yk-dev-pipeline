# Changelog

All notable changes to this plugin. Versions follow [semver](https://semver.org/).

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