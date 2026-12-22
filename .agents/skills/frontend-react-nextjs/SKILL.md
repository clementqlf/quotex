---
name: frontend-react-nextjs
description: Build and maintain production-quality React and Next.js interfaces, including App Router, Server and Client Components, forms, data fetching, state, accessibility, and performance.
---

# React and Next.js engineering

## Before coding
- Detect the installed React/Next.js versions, router mode, styling system, component library, form/state/data-fetching libraries, and project conventions.
- Follow the repository's existing architecture. Do not migrate Pages Router to App Router or replace libraries unless requested.
- Check whether a component can remain a Server Component; add `use client` only when browser APIs, state, effects, or event handlers require it.

## Implementation
- Prefer semantic HTML, small composable components, explicit props, and clear separation of UI from domain logic.
- Keep secrets and privileged operations server-side. Validate all inputs on the server even when client validation exists.
- Handle loading, empty, error, success, and disabled states. Use framework-native loading/error boundaries where appropriate.
- Avoid unnecessary client-side JavaScript, waterfalls, duplicate fetching, unstable effects, and premature global state.
- Use stable keys; avoid array indexes for reorderable lists.
- Build accessible forms and controls: labels, keyboard interaction, focus visibility, error association, and meaningful announcements.
- Optimize images and fonts with framework-supported features; avoid layout shift.
- Respect responsive design, reduced motion, color contrast, and localization.

## Verification
Run the project's formatter, lint, type-check, relevant component/unit tests, and production build. Add tests for interaction and accessible behavior. Inspect browser console and network failures when browser tooling is available.

## Review checklist
Check hydration mismatches, server/client boundary errors, caching/revalidation behavior, authorization leaks, unsafe HTML, XSS, route loading states, and bundle impact.
