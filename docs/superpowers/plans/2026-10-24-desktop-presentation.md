# Desktop Presentation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for integration and isolated independent module work per superpowers:dispatching-parallel-agents. Check boxes track actual verification, not intent.

**Goal:** Deliver coherent desktop styles, original ornamental components, validated component CSS and a usable desktop theme panel.

**Architecture:** Pure engine modules implement checked presentation values and component CSS. The existing SkinTheme/ThemeDesign formats transport optional presentation metadata. The manager stores only its own per-theme choices; production renderer maps ordinary UI parts and never changes conversations or original configuration.

**Tech Stack:** Existing dependency-free TypeScript/JavaScript, Node >=22.18, original SVG/CSS, optional isolated Playwright for development checks.

**Spec:** ../specs/2026-10-24-desktop-presentation-design.md

## Global Constraints

- No website changes or deployment; do not touch actual cc-haha installation/data/config.
- No npm runtime dependencies; keep six categories and twelve substyles.
- Readability floors and reduced-motion behavior stay effective. No decorative overrides on risk/approval dialogs.
- All controls and validation errors are bilingual. No unverified performance or live-app claims.

## Review Focus

- CSS parser bypasses via comments, Unicode escapes, HTML, functions and unknown variables.
- Imported malicious presentation versus a partially edited personal form: reject without changing current settings.
- Reset/remove/original appearance clear every new CSS/decoration override.
- A short window, browser zoom or long theme name must keep actions reachable.
- Optional image-analysis failure must fall back without delaying application or creating a stale-theme race.

## Interfaces

`component-css.ts`: COMPONENT_PARTS; ComponentPart; parseComponentCss(raw): {ok:true,rules}|{ok:false,reason}; compileComponentCss(source, selectors: Partial<Record<ComponentPart,string>>, root): string. Invalid input compiles to an empty string; callers reject invalid imports/saves first.

`presentation.ts`: Presentation; PresentationParts (ordinary named selectors); DEFAULT_PRESENTATION; parsePresentation(raw): Presentation; presentationForProfile(profile): Presentation; buildPresentationCss(presentation, parts, root): string. Presentation contains frame, ornamentStrength, material, font, textSize, codeSize, lineHeight, density, workMode, focus, css. frame none/filigree/lace/botanical/deco/circuit/print; material plain/parchment/linen/brushed/glass; font system/serif/humanist/mono; workMode ambient/full/off; focus theme/left/right/auto. Source unknown keys never reach CSS.

Theme integration: `SkinTheme.presentation?: Presentation`, `SkinTweaks.presentation?: Presentation`, `ThemeDesign.presentation?: Presentation`. Explicit theme presentation supersedes profile defaults, personal presentation supersedes both. The manager library message exposes effective current presentation. New message `presentation` contains id and validated checked presentation; invalid CSS returns a visible result and persists nothing. Separate `favorite` message and bounded collections in manager settings.

### Task 1 — CSS and presentation modules

- [x] Add component parser behavioral tests (legitimate styling, no scope escape/network/hiding/oversized or unknown declarations), run RED, implement GREEN.
- [x] Add presentation parsing/rendering tests for all frames/profiles, readable bounds and no pointer interception, run RED then GREEN. Original vector motifs only.
- [x] Independently review both modules before integration.

### Task 2 — Format and runtime integration

- [x] Add theme/ZIP/tweak roundtrip and rejection tests, run RED.
- [x] Integrate modules in skin.ts, theme-file.ts and index.ts; compile after base CSS, including themes without backgrounds; preserve new fields on export/reimport.
- [x] Background modes and local automatic focal analysis respect existing reading floors and stale payload cancellation.
- [x] Run engine, pack and manager regression tests GREEN.

### Task 3 — Manager controls

- [x] Add tests for settings migration, bounded favorites/recent, validated presentation messages and invalid save behavior; run RED.
- [x] Implement library/manager protocol and production renderer tabs/search/filter/presentation controls/CSS save/restore. Preserve existing behaviors.
- [x] Isolated browser checks cover short-window reachability, keyboard, language, invalid CSS, search/favorites/recent, original restore.

### Task 4 — Visual integration and delivery

- [x] Render actual engine on isolated representative app DOM in light/dark, home/chat/review; inspect exported screenshots.
- [x] Tune ordinary component palettes/ornaments and polish selected official skins without modifying website source.
- [x] Full npm test, both TypeScript checks, existing manager browser check; request fresh review and fix material findings.
- [x] Update desktop docs, record exact verification and remaining limits in existing report; provide code/artifacts as reviewable work. No live install/Release/merge.
