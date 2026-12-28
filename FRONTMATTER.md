# Agent Frontmatter Conventions

All 7 phase agents under `agents/*.md` (at the repo root) share the same
YAML frontmatter shape. As of Claude Code 2.1.x every field below is read by Claude
Code (checked against the official sub-agents docs, Nov 2026). Unknown fields are
silently ignored — run `claude --debug` and look for "does not recognize or apply" if
you add one. **Plugin agents ignore `hooks`, `mcpServers` and `permissionMode`** in their
frontmatter; ship hooks in `hooks/hooks.json` instead.

This file is the single source of truth so we don't have to paste annotations
into every agent.

## Fields

| Field             | Enforced by            | Purpose                                                   | Notes                                                                                                                                                                                                                                                                                                       |
|-------------------|------------------------|-----------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `name`            | Claude Code            | Unique agent id; used with the Agent tool                 | Must match the filename (without `.md`).                                                                                                                                                                                                                                                                    |
| `description`     | Claude Code            | Routing/selection hint for the router + proactive use     | Keep under ~400 characters.                                                                                                                                                                                                                                                                                 |
| `model`           | Claude Code / SDK      | Which Claude model to run the agent on                    | Values: `opus`, `sonnet`, `haiku`, `fable`, a full model id, or `inherit`. A per-invocation `model` (e.g. the orchestrator escalating a fix round to opus) overrides it.                                                                                                                                    |
| `tools`           | Claude Code / SDK      | Allowlist of tools the agent may call                     | Everything else is denied.                                                                                                                                                                                                                                                                                  |
| `disallowedTools` | Claude Code / SDK      | Explicit denylist (applied on top of `tools`)             | Used to scope out `Edit` for read-only agents.                                                                                                                                                                                                                                                              |
| `color`           | Claude Code UI         | Badge color shown in the UI                               | Purely cosmetic.                                                                                                                                                                                                                                                                                            |
| `effort`          | Claude Code (see note) | Reasoning-effort hint for the agent                       | Values: `low`/`medium`/`high`/`xhigh`/`max`. `max` for brainstorm and investigation; `high` for the other phases. Honored by Claude Code; the `CLAUDE_CODE_EFFORT_LEVEL` env var overrides it.                                                              |
| `maxTurns`        | Claude Code            | Hard cap on turns before the agent yields                 | At the cap the agent returns its partial output, marked partial; the orchestrator resumes it. Set from real runs (Dec 2026): at the old caps 31 of 53 reviewers and 43 of 90 implementation agents were cut off.                                                                                                                                                                                                                         |
| `memory`          | Claude Code            | Persistent agent memory scope: `user`, `project`, `local` | **Honored.** `project` keeps a `MEMORY.md` for the agent inside the user's project (first 200 lines / 25 KB load each run), so the agent remembers project conventions across runs — and it writes files into that project. Use `local` to keep it out of version control, or drop the field to disable it. |

## Model & effort rationale

Model assignments are a deliberate cost/latency/reasoning trade-off, not
historical accident:

- **Opus** — phases where the hard part is open-ended reasoning: `brainstorm`
  (divergent exploration), `investigation` (root-cause inference from partial
  evidence), `code-review` (judgment calls on severity and correctness). Getting these wrong is
  expensive downstream, so the stronger model pays for itself.
- **Sonnet** — phases whose output is strongly structured by their inputs:
  `planning` (transforms an approved spec into a task DAG), `implementation`
  (executes an approved, task-by-task plan; quality gates and the Opus code
  review catch what it misses — switch back to opus if fix loops repeat), `testing`
  (executes and reports against a plan), `documentation` (extracts and
  fills templates). Cheaper and faster with no meaningful quality loss.

`effort` is `max` for the two phases that make the big decisions (brainstorm,
investigation) and `high` for the rest. Implementation and code-review used `max`
until Dec 2026. They take most of the pipeline's time, and Claude Code's docs warn
that `max` has diminishing returns and can overthink. Compare the levels on real
runs with `devpipe stats`: it has one row per effort level (scale: `low`/`medium`/`high`/`xhigh`/`max`). This is
*not* the same as Claude Code's session-only **ultracode** mode, which also
auto-plans multi-agent workflows and **cannot** be set from a plugin/agent file;
to run the whole pipeline in ultracode, enable it per session with
`/effort ultracode` (or `claude --effort ultracode`). If you add a new agent,
pick the model by asking "does this phase create new decisions, or reshape
existing ones?" — new decisions → opus, reshaping → sonnet.

## Rule of thumb

- If you edit an **authoritative** field (`name`, `description`, `model`,
  `tools`, `disallowedTools`), re-test the agent — Claude Code may route
  differently.
- If you edit `effort`, `maxTurns` or `memory`, re-test too — all three change runtime
  behaviour.

## Optional fields

`effort`, `maxTurns` and `memory` are optional. Omitting them falls back to Claude Code's
defaults (session effort, no turn cap beyond the default, no agent memory). Because they
all change runtime behaviour, re-test an agent after changing any of them.
