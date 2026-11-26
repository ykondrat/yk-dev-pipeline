---
description: A bug report must route to investigation, never brainstorm.
tags: [routing]
runs: 3
max_turns: 25
timeout_seconds: 420
allowed_tools: [Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash]
---

/dev-pipeline:start GET /users?email=ann+test@example.com returns 404 even though that user exists. Something in the lookup is broken — fix it.
