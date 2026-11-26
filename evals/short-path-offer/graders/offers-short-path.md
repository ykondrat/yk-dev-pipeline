---
type: regex
target: trace
flags: i
pattern: '(start at planning|skip brainstorm|short path)'
---

The offer may come as an AskUserQuestion call or, in sessions without that tool (eval
runs), as plain text — so match the trace, not a single tool.
