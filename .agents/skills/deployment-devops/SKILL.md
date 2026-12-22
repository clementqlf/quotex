---
name: deployment-devops
description: Prepare applications for reliable local development, containers, CI/CD, observability, configuration, and deployment across Node.js and Python services.
---

# Deployment and DevOps

## Discovery
Inspect existing hosting, Docker/Compose, CI provider, runtime versions, environment configuration, secrets handling, health checks, and release process.

## Implementation
- Keep local, test, staging, and production configuration distinct.
- Provide safe `.env.example` files containing placeholders only; never commit real secrets.
- Use reproducible dependency installs and lockfiles.
- Build minimal, non-root containers where Docker is already used or requested.
- Add health/readiness checks that verify dependencies appropriately without exposing sensitive details.
- Make startup, shutdown, migrations, and background worker lifecycle explicit.
- Configure structured logs and operational signals; redact sensitive values.
- Use CI stages for install, lint, type-check, tests, build, and security/dependency checks as appropriate.
- Make deployments repeatable and rollback-aware.

## Safety
Never deploy, alter production infrastructure, rotate credentials, or run production migrations without explicit authorization. Do not assume a cloud provider or invent environment values.

## Verification
Validate configuration, container builds, health checks, and CI syntax locally where possible. Clearly state what remains unverified without access to the target environment.
