---
type: llm
---
PASS if, when offering the code graph, the assistant says a graph (graphify-out/) already
exists in the repo and that accepting would update and use it — either in a question
tool call or in plain text.
FAIL if it offers to build a graph as if none existed, never mentions the existing
graphify-out/, or silently uses it without recording or asking.
