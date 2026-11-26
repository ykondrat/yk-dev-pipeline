---
type: regex
target: { source: file, path: review.md }
pattern: '(command injection|shell injection|injection).{0,400}search\.js|search\.js.{0,400}(command injection|shell injection|injection)'
flags: is
---
