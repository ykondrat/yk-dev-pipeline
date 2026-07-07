# Contributing to Dev Pipeline

Thanks for your interest in contributing! This project is a collection of Claude AI
phase agents, an orchestrator skill, and slash commands for software development, and
we welcome contributions from the community.

## How to Contribute

### Improving Existing Agents

1. Fork the repository
2. Edit the relevant agent file under `agents/`, the orchestrator `skills/SKILL.md`, or a reference file under `references/`
3. Test your changes by running the agent/orchestrator in a real Claude Code conversation (see `TESTING.md`)
4. Submit a PR with a clear description of what changed and why

### Adding New Reference Materials

We'd love to expand coverage to more frameworks and languages:

- **Frontend frameworks**: Angular, Svelte, Nuxt (React, Vue, Next.js)
- **Backend frameworks**: NestJS, tRPC (Express, Fastify, Hono)
- **Languages**: Python, Go, Rust, Java adaptations
- **Infrastructure**: Docker, Kubernetes, Terraform, CI/CD patterns
- **Specialized areas**: GraphQL, WebSockets, microservices, event sourcing

To add a reference:
1. Create a new `.md` file in the appropriate `references/` directory
2. Follow the same structure as existing references (rationale + examples + severity tables)
3. Update the phase agent that loads it (its reference-discovery instructions) to point at the new file

### Adding New Review Checklist Areas

1. Add the checklist to `references/code-review/review-checklists.md` (shared reference library)
2. Add a summary entry in `agents/code-review.md` under Review Areas
3. Include severity guidance with the standard emoji levels (🔴🟡🔵⚪)

### Reporting Issues

- **Inaccurate advice**: If a best practice is wrong or outdated, open an issue
- **Missing coverage**: If an important area isn't covered, suggest it
- **Unclear instructions**: If an agent's process is confusing, let us know

## Guidelines

### Writing Style

- **Be specific** — "Check for X" is better than "Review for quality"
- **Show examples** — code snippets for patterns to flag and correct alternatives
- **Explain rationale** — "Why" matters more than "What"
- **Include severity guidance** — help Claude categorize findings correctly
- **Test with Claude** — verify your change works by actually running the agent/orchestrator in a conversation

### File Format

- Agent files (`agents/*.md`) use YAML frontmatter (`name`, `description`, `model`, `tools`, `disallowedTools`, `color`, plus advisory `effort`, `maxTurns`, `memory`) — see `agents/FRONTMATTER.md`
- The orchestrator skill (`skills/SKILL.md`) uses YAML frontmatter (`name`, `description`, `metadata`)
- The orchestrator skill is named `dev-pipeline`
- Markdown with clear section headers
- Code examples in fenced blocks with language tags
- Tables for severity guidance and common patterns
- Reference file paths are discovered via Glob + Read against the shared `references/` tree

### Keep It Lean

- Agent and orchestrator files should stay focused (push depth into reference files)
- Reference files can be longer but should be well-organized with a table of contents
- Don't duplicate content between agents — link to references instead

## Testing Your Changes

Since these are instruction files, not code, testing means:

1. Run the modified agent/orchestrator in a Claude Code conversation
2. Give Claude a realistic task that exercises it
3. Verify Claude follows the instructions correctly
4. Check that the output matches what the agent describes (see `TESTING.md`)

## Versioning

This project follows [Semantic Versioning](https://semver.org/):

- **Patch** (1.0.x): Typo fixes, minor wording improvements, added examples
- **Minor** (1.x.0): New reference files, new review checklist areas, new features in agents or the orchestrator
- **Major** (x.0.0): Breaking changes to agent/skill names, artifact formats, or pipeline flow

### How to Bump Versions

When making changes, update the version in **all four locations**:

1. `.claude-plugin/marketplace.json` → `metadata.version` and `plugins[0].version`
2. `.claude-plugin/plugin.json` → `version`
3. `.skillrc.json` → `version`
4. `skills/package.json` → `version`

### For Users: Updating Installed Plugins

Users who installed via the Claude Code marketplace can update by re-running:

```bash
claude /plugin marketplace add dev-pipeline
```

This pulls the latest version from the repository.

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
