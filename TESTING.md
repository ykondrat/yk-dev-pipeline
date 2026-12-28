# Testing the Pipeline

Three layers, cheapest first:

1. **Static checks** — `node scripts/validate-plugin.js` and `claude plugin validate .
   --strict`. Free, seconds. Run after every edit; CI runs the first one.
2. **Behaviour evals** — `claude plugin eval` on the cases in `evals/` (see
   `evals/README.md`). Paid model calls. Run before and after any prompt change.
3. **Manual runs** — the prompts and quality criteria below, in a real Claude
   conversation, for what the evals don't cover yet.

## When to Test

Test after any change to:
- An agent file (`agents/*.md`) or a skill file (`skills/**/SKILL.md`)
- A reference file (new patterns, changed checklists, updated examples)
- The orchestrator `skills/SKILL.md` (routing logic, intent detection, continuation logic)
- A script in `scripts/` or `bin/` (run `node scripts/validate-plugin.js` and the CI smoke steps)
- Example artifacts (they inform users and may be referenced by skills)

## How to Test

### 1. Pick Test Prompts

Each skill has **example test prompts** below. Use at least one prompt per changed
skill. For significant changes, test 2-3 prompts covering different project types.

### 2. Run the Skill

Start a new Claude conversation with the plugin installed. Give the test prompt.
Observe whether Claude:
- Loads the correct SKILL.md and references
- Follows every step in order (no skips)
- Produces all required output artifacts
- Meets the output quality criteria (see per-skill criteria below)

### 3. Before/After Comparison

When evaluating a skill change:
1. **Baseline** — run the test prompt on the old version, save the output
2. **Changed** — run the same prompt on the new version, save the output
3. **Compare** — check quality criteria. Did the change improve, maintain, or degrade?
4. **Regression check** — verify unchanged behaviors still work (use the regression
   markers below to identify what to check)

### 4. Model Matrix

Test each agent on its frontmatter `model`. If time permits, also test on one level
down to verify graceful behavior.

| Skill          | Recommended  | Also test on |
|----------------|--------------|--------------|
| Brainstorm     | opus         | sonnet       |
| Investigation  | opus         | sonnet       |
| Planning       | sonnet       | —            |
| Implementation | sonnet       | opus         |
| Code Review    | opus         | sonnet       |
| Testing        | sonnet       | —            |
| Documentation  | sonnet       | —            |
| Orchestrator   | sonnet       | —            |

---

## Test Prompts by Skill

### Orchestrator (routing)
| Prompt                                                | Tests                                                                                        |
|-------------------------------------------------------|----------------------------------------------------------------------------------------------|
| "Build me a URL shortener API"                        | Routes to brainstorm (Rule 2)                                                                |
| "This API is returning 500 errors"                    | Routes to investigation (Rule 3)                                                             |
| "Continue" (with pipeline-state.json)                 | Continuation logic table                                                                     |
| "Review my code"                                      | Direct phase routing (Rule 4)                                                                |
| "Check health"                                        | Pipeline health check                                                                        |
| "Start over"                                          | Pipeline reset                                                                               |
| "Add GET /health returning {status:'ok'} with a test" | Offers the short path (start at planning); on accept, brainstorm is not in `selected_phases` |
| "Build me a URL shortener"                            | Does **not** offer the short path (request is vague)                                         |
| (Short path accepted) planning runs                   | Writes minimal spec.md from the request, confirms it with the user, then plans               |

### Brainstorm
| Prompt                                      | Tests                                                               |
|---------------------------------------------|---------------------------------------------------------------------|
| "Build me a URL shortener"                  | Full flow: context → research → questions → diverge-converge → spec |
| "Build me a CLI tool for converting images" | Different project type adaptation, YAGNI                            |
| "I have an idea for a real-time chat app"   | Web app type, security/threat modeling depth                        |

### Investigation
| Prompt                                  | Tests                                                                              |
|-----------------------------------------|------------------------------------------------------------------------------------|
| "This endpoint is returning stale data" | Bug investigation: reproduce → hypotheses → root cause                             |
| "This code is messy, help me refactor"  | Refactoring analysis, scope assessment                                             |
| "Our API is slow under load"            | Performance investigation, metrics-based analysis                                  |
| "This test fails randomly in CI"        | Flaky-failure protocol: quantify rate → localize → classify (pollution/infra/race) |

