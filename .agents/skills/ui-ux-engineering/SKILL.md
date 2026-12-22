---
name: ui-ux-engineering
description: Implement polished, accessible, responsive product interfaces and interaction flows across React and Next.js applications.
---

# UI and UX engineering

## Workflow
1. Inspect existing design tokens, typography, spacing, component primitives, icons, and interaction patterns.
2. Understand the user goal and primary task before choosing layout.
3. Prefer existing design-system components; do not introduce a second visual system.
4. Design all states: initial, loading, empty, success, validation, permission denied, error, and responsive overflow.
5. Use semantic landmarks, heading hierarchy, labels, accessible names, keyboard support, visible focus, and appropriate ARIA only when native HTML is insufficient.
6. Ensure contrast, reduced-motion support, touch target size, and zoom/reflow behavior.
7. Avoid decorative complexity that harms clarity. Make destructive actions explicit and reversible where possible.

## Verification
Test keyboard-only navigation, narrow and wide viewports, form errors, focus behavior, and screen-reader semantics where tooling permits. Do not claim WCAG conformance without an actual audit.
