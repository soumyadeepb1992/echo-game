# CLAUDE.md: working on Echo

Echo is a portrait Android stealth/sonar game (Phaser 4 + TypeScript + Vite, wrapped with Capacitor 9).
**`docs/GAME_SPEC.md` is the source of truth.** Read it before changing anything, and update it (and its
Decisions log) whenever a design decision changes.

## Safety rules (from the developer; these override everything else)

- Default branch is `main`. Normal pushes to `origin main` are fine. **Never** force-push, delete remote
  branches or tags, or rewrite published history.
- **Ask the developer first** before: pushing any git tag; creating, editing or deleting a GitHub release;
  running `keytool`; or any `gh` command that changes repo settings, visibility, secrets or permissions.
  Read-only `gh` commands (`run list/view/download`, `release view`, `api` GETs) are fine.
- `adb` is allowed only for `adb devices`, `adb logcat`, and `adb install -r` of this project's APKs
  (`com.soumyadeepb1992.echo` and `com.soumyadeepb1992.echo.debug`).
- Never use `aws`, `sam` or any other cloud CLI in this project. Never use `fastboot`.
- No global installs of any kind (`npm -g`, pip, winget, choco, …). npm only inside this project folder.
- Network: only GitHub, the npm registry, and the official Gradle / Android (Google Maven) / Maven Central
  repositories.
