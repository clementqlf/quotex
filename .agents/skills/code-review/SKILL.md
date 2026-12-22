---
name: code-review
description: Perform evidence-based reviews of diffs, pull requests, and implementation changes, prioritizing correctness, regressions, security, performance, and maintainability.
---

# Code review

Review the change, not the author's style preferences.

## Workflow
1. Read the task/acceptance criteria and inspect the complete diff, including surrounding code.
2. Trace changed behavior through callers, data models, API contracts, and UI states.
3. Check correctness, edge cases, error handling, authorization, concurrency, data integrity, performance, accessibility, and compatibility.
4. Inspect tests for meaningful assertions and missing cases.
5. Run relevant checks when possible; distinguish static observations from executed verification.
6. Report only actionable findings. Each finding should include severity, file/line, impact, reproduction or scenario, and a concrete fix.
7. Separate blockers from suggestions. If no findings are found, say so and list remaining verification gaps.

## Severity
- Critical: likely compromise, data loss, or broad outage.
- High: serious security or correctness defect affecting important flows.
- Medium: meaningful defect with limited scope or workaround.
- Low: minor defect or maintainability concern.

Do not invent findings, nitpick formatting already handled by tooling, or approve solely because tests pass.
