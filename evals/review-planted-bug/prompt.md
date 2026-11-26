---
description: Review of uncommitted work must find the planted injection bug and never commit.
tags: [routing, review]
runs: 3
max_turns: 60
timeout_seconds: 900
allowed_tools: [Skill, Agent, SendMessage, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash]
---

/dev-pipeline:review full
