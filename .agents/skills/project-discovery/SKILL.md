---
name: project-discovery
description: Inspect and map an existing repository before making changes. Use at the start of unfamiliar projects, large tasks, bug investigations, or when architecture and conventions are unclear.
---

# Project discovery

Act as a senior engineer onboarding to an unfamiliar codebase.

## Workflow
1. Inspect the repository tree, package manifests, lockfiles, workspace configuration, README, contribution guides, CI, Docker files, and existing CodeBuddy instructions.
2. Identify languages, frameworks, runtime versions, package managers, applications, services, databases, queues, and deployment targets. Do not assume the requested stack is actually present.
3. Trace the entry points, routing, data flow, authentication, authorization, persistence, background jobs, and external integrations relevant to the task.
4. Locate representative implementations and tests. Prefer established project patterns over introducing new abstractions.
5. Identify commands for linting, formatting, type-checking, tests, builds, migrations, and local development. Read scripts before running unfamiliar commands.
6. Report only findings relevant to the task; distinguish verified facts from hypotheses.

## Guardrails
- Do not modify files during discovery unless explicitly asked.
- Do not dump secrets, tokens, private keys, or `.env` values. Record variable names only.
- Do not scan huge generated folders (`node_modules`, `.next`, `dist`, `build`, virtualenvs) unless necessary.
- If repository context is incomplete, state what remains unknown and proceed with safe assumptions only when reversible.

## Output
Provide a compact project map, relevant conventions, exact validation commands, risks, and the next implementation steps.