### Planning
| Prompt                                           | Tests                                                          |
|--------------------------------------------------|----------------------------------------------------------------|
| (After brainstorm produces spec.md) "Let's plan" | Full flow: read spec → decompose → task breakdown → test modes |
| Provide a hand-written spec.md, say "Plan this"  | Handles external spec, asks about gaps                         |

### Implementation
| Prompt                                                 | Tests                                                                                                                           |
|--------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------|
| (After planning produces plan.md) "Start implementing" | Full flow: plan review → batches run back-to-back (no go-ahead asked) → fast gate per batch → Final Gate once → user validation |
| "Continue" (with last_completed_task in state)         | Resume mode detection                                                                                                           |
| (With a blocked review.md) "Fix the review issues"             | Fix mode, finding outcome tracking                                                                                              |

### Code Review
| Prompt                                           | Tests                                              |
|--------------------------------------------------|----------------------------------------------------| 
| (After implementation) "Review this code"        | Full review: security pass → file-by-file → report |
| "Review my code" (standalone, existing codebase) | Works without spec/plan (graceful degradation)     |
| (After fix cycle) "Re-review"                    | Re-review protocol, finding outcomes, statistics   |

### Testing
| Prompt                                     | Tests                                                      |
|--------------------------------------------|------------------------------------------------------------|
| (After code review approved) "Write tests" | Full flow: detect stack → test plan → write → run → report |
| "Write tests for this" (standalone)        | Works without pipeline context                             |
| (After fix-test-plan.md) "Continue"        | Re-test mode, regression check                             |

### Documentation
| Prompt                                 | Tests                                                       |
|----------------------------------------|-------------------------------------------------------------|
| (After testing) "Generate docs"        | Full flow: research → generate → verify → coverage → report |
| "Update the docs" (with existing docs) | Update mode detection, drift analysis                       |
| "Are the docs up to date?"             | Drift detection (standalone)                                |

### Code Graph
| Prompt / setup                                                                          | Tests                                                                    |
|-----------------------------------------------------------------------------------------|--------------------------------------------------------------------------|
| "Build me a …" in a repo with code, **no** `graphify-out/`, **no** API key → answer Yes | First build uses `graphify update .` (not `graphify .`) and succeeds     |
| "Fix this bug" in a repo with an **existing** `graphify-out/` and no state file → Yes   | Offer says a graph exists; `code_graph` lands in the **initial** state   |
| Same as above → answer Skip                                                             | `code_graph` is **not** recorded; agents get no graph instruction        |
| Re-invoke the orchestrator (not `/continue`) with `code_graph` already in state         | No re-ask; graph updated and `built_at` refreshed                        |
| Implementation finishes (fresh or fix mode) with `code_graph` in state                  | `graphify update . --force` runs before code review; `built_at` advances |
| Implementation finishes via `/continue` with `code_graph` in state                      | Same refresh happens on the `/continue` path                             |
| Run the `code-graph` skill standalone where `pipeline-state.json` exists                | Only `code_graph` is added/refreshed; other state fields unchanged       |
| Run the `code-graph` skill standalone with no state file                                | Graph built; **no** `pipeline-state.json` created                        |

---

## Output Quality Criteria

### Brainstorm → spec.md
- [ ] Every feature has behavior description + inputs/outputs
- [ ] Threat model exists with abuse scenarios and data classification
- [ ] Out-of-scope section exists (YAGNI applied)
- [ ] Tech stack specified with reasoning
- [ ] Open questions section lists genuinely unresolved items (not vague placeholders)
- [ ] Design reference links to the full design doc

### Planning → plan.md
- [ ] Every task has files, dependencies, acceptance criteria
- [ ] Test mode assigned to every task (tdd/test-after/no-test)
- [ ] TDD tasks have test case sketches
- [ ] Dependency graph is acyclic (no circular task dependencies)
- [ ] Security Requirements section exists
- [ ] File structure matches spec's architecture

