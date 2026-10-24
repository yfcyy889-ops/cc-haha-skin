# Web Presentation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for integration; superpowers:dispatching-parallel-agents for independent preview/editor work and a fresh final review.

**Goal:** Make the desktop presentation options editable, visible and lossless across the website.
**Architecture:** Existing dependency-free ThemeDesign/Presentation contract carries committed appearance. Studio persists a separate unapplied CSS draft. Shared preview uses engine-generated CSS under per-preview roots; catalog/API summaries transport the same optional object.
**Tech Stack:** Existing vanilla HTML/CSS/JS, TypeScript engine/API, Node24, isolated Playwright, existing Cloudflare Worker/D1/R2.
**Spec:** ../specs/2026-10-24-web-presentation-design.md

## Global Constraints
- No framework or new runtime dependency; preserve current workbench and concise bilingual copy.
- Do not access actual cc-haha installation/data or read credentials.
- No unsafe CSS/DOM roots, no database migration, no overwrite of original worktrees or force-push.
- Deployment reuses the existing workers.dev site and persistent resources; no domain purchase or automatic PR merge.

## Review Focus
- A raw unapplied CSS edit cannot disappear on re-render, reload, undo or language changes.
- Downloads/copy/submission cannot silently omit pending CSS.
- A gallery theme's CSS must not change another preview or site controls.
- Old catalog/API/drafts without presentation must remain usable.
- Runtime image analysis failure or stale completion must not affect another theme's focus/readability.

### Task 1 — Shared preview (independent)
Files: apps/web/shared/preview.js; targeted preview checks/tests.
- [x] Add presentation, variant options to paintPreview; derive defaults from profile.
- [x] Use original engine ornaments/material/type/component CSS with per-preview scope and lifecycle cleanup.
- [x] Adapt background workMode/focus, ordinary text/code styles and readonly fixture protection.
- [x] Verify actual styling, same-page isolation and safe state reset (RED→GREEN).

### Task 2 — Studio UI and persistence (independent)
Files: apps/studio/index.html, apps/studio/src/main.js, apps/web/shared/i18n/en.js (editor strings).
- [x] Add parts tab, keyboard stage navigation, concise bilingual controls with the fixed IDs in spec.
- [x] Add committed presentation + separate cssDraft state; preview graphical edits, explicit checked CSS application and clear errors.
- [x] Preserve values in history/drafts/import/design/pack; block all export/copy/submit paths while CSS differs from applied.
- [x] Verify control values and state transitions with browser behavioral checks.

### Task 3 — Transport and regression (root)
Files: scripts/build-site.mjs, apps/api/src/checks.ts, apps/api/src/app.ts, apps/web/assets/site.js, apps/web/assets/submit.js, targeted API tests, scripts/check-web-presentation.mjs.
- [x] Add server/public payload regression tests RED; forward optional presentation without schema/data migrations GREEN.
- [x] Pass variant/presentation at every preview entry; build catalog retains field.
- [x] Add end-to-end tests for applied/pending CSS, ZIP/IndexedDB/remix/undo, real styles, English/mobile and preview isolation.

### Task 4 — Verify, review, deploy
- [x] Run Node24 full tests + TypeScript; website/check-style/workbench suites as relevant.
- [x] Read screenshots; independently review entire change and fix confirmed defects.
- [ ] Commit, fast-forward existing website branch, update PR #10 and attach; preserve main merge authority for user.
- [ ] Deploy through existing Cloudflare setup, confirm version and exact assets; anonymous live feature smoke and document remaining OAuth limits.
- [ ] Update existing report with evidence, source paths/commits, failure resolutions, known limits and next step.
