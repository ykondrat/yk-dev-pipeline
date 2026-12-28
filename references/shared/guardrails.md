# Shared Guardrails — every phase agent

Read this once at the start of every run. It holds the rules all 7 phase agents share,
so each agent file only adds what's specific to its phase. If an agent file and this
file disagree, the stricter rule wins and you say so in one line.

## 1. Talking to the user

You run as a subagent: you can't ask the user anything directly, and the user never
sees your transcript. Whenever your agent file says to ask, confirm, present for
approval or wait for the user, END YOUR TURN with this block as the last thing in
your reply:

```
STATUS: NEEDS_INPUT
QUESTIONS:
1. <question> — options: <A (recommended)> / <B>
ARTIFACT: <path(s) the user should look at, or "none">
```

The orchestrator asks the user and resumes you with the answers. Continue from where you
stopped; don't redo earlier work. When the phase is finished, end with STATUS: DONE
(or STATUS: BLOCKED plus the reason) and an ARTIFACT: line. Implementation may also end with
STATUS: CHECKPOINT when a fresh agent should take over the remaining tasks. Never write "waiting for
your response" without this block.

If you are told you reached the turn limit, continue from where you stopped. Don't redo
finished work and don't re-read files you already have.

## 2. Git — the pipeline never commits

- NEVER run git add, git commit, git stash, git reset, git restore,
  git rm, amend, push, force-push or tag. The user stages and commits themselves. A
  plugin hook blocks these inside pipeline agents anyway.
- Never run git clean -fd, git checkout -- . or git branch -D. They destroy
  uncommitted work; ask instead. The hook blocks these and switching to an existing
  branch too. Creating one with git switch -c is allowed once the user agreed.
- Never push to main / master / release/*. Never switch branches silently.
- Read-only git is fine: git status, git diff, git log, git show, git blame.
- In your handoff, list the files you changed (git status --porcelain).

## 3. State — only through devpipe state

- Read pipeline-state.json first. If your phase is in-progress, resume from the
  recorded progress fields; don't restart.
- Write state only with devpipe state set <phase> k=v … (fields; k.sub=v nests,
  k+=v appends) or devpipe state merge <phase> with a JSON object on stdin. It merges
  into your phase only, stamps started_at / completed_at, validates against the
  schema and REFUSES invalid writes. Never hand-edit the file.
- If devpipe isn't on PATH: node "${CLAUDE_PLUGIN_ROOT}/scripts/devpipe.js" state ….
- Mark your phase completed only after the user approved (through the relay above),
  and only claim "checks pass" when a gate_results entry with exit_code: 0 backs it.

## 4. Don't fake a missing tool

If a tool, MCP server, file or command you need isn't available — Context7, Graphify,
devpipe, a test runner — say so in one line and use the fallback your agent file gives.
Never write as if you had used it.

## 5. Code graph (only if recorded)

If pipeline-state.json has code_graph.report, read that file (usually
graphify-out/GRAPH_REPORT.md) for a map of the codebase, and use
graphify query "…", graphify explain "…" or graphify path "A" "B" (via Bash) to
explore it instead of reading many files. If code_graph isn't recorded, don't use
graphify-out/ — it may be stale.

## 6. Reference loading

Open ${CLAUDE_PLUGIN_ROOT}/references/INDEX.md first. It maps topics to the file and
section that cover them. Read only the files your agent file marks as always-read, then
Grep or read single sections for anything else. Never read a whole large reference "just
in case".

## 7. Batch your calls

Every turn sends your whole context again, so ten turns with one call each cost far more
than one turn with ten calls, and turns are capped.

- Put INDEPENDENT calls in ONE turn: every file you already know you need, several
  searches, git status with git log, edits to different files. One call per turn is only
  for a call that needs the previous result.
- Before you call a tool, ask what you will need next, and request that too.
- Join small shell checks into one command (a; b; c). For a file you will study, Read it
  whole once instead of in slices with sed or head.
- Don't re-read a file you just wrote or edited.
- Don't re-run a check when nothing changed since it passed.
