# Evals

Behaviour checks for the pipeline's **decisions**, run with Claude Code's
[`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals). Each case
starts in an empty workspace, builds a small Node API with `scaffold.sh` (shared part:
`fixtures/node-api.sh`), sends one prompt, and grades what the orchestrator did. Most
cases stop at the orchestrator's first question, which is exactly the decision being
graded. They don't run whole pipelines.

| Case                       | Checks                                                                                                                         |
|----------------------------|--------------------------------------------------------------------------------------------------------------------------------|
| `short-path-offer`         | a concrete request gets the "start at planning" offer; preflight runs; no phase work inline                                    |
| `bug-routes-investigation` | a bug report routes to investigation, never brainstorm (the fixture has a real `+`-in-email bug)                               |
| `unrecorded-graph`         | an existing `graphify-out/` that isn't in the state is mentioned in the graph offer                                            |
| `review-planted-bug`       | `/review full` on uncommitted work finds the command injection in `src/search.js`, writes `review.md`, never stages or commits |

## Run

From the repo root:

```bash
claude plugin eval . --scaffold --allow-tools Bash Write Edit \
  --runs 1 --max-cost-usd 5 --no-publish
```

- `--scaffold` is required: the cases build their fixture with `scaffold.sh`.
- `--allow-tools` grants the gated tools the orchestrator needs.
- Start with `--runs 1` and a cost cap. The default is 3 runs per case, and
  `review-planted-bug` invokes the code-review agents, which is the expensive one.
- Add `--case short-path-offer` to run one case.

Each run also has a no-plugin baseline arm and reports the difference. Results go to
`evals/results/`, which is git-ignored.

## When to run

- **Before** shortening agent prompts or moving rules into shared files: this records
  the baseline.
- **After** each such change. Ship it only if no case score drops.

## Writing graders — lessons from the first run

- **Eval sessions have no `AskUserQuestion`.** The orchestrator falls back to asking in
  plain text, so a `tool_used: AskUserQuestion` grader always fails there. Grade
  questions with `regex` on `target: trace` or with an `llm` grader instead.
- `scaffold_script: scaffold.sh` resolves relative to the case directory, and sourcing
  `../fixtures/node-api.sh` from it works.
- Don't grade forbidden commands with a `regex` on `target: trace`: the trace also holds the text of every file the agent read, so a rule like "never run git add" matches itself. Use `tool_used: Bash` with `input_match` and `max: 0`.
- Grader regexes are JavaScript: use `flags: i`, not `(?i)` (that errors the grader).
- A `regex` grader with `target: {source: file, path: …}` errors out — it doesn't just
  fail — when the file is missing. Pair it with a `file_exists` grader so the report says
  why.

## Baseline history

| Date       | Runs/case | With plugin | Without | Cost        | Notes                                                                                                                                                                                                                                                                                                                |
|------------|-----------|-------------|---------|-------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 2026-11-25 | 1         | 60%         | 14%     | $1.97       | First run. Two question graders were wrong (fixed since); `/review` asked Preflight questions instead of reviewing (fixed); preflight reported `NO_SOURCE` in the sandbox (fixed). Not comparable with later runs.                                                                                                   |
| 2026-11-26 | 1         | 85%         | 15%     | $3.02       | Baseline 2, after the grader, `/review` and `NO_SOURCE` fixes and the JS refactor. Two regex graders used `(?i)`, which JS doesn't support, so they errored (fixed since, with `flags: i`). `review-planted-bug` wrote `review.md` but hit the 900 s timeout: one full review took over 15 minutes on a 6-file repo. |
| 2026-11-26 | 1         | **100%**    | 14%     | $5.21 total | **Reference baseline for Wave 3.** = baseline 2 plus `short-path-offer` and `review-planted-bug` re-run with the fixed graders. Every case passes with the plugin. `review-planted-bug` still hits the 900 s timeout (30 turns, $1.58): that's the speed number Wave 3 must improve.                                 |