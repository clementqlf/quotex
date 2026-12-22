---
name: test-driven-development
description: Apply pragmatic test-driven development to features and bug fixes, creating focused failing tests first and verifying behavior at unit, integration, and end-to-end levels.
---

# Test-driven development

## Red-green-refactor
1. Inspect existing test framework, fixtures, factories, naming, and test commands.
2. Define behavior through observable examples, including boundary and failure cases.
3. Write the smallest test that demonstrates the requirement or current bug.
4. Run it and confirm it fails for the expected reason. If it fails for setup reasons, fix the test setup.
5. Implement the smallest production change to pass.
6. Run the focused test, then related tests.
7. Refactor while keeping tests green.
8. Add integration or browser-level coverage for cross-layer behavior when proportionate.

## Quality
- Test behavior, not private implementation details.
- Keep tests deterministic; control time, randomness, network, and external services.
- Prefer realistic fixtures and isolated databases.
- Avoid excessive mocking of the code under test.
- Test authorization, validation, empty states, retries, and error handling.
- Never change expected assertions simply to bless incorrect behavior.

## Report
State which tests were added, the command run, and the actual pass/fail result.
