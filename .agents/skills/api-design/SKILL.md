---
name: api-design
description: Design, implement, document, and evolve reliable REST or GraphQL APIs with validation, authorization, pagination, consistent errors, and compatibility.
---

# API design

## Contracts
- Inspect existing API conventions and clients before changing a contract.
- Define resource names, methods, request/response schemas, status codes, validation rules, and error shape.
- Use consistent naming and date/time formats. Document timezone semantics.
- Add pagination and filtering for potentially large collections; set safe limits.
- Distinguish authentication (who) from authorization (what they may do).
- Validate on the server and reject unknown or invalid fields where appropriate.
- Use idempotency for retryable operations with side effects when needed.
- Avoid leaking internal identifiers or sensitive fields.
- Preserve compatibility; version or deprecate breaking changes deliberately.

## Documentation and tests
Update OpenAPI/schema docs and examples. Test success, malformed input, missing authentication, insufficient permission, missing resource, conflicts, rate limits, and dependency errors.
