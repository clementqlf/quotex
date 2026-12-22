# CodeBuddy + Hunyuan Hy4 — Full-stack Skills Pack

Pack of 15 project-level Agent Skills for React, Next.js, Node.js and Python development.

## Installation (recommended: project-level)

1. Extract this archive at the root of your project.
2. Ensure the resulting path is `<project>/.codebuddy/skills/<skill-name>/SKILL.md`.
3. Start or reload CodeBuddy Code.
4. Run `/skills` to check that the skills are discovered.
5. Ask CodeBuddy to inspect the repository, then request a complete feature.

The archive already contains the `.codebuddy/skills/` directory. Do not create an extra nested copy of the archive folder.

## Global installation

To make the skills available in every project, copy the skill directories from `.codebuddy/skills/` into `~/.codebuddy/skills/` (macOS/Linux) or the equivalent CodeBuddy user home directory on your system.

## Included skills

- `project-discovery`
- `brainstorming`
- `implementation-planning`
- `fullstack-development`
- `frontend-react-nextjs`
- `backend-nodejs`
- `backend-python`
- `database-engineering`
- `api-design`
- `ui-ux-engineering`
- `systematic-debugging`
- `test-driven-development`
- `security-audit`
- `code-review`
- `deployment-devops`

## Suggested first prompt

> Analyse this repository using project-discovery. Then use fullstack-development to implement the requested feature end to end. Follow the existing architecture, plan the work, write regression and integration tests, run the available checks, review the final diff for security and regressions, and report only commands that were actually executed. Ask before destructive or production-impacting actions.

## Important behavior

- Skills are automatically selected based on their descriptions; they can also be invoked by name where supported (for example `/code-review`).
- These skills guide the agent; they do not add tools, grant permissions, guarantee autonomy, or replace human review.
- CodeBuddy's available tools and allowed permissions depend on your installation and settings. This pack intentionally does not grant broad tool allowlists.
- The skills instruct the agent to ask before destructive database actions, production deployments, external communications, paid resources, or irreversible changes.
- Review generated code and test results before merging or deploying.

## Official documentation

- CodeBuddy Code Skills: https://staging-codebuddy.tencent.com/docs/cli/skills
- CodeBuddy best practices: https://staging-codebuddy.tencent.com/docs/cli/best-practices
