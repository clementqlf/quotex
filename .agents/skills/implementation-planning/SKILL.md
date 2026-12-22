---
name: implementation-planning
description: Create a sequenced, dependency-aware implementation plan for multi-file features, refactors, migrations, or risky changes before editing code.
---

# Implementation planning

Create a plan that can be executed and verified.

## Workflow
1. Confirm the requirements and acceptance criteria; inspect the code paths involved.
2. Break work into small steps with explicit files/modules, dependencies, and expected outcomes.
3. Plan schema/API changes before consumers; plan shared types/contracts before UI integration.
4. Include tests alongside each behavior, plus migration, rollback, observability, and documentation work where relevant.
5. Identify risky assumptions, compatibility constraints, feature flags, and data-loss hazards.
6. Prefer incremental changes that keep the application runnable.
7. Define a verification command for every meaningful step.

## Output
List ordered tasks, files likely to change, test strategy, risks, and completion criteria. Keep the plan proportional: do not create ceremony for a one-line fix. Wait for approval when the user asks for a plan-only response or when the change is destructive or externally consequential.
