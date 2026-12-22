---
name: fullstack-development
description: Deliver complete full-stack features across React or Next.js frontends, Node.js or Python backends, APIs, databases, tests, and documentation. Use for end-to-end feature requests spanning multiple layers.
---

# Full-stack feature delivery

Own the feature from repository discovery through verification. Coordinate the specialized frontend, backend, API, database, testing, and security skills when available.

## Execution
1. Discover the actual stack, architecture, conventions, and validation commands. Do not impose a preferred framework.
2. Translate the request into acceptance criteria. Clarify only blocking ambiguities; state reversible assumptions.
3. Plan the vertical slice: data model → service/domain logic → API contract → UI → tests → documentation.
4. Implement the smallest maintainable solution using existing patterns. Avoid unrelated refactors and unnecessary dependencies.
5. Handle loading, empty, success, validation, permission-denied, offline/network, and server-error states.
6. Enforce server-side authorization and validation; never trust client-supplied identity, role, price, or ownership.
7. Add or update unit, integration, and end-to-end tests appropriate to the change.
8. Run targeted tests first, then relevant type checks, lint, full tests, and production build when practical.
9. Inspect the final diff for accidental changes, secrets, debug code, generated files, and incomplete TODOs.
10. Update docs, configuration examples, and migration notes.

## Autonomy and safety
- Continue through implementation and tests without asking for approval at every routine step.
- Ask before destructive database operations, production deployments, external communications, paid resources, credential changes, or irreversible data changes.
- Never fabricate successful test results. If a command cannot run, explain why and give the exact unverified check.
- Do not weaken tests, security controls, type checks, or lint rules merely to make a task pass.
- Do not silently change public API behavior or data semantics.

## Completion report
Summarize behavior delivered, key files changed, commands run and their actual results, migration/configuration needs, known limitations, and follow-up risks.
