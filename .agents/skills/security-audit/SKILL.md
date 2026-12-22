---
name: security-audit
description: Review application code and changes for common web security flaws, unsafe data handling, authentication and authorization errors, secrets exposure, and dependency risks.
---

# Application security audit

## Threat-oriented review
Consider assets, trust boundaries, attacker-controlled inputs, privileged operations, and sensitive data flows.

Check relevant risks including:
- Broken access control, IDOR, insecure direct object references, and privilege escalation.
- Injection (SQL/NoSQL/command/template), XSS, CSRF, SSRF, path traversal, and unsafe deserialization.
- Authentication/session weaknesses, password handling, token storage, and rate limiting.
- CORS, security headers, cookie flags, TLS assumptions, and redirect validation.
- Secrets in source, logs, client bundles, fixtures, and error messages.
- File upload validation, content-type spoofing, size limits, and storage permissions.
- Dependency vulnerabilities and unsafe defaults.
- Sensitive data over-collection, retention, and exposure.

## Workflow
1. Map entry points and trust boundaries.
2. Trace user-controlled values to sensitive sinks.
3. Verify authorization at the server/data layer, not merely in UI.
4. Confirm mitigations with tests where feasible.
5. Prioritize findings by exploitability and impact; include file/line references and remediation.

## Safety
Do not exploit production systems, exfiltrate data, test credentials, or run destructive security tests. Use local/test environments and authorized scope only. Never print secret values.
