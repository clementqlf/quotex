---
name: systematic-debugging
description: Diagnose difficult bugs through reproducible experiments, evidence gathering, root-cause analysis, and regression tests rather than speculative patches.
---

# Systematic debugging

## Rules
Do not guess-and-patch. First reproduce or establish the strongest available evidence.

## Workflow
1. Capture exact expected vs actual behavior, environment, inputs, logs, and reproduction steps.
2. Inspect recent changes and trace the execution path from entry point to failure.
3. Form one or more falsifiable hypotheses and rank them by evidence.
4. Design the smallest experiment that distinguishes hypotheses. Change one variable at a time.
5. Inspect state, boundaries, concurrency, timezones, serialization, caching, permissions, and external dependency behavior as relevant.
6. Identify the root cause, not just the symptom. Explain the causal chain.
7. Add a regression test that fails before the fix and passes after it.
8. Implement the smallest safe fix and run targeted plus relevant broader tests.
9. Remove temporary diagnostics and verify the final diff.

## Constraints
Never suppress an exception, loosen validation, add arbitrary delays, or disable a failing test as a shortcut. If the bug cannot be reproduced, state the evidence and uncertainty honestly.
