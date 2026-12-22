# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
