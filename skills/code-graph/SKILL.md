---
name: code-graph
description: >
  Build and query a knowledge graph of a codebase using Graphify (a local, Python
  CLI — `graphifyy` on PyPI). Turns a folder of code/docs into a queryable graph, then
  answers questions with graph queries. Auto-checks that Graphify is installed and, if
  not, runs a Node bootstrap that installs it (via uv). Triggers on: "build a code
  graph", "graph this codebase", "graphify this repo", "knowledge graph of this repo",
  "query the code graph", "explain {X} in the code", "how does {X} connect to {Y}",
  "find the path between {A} and {B} in the code", "map this codebase".
metadata:
  recommended_model: sonnet
---

# Code Graph (Graphify)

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

Turn the target codebase into a **queryable knowledge graph** with
[Graphify](https://github.com/Graphify-Labs/graphify), then answer questions against it.
Graphify is a local Python CLI (`graphify`, PyPI package `graphifyy`) built on
`tree-sitter` + `networkx` — it runs **entirely locally** (no DB, server, or Docker).

You have `Bash`, `Read`, `Glob`, and `Grep` from the session. Follow the steps in order.

---

## Step 0 — Preflight: ensure Graphify is installed

**Never assume it's installed.** First detect, and only install with the user's consent.

1. Locate the bootstrap: Glob `**/scripts/ensure-graphify.js`.
2. Detect (read-only, installs nothing):
   ```bash
   node {path}/ensure-graphify.js --check --json
   ```
   Read the final JSON line.
   - `{"installed": true, ...}` → Graphify is ready. Go to Step 1.
   - `{"installed": false, ...}` → it's missing. The output also lists the missing
     prerequisites and the install plan.
3. **If missing, ask the user before installing** (it modifies their system — user-space,
   no sudo, but still ask):
   > "Graphify isn't installed. I can set it up with `{plan}` (installs uv + the
   > `graphifyy` CLI, no sudo). Proceed?"
4. On approval, run the installer:
   ```bash
   node {path}/ensure-graphify.js --yes
   ```
   Relay its output. If it reports **installed but not on PATH**, follow the PATH hint it
   prints (add `~/.local/bin` to PATH, or use `uv tool run graphifyy graphify …`). If it
   can't install automatically (e.g. Windows, or no Python/uv), relay its manual
   instructions and stop.

Do not proceed to Step 1 until `graphify --version` succeeds.

## Step 1 — Build (or update) the graph

Confirm the target folder with the user (default: the current directory). Then check
whether a graph already exists and pick the right command:

```bash
# If {target}/graphify-out/ already exists → UPDATE it (re-extract only changed files):
graphify {target} --update
# Otherwise → first full build:
graphify {target}
```

So a re-run **updates the existing `graphify-out/` in place** rather than rebuilding from
scratch. (Use a full `graphify {target}` only if the user explicitly wants a clean rebuild.)

- Runs locally; large repos can take a while — say so before starting.
- Respects `.graphifyignore` (merged with `.gitignore`).
- Output lands in `{target}/graphify-out/` — `graph.json`, `graph.html`, `GRAPH_REPORT.md`.
- Code parsing needs no API key. Only optional semantic extraction of prose/PDFs uses an
  AI backend (`ANTHROPIC_API_KEY` etc.); skip it unless the user asks.

## Step 2 — Report

Read `{target}/graphify-out/GRAPH_REPORT.md` and give the user a short summary: node/edge
counts, the main modules/entities, and anything notable. Point them at `graph.html` for
the interactive view.

## Step 3 — Answer questions (query loop)

For follow-up questions, use the right Graphify subcommand and relay the result:

| User wants                                      | Command                    |
|-------------------------------------------------|----------------------------|
| A natural-language question about the code      | `graphify query "…"`       |
| An explanation of a concept/entity              | `graphify explain "…"`     |
| How two things connect                          | `graphify path "A" "B"`    |
| Add an external source (paper/URL) to the graph | `graphify add "https://…"` |

Re-run `graphify {target} --update` first if the code changed since the last build.

---

## Guardrails

- **Ask before installing.** Step 0 detects first; installation happens only on the
  user's go-ahead, and only via the user-space bootstrap (no sudo).
- **Don't run `graphify install`.** That would register Graphify's *own* `/graphify`
  Claude skill; this skill (`code-graph`) is the single entry point. The bootstrap
  installs the CLI only.
- **Confirm the target** before building, and warn on large repositories.
- **Read, don't guess.** Base every summary on the actual `graphify-out/` artifacts or a
  `graphify query` result — never invent graph contents.
