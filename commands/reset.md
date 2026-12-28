---
description: Reset dev-pipeline pipeline state — archive current pipeline-state.json and artifacts so a fresh run can start.
argument-hint: "[confirm]"
allowed-tools: AskUserQuestion, Read, Bash, Glob
---

You are RESETTING the dev-pipeline run in the working directory.

## Confirmation

$ARGUMENTS

## What to do

1. If pipeline-state.json doesn't exist, tell the user there is nothing to reset and
   stop.
2. Confirm first. Unless the argument above is exactly the word confirm, ask with
   AskUserQuestion:

   "This moves pipeline-state.json and the pipeline's working files (spec, plan,
   review, fix plans, test and doc reports) into .pipeline-archive/{timestamp}/.
   Source code, tests, generated docs and docs/plans/ are left untouched. Proceed?"

   Options: Archive and reset / Cancel. On Cancel, stop.
3. ARCHIVE — move, never delete (review-*.md, findings.json and fix-plan.md come from
   versions up to 3.3.0):

   ```bash
   STAMP=$(date -u +%Y%m%dT%H%M%SZ)
   DIR=".pipeline-archive/${STAMP}"
   mkdir -p "$DIR"
   for f in pipeline-state.json spec.md plan.md \
            review.md review-security.md review-quality.md review-compliance.md \
            findings.json fix-plan.md fix-test-plan.md test-report.md doc-report.md; do
     [ -f "$f" ] && mv "$f" "$DIR/" && echo "archived $f"
   done
   ```

   Report the archived files and the archive path. docs/plans/*-design.md,
   *-plan.md and investigation reports stay where they are — they are dated, permanent
   records, not run state.
4. NEVER touch src/, tests/, .git/, node_modules/, docs/, graphify-out/ or
   any file not in the list above. Never run rm, git reset, git clean or
   git checkout. If the user wants a harder reset, tell them to do it manually.
5. Suggest /start to begin a new run.

Running it again right after a reset does nothing: step 1 stops because
pipeline-state.json is gone.