- Never commit secrets: keystores, passwords, `.env` files. Signing keys live **outside** the repo in
  `D:\Soumyadeep\personal\ECHO-keys\` and only reach CI as GitHub Actions secrets.
- `.claude/settings.json` enforces part of this with permission deny rules; keep it in sync.

## The "nothing installed locally" rule (spec 2.3)

- The developer does not want new tools on their PC and must never be asked to run `npm`, `npx`, `gradle`
  or `keytool`. All building, testing and packaging happens in **GitHub Actions**; CI is the source of truth.
- This PC already has Node 22.11, Java 11 and the GitHub CLI (`/d/dev/gh/bin/gh`, signed in). Claude may run
  **project-local** `npm install`, lint, type-check, tests and the web build here for fast feedback.
- Node 22.11 is below Vite 8's floor (22.12), so npm skips rolldown's Windows binary. After a fresh local
  `npm install`, run `npm install --no-save --force @rolldown/binding-win32-x64-msvc@<version in lockfile>`
  (project-local, does not touch the lockfile). CI uses Node 24 and doesn't need this.
- Capacitor 9's CLI needs Node 24, so `cap sync` only runs in CI. `android/` was generated once by a
  bootstrap workflow (since removed) and is committed; edit it directly. Files marked "DO NOT EDIT"
  (`capacitor.build.gradle`, `capacitor.settings.gradle`) are rewritten by `cap sync`; commit any change CI's
  sync would make (add a plugin locally with npm, then mirror the generated lines).
- Read CI results yourself with `gh run list` / `gh run view --log-failed`; don't ask the developer to paste
  logs unless `gh` fails.

## Architecture rules

- `src/sim/`: pure TypeScript simulation: world, movement, noise, creatures, pulses. **No Phaser, no DOM,
  no Capacitor, no wall-clock time, no `Math.random`.** Enforced by ESLint (`no-restricted-*` rules) and by
  `tsconfig.sim.json` (type-checks `src/sim` with no DOM lib).
- The sim runs on a **fixed timestep** (`src/sim/fixedTimestep.ts`, 60 ticks/s) independent of the 60/120 Hz
  display, with a **seeded RNG** (`src/sim/rng.ts`). Same seed + same inputs = same result, always.
  Don't change the RNG algorithm: golden-value tests guard it (it would change every Daily Dive and replay).
- `src/game/`: Phaser scenes, rendering, effects; turns input into sim actions and draws sim state
  (interpolated with `FixedTimestep.alpha`).
- `src/ui/`: menu screens (`src/ui/scenes/*`, on the `UiScene` base: buttons, Back, fades, capture),
  the result card, settings rows and **`strings.ts`: every player-facing word goes through `t()`**.
  `src/services/`: AuthService, ProfileService, ProgressStore, audio,
  haptics. Game code talks to services only through their interfaces, so Supabase (milestone 9) slots in
  behind `VITE_AUTH_BACKEND` without rewrites.
- `src/levels/`: level JSON + bot routes. **Every level ships with a bot route that a test plays to
  completion**, and every level has a `twist`. Daily Dive levels are generated with their own bot route
  (`src/sim/daily.ts`; `tests/sim/daily.test.ts` plays 365 days; capture with `daily=YYYY-MM-DD`).
  Tile legend and fields: top of `src/sim/level.ts`. Every level has 3 fireflies, passes `validateLevel`
  and its bot route on several seeds (`tests/sim/levels.test.ts`); the route must collect all 3 fireflies
  within par (three stars possible). Add a "twist matters" case there (the route without the key move
  gets caught). `goto` steps with `"find": true` walk the shortest dry path. Optional level fields:
  `startStones`, `flood`, `pingLimit`, `echo`. The map shows 5 levels per zone page (ids `zN-…`). The
  capture shots name levels with `level=N` (1-based); `screen=map&zone=N` picks a map page.
- High-DPI: Phaser 4 has no `resolution`; the canvas is sized in device pixels with `Scale.FIT` and scenes
  zoom their camera by `registry.get('renderScale')` (see `src/game/viewport.ts`).
- Strings shown to players go through `t()` in `src/ui/strings.ts` (add the key there).
- Scenes are started by key (`'Menu'`, `'Game'`, `'Map'`, …), never by class name: the production build
  shortens class names. `src/main.ts` picks the first scene (first launch → `Game`, later → `Menu`).

## Commands (run by CI; Claude may run them locally)

| Command | What |
|---|---|
| `npm run lint` | ESLint (type-aware) |
| `npm run typecheck` | `tsc` for the app, then for `src/sim` without DOM |
| `npm run format:check` / `npm run format` | Prettier (Markdown is not auto-formatted) |
| `npm test` | Vitest (`tests/**/*.test.ts`) |
| `npm run build` | Vite web build into `dist/` |
| `npm run check` | All of the above |
| `npm run audio-levels` | Measures every sound as a phone speaker plays it (>250 Hz); fails if one is below its minimum |
| `npm run capture` | After `npm run build`: tall-phone screenshots into `captures/` (headless Edge locally, Chrome on CI) |
| `node scripts/store.mjs` | After `npm run build`: Play screenshots (1080×1920) and the gameplay clip into `store-out/` (needs `npm install --no-save ffmpeg-static@5`) |
| `node scripts/store-art.mjs` | Renders `store/art/*.html` to the committed Play icon and feature graphic |

## How CI works

- `.github/workflows/ci.yml`: every push (all branches, not tags) and pull request: install → lint →
  type-check → format check → tests → web build → `cap sync android` → Gradle `assembleDebug`. The APK is
  uploaded **unzipped** as artifact `echo-debug-<run>.apk`. Debug signing uses secret
  `ANDROID_DEBUG_KEYSTORE_BASE64` when present (stable key) and the runner's throwaway key otherwise.
- The `debug-latest` job (push to `main` only) creates the `debug-latest` pre-release **once**, then only
  replaces `echo-debug.apk` (`gh release upload --clobber`) and the notes. Never delete, recreate or move its
  tag, and never touch `v*` releases from it. Phone download link:
  `https://github.com/soumyadeepb1992/echo-game/releases/download/debug-latest/echo-debug.apk`.
- The `screenshots` job also runs `scripts/audio-levels.mjs`. Claude can't hear the phone either: when adding
  or changing a sound, add it to that script with a minimum and check its speaker level.
- The `screenshots` job (needs `web`) plays the bot routes in capture mode (`src/game/debug/capture.ts`) and
  uploads artifact `echo-screenshots` (1080×2340 PNGs of the first ping, big ping, heartbeat, catch,
  escape). Claude cannot see the phone: review visuals with `gh run download <run> -n echo-screenshots`
  (or `npm run capture` locally; `CAPTURE_ONLY=<regex>` takes only some shots) and read the PNGs. Add a
  shot to `SHOTS` in `scripts/capture.mjs` for any new visual moment. Menu screens are captured with
  `?screen=<menu|map|settings|profile|credits|name>&hold=<frames>` (`tapped` skips "Tap to start").
- `.github/workflows/pages.yml`: web build → GitHub Pages (`https://soumyadeepb1992.github.io/echo-game/`).
- Workflows use `permissions: contents: read` unless they need more. **Never use `pull_request_target`.**
  Anything that needs secrets must not run for pull requests from forks; signed release builds run only on
  version tags pushed by the developer.
- Pin actions to major versions (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-java@v6`,
  `android-actions/setup-android@v4`, `gradle/actions/setup-gradle@v6`, `actions/upload-artifact@v7`,
  `softprops/action-gh-release@v3`).

## How to release (from milestone 8)

1. Update `CHANGELOG.md` (move "Unreleased" to the new version) and `package.json` version.
2. Commit and push to `main`; wait for green CI.
3. **Ask the developer**, then push tag `vX.Y.Z`. `release.yml` builds signed APK + AAB
   (`versionName` = tag without `v`, `versionCode` = major×10000 + minor×100 + patch) and attaches
   `echo-vX.Y.Z.apk` / `.aab` to a GitHub Release with notes from `CHANGELOG.md`.
4. Signing secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
   `ANDROID_KEY_PASSWORD` (upload key generated locally with keytool, with the developer's OK, never in CI).

## Conventions

- Conventional Commits (`feat:`, `fix:`, `chore:`, `ci:`, `docs:`, `test:`, `refactor:`). Small commits.
- Semantic versioning from `0.1.0`. `CHANGELOG.md` updated every milestone.
- After each milestone: commit, push, confirm CI green, update CHANGELOG, then tell the developer exactly how
  to install the latest APK and what to test.
- Application ID: `com.soumyadeepb1992.echo` (permanent). Debug builds: `com.soumyadeepb1992.echo.debug`,
  app name "Echo Dev", signed with the stable debug key from secret `ANDROID_DEBUG_KEYSTORE_BASE64`.
