---
name: backend-nodejs
description: Implement and maintain Node.js and TypeScript backend services, REST or GraphQL endpoints, workers, integrations, validation, observability, and error handling.
---

# Node.js backend engineering

## Discovery
Identify runtime and package manager, framework (for example Express, Fastify, NestJS, Next.js route handlers), module system, validation library, ORM, logging, and test conventions.

## Design and implementation
- Keep transport/controller, application/service, domain, and persistence responsibilities clear in proportion to project complexity.
- Validate untrusted input at boundaries with the project's established schema library.
- Use typed request/response contracts and explicit error mapping. Never expose stack traces, SQL, secrets, or internal details to clients.
- Enforce authentication and authorization on the server for every protected operation and resource.
- Use parameterized database operations and transactions for multi-step invariants.
- Handle async errors, timeouts, cancellation, retries, and idempotency deliberately.
- Avoid blocking the event loop; use streams or bounded concurrency for large workloads.
- Keep configuration in environment variables or the project's config system; validate required configuration at startup without printing secret values.
- Add structured logs and useful metrics while excluding credentials and sensitive personal data.

## Verification
Run type checks, lint, unit/integration tests, and build. Test invalid payloads, authorization boundaries, not-found cases, conflict cases, and dependency failures.
