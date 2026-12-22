---
name: database-engineering
description: Design and modify relational or document data models, SQL queries, ORM mappings, indexes, migrations, transactions, and data access safely.
---

# Database engineering

## Workflow
1. Inspect the actual database, ORM, migration tool, naming conventions, and current schema.
2. Understand data ownership, cardinality, lifecycle, constraints, retention, and expected query patterns.
3. Prefer explicit constraints and referential integrity. Choose indexes based on query predicates, joins, ordering, and measured plans.
4. Use transactions for invariants spanning multiple writes. Consider isolation, locking, retries, and deadlocks.
5. Design migrations for deployed systems: backward-compatible expand/migrate/contract where needed; account for table size, locks, defaults, and rollback limitations.
6. Never run destructive migrations, truncate/drop production data, or execute irreversible data changes without explicit approval.
7. Avoid N+1 queries, unbounded scans, and fetching unused columns. Paginate large collections.
8. Keep credentials out of code and logs.

## Verification
Review generated SQL and migration plans. Run migration validation and tests against an isolated test database. Test constraints, duplicate/conflicting writes, rollback, and representative query performance.
