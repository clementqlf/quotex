# Quotex Make preview

This directory contains the Vite web project connected to Figma Make. It keeps its original assets and dependencies separate from the Expo app at the repository root. The Expo app and its normal npm commands are unchanged.

From the repository root, run `.figma/make/install` to install the preview dependencies and `.figma/make/dev` to serve it on port 3000 (or `$PORT`). To check and build it, run `pnpm --dir .figma-preview exec tsc --noEmit` and `pnpm --dir .figma-preview build`.
