# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Milestone 2: core simulation with simple graphics

#### Added

- Pure, deterministic simulation (`src/sim`), stepped 60 times a second:
  - player movement with sneak, walk and run paces and sliding collision against walls
  - echo pulse: tap for a small ping, hold to charge a big one, with a 0.6 s cooldown
  - pulses light up the wall pieces in line of sight as the ring reaches them; walls behind walls stay dark
  - noise events: footsteps and pings, heard in the open, around corners, or through walls (each wall
    halves the radius)
  - **Listener** creature: patrols; walks to what it heard; searches for 4 s; returns. Revealed as a red
    silhouette when a ring passes over it. Catching, quick restart, exit.
  - A* pathfinding and a bounded walking-distance search
- Level JSON format with a validator (exit reachable, patrols valid, twist and par present) and scripted
  **bot routes**; a test plays every level's route to the end.
- First playable test level, *The Pillar Hall*.
- Game scene:
  - floating joystick (anywhere on screen; the knob colour shows the pace)
  - sonar button with a charge ring and haptic ticks while charging (feedback from the M1 test)
  - wall reveal with a fading "memory" outline; footstep ripples (white for you, red for creatures)
  - catch flash, camera shake and haptics; escape result
  - pause button, Back button, pause on background
  - keyboard controls for the web preview
- "How to play" section in the README.
- Diagnostics moved into the pause menu. In the browser preview, `?diag` opens it.

### Milestone 1: Android pipeline

#### Added

- Capacitor 9 Android project (`android/`, generated in CI by a one-time bootstrap workflow): compile/target
  SDK 37, min SDK 26, Android Gradle Plugin 9.4.1, Gradle 9.8.2, Java 21. Plugins: app, haptics, preferences,
  splash screen, status bar, keep awake.
- Debug builds: `com.soumyadeepb1992.echo.debug`, named "Echo Dev", signed with a stable debug key (repository
  secret) so updates install in place; version `0.1.0-dev.<run>`.
- CI builds the debug APK on every push and pull request and uploads it unzipped; pushes to `main` refresh the
  **debug-latest** pre-release. GitHub Pages web preview.
- Portrait lock, 120 Hz request, true-black launch screen and window, Echo adaptive icon (with monochrome layer).
- Diagnostics scene: FPS, display refresh rate, pixel ratio, safe-area insets, tap/hold pings with haptics,
  back-button exit dialog, pause on background and resume into a pause menu.
- Diagnostics show the device, supported refresh rates, current display mode and power-saving state
  (app-local `DisplayInfo` plugin).

#### Fixed

- The app stayed at 60 Hz on the Galaxy S25 Ultra. It now also requests 120 Hz through the window's
  preferred refresh rate and a high frame-rate vote on the WebView (Android 15+).

#### Verified on device (2026-12-22)

- Galaxy S25 Ultra (SM-S938Q, Android 17 / API 37, 1080×2340): installs as Echo Dev and updates in place;
  WebGL; **120 fps at 120 Hz**; sim steady at 60 ticks/s; safe areas top 35 / bottom 48 (3-button navigation);
  tap and hold haptics; back-button dialog; pause on background and resume into the pause dialog.

### Milestone 0: project setup

#### Added

- Project scaffold: TypeScript 6 (strict), Phaser 4.3, Vite 8, Vitest 5, ESLint 10 + Prettier.
- Pure simulation core: seeded RNG (`sfc32`/`cyrb128`, golden-value tested) and a fixed 60 tick/s timestep
  that runs identically at 60 Hz and 120 Hz.
- Lint and type-check guardrails that keep `src/sim` free of Phaser, DOM, wall-clock time and `Math.random`.
- Service interfaces for Phase 2 accounts: `AuthService`, `ProfileService`, `ProgressStore`, plus username
  rules, best-of progress merging and the Daily Dive streak logic, all with tests.
- Placeholder scene: true-black screen with a sonar ring on tap, rendered at device pixel ratio.
- CI workflow (`ci.yml`): install, lint, type-check, format check, tests, web build.
- `CLAUDE.md` (architecture + safety rules), `.claude/settings.json` deny rules, README skeleton, credits,
  privacy policy draft.

#### Changed

- Spec renamed to `docs/GAME_SPEC.md` and updated with the player-experience priorities, Daily Dive in v1,
  shareable result cards, one-twist-per-level, feel-first milestone order and the local signing-key decision.
