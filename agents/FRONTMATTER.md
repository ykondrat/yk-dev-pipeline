# Agent Frontmatter Conventions

All 7 phase agents under `agents/*.md` (at the repo root) share the same
YAML frontmatter shape. Not all fields are equal — some are enforced by Claude
Code / the Agent SDK today, others are dev-pipeline conventions that are
**advisory for now** and may be wired up later.

This file is the single source of truth so we don't have to paste annotations
into every agent.

## Fields

| Field              | Enforced by                 | Purpose                                                  | Notes                                                                       |
|--------------------|-----------------------------|----------------------------------------------------------|-----------------------------------------------------------------------------|
| `name`             | Claude Code                 <br/>| Unique agent id; used with the Task tool                 | Must match the filename (without `.md`).                                    |
| `description`      | Claude Code                 | Routing/selection hint for the router + proactive use    | Keep under ~400 characters.                                                 |
| `model`            | Claude Code / SDK           | Which Claude model to run the agent on                   | Values: `opus`, `sonnet`, `haiku`.                                          |
| `tools`            | Claude Code / SDK           | Allowlist of tools the agent may call                    | Everything else is denied.                                                  |
| `disallowedTools`  | Claude Code / SDK           | Explicit denylist (applied on top of `tools`)            | Used to scope out `Edit` for read-only agents.                              |
| `color`            | Claude Code UI              | Badge color shown in the UI                              | Purely cosmetic.                                                            |
| `effort`           | Claude Code (see note)      | Reasoning-effort hint for the agent                      | Values: `low`/`medium`/`high`/`xhigh`/`max`. All 7 agents default to `max`. Current Claude Code reads subagent `effort` (`sub-agents.md`); this plugin historically treated it as advisory — verify against your installed version before relying on it. |
| `maxTurns`         | Agent SDK (where supported) | Hard cap on back-and-forth turns before the agent yields | Honored by the SDK programmatic runner; ignored by older CLI invocations.   |
| `memory`           | dev-pipeline (advisory)         | Convention — scope hint ("project", "session", "none")   | Not read by the SDK today. Used by docs + future memory layer.              |

## Model & effort rationale

Model assignments are a deliberate cost/latency/reasoning trade-off, not
historical accident:

- **Opus** — phases where the hard part is open-ended reasoning: `brainstorm`
  (divergent exploration), `investigation` (root-cause inference from partial
  evidence), `implementation` (multi-file code synthesis), `code-review`
  (judgment calls on severity and correctness). Getting these wrong is
  expensive downstream, so the stronger model pays for itself.
- **Sonnet** — phases whose output is strongly structured by their inputs:
  `planning` (transforms an approved spec into a task DAG), `testing`
  (executes and reports against a plan), `documentation` (extracts and
  fills templates). Cheaper and faster with no meaningful quality loss.

`effort` is set to `max` for **all** phase agents by default — the pipeline
optimizes for correctness over speed at every phase, so each agent gets the
strongest "try hard" hint (scale: `low`/`medium`/`high`/`xhigh`/`max`). This is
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
- If you edit an **advisory** field, update this table if the semantics change
  but expect no runtime behavior change today.

## Why not drop the advisory fields?

Two reasons:

1. They make the frontmatter self-documenting — a reader can see the intended
   "personality" of each agent without reading the whole SKILL.md.
2. They are forward-compatible with planned features (effort-aware routing,
   per-agent memory scoping) so we don't have to re-introduce them later.

If you are writing a brand-new agent and do not want the advisory fields, just
omit them — nothing will break.
