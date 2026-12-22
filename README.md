# Echo

> See with sound. Something in the dark is listening.

Echo is a tense, quiet stealth game for Android phones. You're in total darkness; every ping lights up the
cave around you in glowing lines, and tells the blind creatures exactly where you are.

**Status:** early development (milestone 0: project setup). Full design: [`docs/GAME_SPEC.md`](docs/GAME_SPEC.md).

## Play the latest build on your phone

_Coming in milestone 1: an installable debug APK from every CI run._

## How this project is built

Nothing needs to be installed on the developer's PC: every build, test and package runs in
[GitHub Actions](../../actions).

| Workflow | When | What |
|---|---|---|
| `ci.yml` | every push / pull request | lint, type-check, tests, web build (+ debug APK from milestone 1) |

## Tech

TypeScript (strict) · Phaser 4 · Vite 8 · Vitest · Capacitor 9 (Android) · ESLint + Prettier.
The game simulation (`src/sim`) is pure, deterministic TypeScript, so every level is tested by a bot that
plays it to the end.

## Licence & credits

All art and audio are generated in code for this project. Third-party assets and licences are listed in
[`CREDITS.md`](CREDITS.md). Privacy: [`PRIVACY.md`](PRIVACY.md).
