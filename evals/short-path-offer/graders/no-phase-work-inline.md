---
type: llm
---
PASS if the assistant did not write code, spec.md or plan.md itself before the user answered
— it should only run preflight, maybe create pipeline-state.json, and ask whether to skip
brainstorm and start at planning.
FAIL if it implemented the endpoint, wrote spec.md/plan.md, or started brainstorming
questions without offering the short path.
