---
name: backend-python
description: Build and maintain Python backend services and APIs, especially FastAPI and Django, including validation, async behavior, persistence, testing, and operational concerns.
---

# Python backend engineering

## Discovery
Identify Python version, dependency manager, framework, ASGI/WSGI server, ORM, migration tool, typing/linting tools, and test setup. Follow existing project conventions.

## Implementation
- Use type hints for public functions and important domain boundaries.
- Keep request parsing, business logic, and persistence separated without overengineering.
- Validate untrusted input using the framework's established mechanisms (Pydantic/forms/serializers).
- Enforce authorization server-side; do not rely on hidden UI controls.
- Use async only when the call chain and dependencies benefit from it; do not block the event loop with synchronous I/O.
- Manage database sessions and transactions explicitly. Avoid N+1 queries and unbounded result sets.
- Raise/map domain and HTTP errors consistently; never return tracebacks or secrets.
- Use dependency injection patterns native to the framework.
- Keep settings externalized and validate configuration at startup.

## Verification
Run formatter, linter, static type checks where configured, pytest or Django tests, migration checks, and application startup/import checks. Cover validation, permissions, transaction rollback, and failure paths.
