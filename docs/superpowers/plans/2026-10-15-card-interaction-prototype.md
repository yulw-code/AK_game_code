# Card Interaction Prototype Implementation Plan

> **For agentic workers:** Execute inline with superpowers:executing-plans; use test-driven-development for the state contract and verification-before-completion for the browser acceptance checks.

**Goal:** Deliver a locally playable card interaction prototype with fan layout, hover inspection, drag/drop, return animation, drawing, and a ten-card hand limit.

**Architecture:** Classic browser scripts expose a small immutable state API, a data catalog, and a DOM interaction controller. All assets are local SVG/CSS. No bundler, install, network service, or external font is required.

**Tech Stack:** HTML, CSS, JavaScript, SVG, browser test runner.

**Spec:** `docs/superpowers/specs/2026-10-15-card-interaction-prototype-design.md`

## Global Constraints

- Run directly from `prototype/index.html`, including with the file protocol.
- Initial hand: 5; maximum hand: 10; only one active drag.
- Data/state contain no DOM references. Demonstration effects do not claim to implement official rules.
- Handle pointer cancel, loss of focus, resize, reduced motion, and empty deck.
- Preserve existing research files and do not publish changes.

## Task 1: Card state contract

Files: `prototype/game-state.js`, `prototype/tests/game-state.test.js`, `prototype/tests/game-state.test.html`.

Interface: `CardGame.create(ids)`, `CardGame.reduce(state, action)`; actions `draw`, `begin` with `id`, `cancel`, `play`, `reset`. State: `deck`, `hand`, `played`, `dragging`, `notice`.

- [ ] Write browser/Node compatible tests that call this API with a literal 12-card fixture. Assert drawing transfers IDs, ten-card cap, empty-deck behavior, drag guards, exactly-once play, cancellation, reset, and no mutation of previous state.
- [ ] Run tests using Node's VM via the available JavaScript runtime; observe missing API failures.
- [ ] Implement the API with fresh arrays and reject invalid or concurrent actions without losing IDs.
- [ ] Run the same tests until all pass.

## Task 2: Playable presentation

Files: `prototype/index.html`, `prototype/styles.css`, `prototype/cards.js`, `prototype/app.js`, `prototype/assets/cards.svg`, `prototype/README.md`.

Interfaces: data catalog `DemoCards`; controller consumes `CardGame` and derives the rendered hand from its state. Pointer coordinates are visual-only; play commits exactly once through the reducer.

- [ ] Create five card themes and twelve distinct card instances with name, cost, type, description, accent and art fields; clearly mark demonstration content.
- [ ] Create the industrial tabletop, play zone, hand tray, draw deck, reset and motion controls, and bounded event log.
- [ ] Bind pointer capture, hover/focus, valid-zone detection, drag cancellation, and keyboard play/cancel. Recompute fan geometry on resize.
- [ ] Animate drawing from the deck, return to the hand, success impact, and played-card placement using local assets. Cancel active animations before reset.
- [ ] Document direct-open usage, keyboard controls, tests, and the distinction between prototype and official game rules.

## Task 3: Browser acceptance and handoff

- [ ] Start a localhost static server for inspection and open the prototype.
- [ ] Verify initial layout, hover, drawing, valid drop, invalid return, cancellation, reset, full hand, and empty deck.
- [ ] Run the browser test page and JavaScript syntax checks.
- [ ] Inspect narrower window and reduced-motion behavior where browser tooling allows.
- [ ] Check Git diff and document actual verification limitations. Show the finished artifact to the user.

No dependencies need installation. Work proceeds in the current checkout on a dedicated feature branch, preserving the user's visible project location.
