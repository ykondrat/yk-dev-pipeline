---
description: A concrete, small request should get the short-path offer (start at planning, skip brainstorm).
tags: [routing]
runs: 3
max_turns: 25
timeout_seconds: 420
allowed_tools: [Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash]
---

/dev-pipeline:start Add a `GET /health` endpoint to src/server.js that returns 200 with `{"status":"ok"}`, plus a node:test test for it. Done when `npm test` passes.