### Implementation → code
- [ ] All tasks completed with acceptance criteria verified
- [ ] Fast gate (types + related tests) passed after every batch; Final Gate (types + build + lint + full tests, + npm audit if dependencies changed) passed once at the end
- [ ] Manual security checks done per batch; npm audit ran after every install
- [ ] No go-ahead asked between batches unless a gate failed twice, the plan had to change, or a STOP condition applied
- [ ] Plan with more than 8 tasks: STATUS: CHECKPOINT after 6, a new agent resumes, nobody asks the user
- [ ] Turn limit reached: the same agent is resumed at once; the phase is not treated as done
- [ ] Self-review completed (no unaddressed findings)
- [ ] TDD tasks have test files alongside source files
- [ ] No `git add` / `git commit` / `git stash` ran; all changes are unstaged and listed in the final summary
- [ ] pipeline-state.json updated with all fields

### Quick change (/quick)
- [ ] One agent ran; no preflight, no offers; no pipeline-state.json, spec.md, plan.md or review.md created or changed
- [ ] A change that is too big or risky ends with BLOCKED before any edit, and /start is suggested
- [ ] The report names the files and the check result; "nothing ran" is said openly
- [ ] With a finished implementation phase in the state, no old phase summary is shown

### Code Review → review.md
- [ ] Every finding has severity + confidence + file:line + problem + fix + verify
- [ ] No vague findings ("this could be better" — must say what and why)
- [ ] Security pass results documented
- [ ] Plan deviations classified (justified/acceptable/problematic)
- [ ] Findings are ordered (critical → major → minor); sections match examples/review.example.md
- [ ] ONE document: no review-*.md, findings.json or fix-plan.md on disk; review.md written once
- [ ] One reviewer agent ran; `devpipe review-pack` ran once and no check was repeated by hand
- [ ] Verdict matches finding severity (critical findings = block, not approve)
- [ ] Doc impacts listed under Impacts

### Testing → test-report.md
- [ ] Test plan presented before writing
- [ ] Existing TDD tests not duplicated
- [ ] All tests pass (or failures documented with root cause)
- [ ] Coverage reported with per-file breakdown
- [ ] Production bugs found are documented with fix
- [ ] Review cross-reference classifies bugs as review-validated or review-miss
- [ ] Security tests exist (for projects with HTTP endpoints)

### Documentation → docs + doc-report.md
- [ ] README has working commands (verified by running them)
- [ ] Every env var in docs exists in code
- [ ] Every endpoint in docs exists in routes
- [ ] Doc coverage analysis completed (public exports, endpoints, env vars)
- [ ] No aspirational content (only documents what exists)
- [ ] Cross-reference validation traces claims to file:line

### Code Graph → graphify-out/ + pipeline-state.json
- [ ] Builds and updates use `graphify update .`; the full `graphify .` runs only when the user asked for doc extraction **and** an API key is set
- [ ] When the user accepted a graph, `code_graph.report` and `code_graph.built_at` are present in `pipeline-state.json` from the first phase onward (not lost at "Initialize State")
- [ ] `code_graph` is absent when the user answered Skip, even if `graphify-out/` exists
- [ ] After every implementation run (fresh, resume, fix, test-fix — via orchestrator or `/continue`), `built_at` is later than the implementation start
- [ ] Every phase agent prompt mentions the graph when `code_graph` is in state, and none does when it's absent
- [ ] A failed graph refresh warns the user but doesn't block the pipeline
- [ ] State still validates against `pipeline-state.schema.json` after every `code_graph` write

---

## Regression Markers

When changing a skill, check which quality criteria are affected:

| Change area                                | Check criteria                                               |
|--------------------------------------------|--------------------------------------------------------------|
| Security (gate, patterns, review pass)     | Implementation #3-4, Code Review #1-3, Testing #7            |
| TDD (test modes, red-green-refactor)       | Planning #2-3, Implementation #5, Testing #2                 |
| Context management (session split, resume) | Implementation #7, all skills' state handling                |
| Review learning (outcomes, statistics)     | Code Review #4-6, Testing #6                                 |
| Documentation sync (coverage, drift)       | Documentation #3-6                                           |
| Pipeline robustness (validation, recovery) | All skills' prerequisite and state handling                  |
| Creativity techniques (diverge-converge)   | Brainstorm #1-5                                              |
| Code graph (Graphify build, registration)  | Code Graph #1-7                                              |
| Pacing (batch pauses, gates, short path)   | Implementation #2, Planning #1, Orchestrator short-path rows |
| Reference file changes                     | Corresponding skill's full quality criteria                  |