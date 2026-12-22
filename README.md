# Echo

> See with sound. Something in the dark is listening.

Echo is a tense, quiet stealth game for Android phones. You're in total darkness; every ping lights up the
cave around you in glowing lines, and tells the blind creatures exactly where you are.

**Status:** early development (milestone 1: Android pipeline). Full design: [`docs/GAME_SPEC.md`](docs/GAME_SPEC.md).

## Play the latest build on your phone

The debug build installs as **Echo Dev** (`com.soumyadeepb1992.echo.debug`), next to any release build.
Every new debug build installs over the previous one and keeps your progress (all are signed with the same key).

### Easiest: the `debug-latest` download (updated on every push to `main`)

1. On the phone, open Chrome and go to
   **https://github.com/soumyadeepb1992/echo-game/releases/download/debug-latest/echo-debug.apk**
   (or open the [debug-latest release page](https://github.com/soumyadeepb1992/echo-game/releases/tag/debug-latest)
   and tap `echo-debug.apk`).
2. When the download finishes, tap **Open**.
3. The first time only, Android says Chrome isn't allowed to install apps: tap **Settings**, turn on
   **Allow from this source**, then go back.
4. Tap **Install**. If Google Play Protect asks to scan the app, tap **Scan app** (or **More details → Install
   anyway**). It's flagged only because it isn't from the Play Store.
5. If a Samsung phone says the install was blocked by **Auto Blocker**: Settings → Security and privacy →
   Auto Blocker → turn it off, install, then turn it back on.

### Any specific commit: the Actions tab

1. Open the [Actions tab](https://github.com/soumyadeepb1992/echo-game/actions/workflows/ci.yml) (you need to be
   signed in to GitHub) and tap the run for the commit you want.
2. Under **Artifacts**, tap `echo-debug-<number>.apk`. It downloads as a plain APK; install it as above.

### Quick look in the browser (no install)

Open **https://soumyadeepb1992.github.io/echo-game/** in Chrome on the phone. Haptics, the back button and
120 Hz behave differently in the browser; the APK is the real test.

## How this project is built

Nothing needs to be installed on the developer's PC: every build, test and package runs in
[GitHub Actions](../../actions).

| Workflow | When | What |
|---|---|---|
| `ci.yml` | every push / pull request | lint, type-check, tests, web build, **debug APK**; on `main` also refreshes the `debug-latest` pre-release |
| `pages.yml` | every push to `main` | deploys the web build to GitHub Pages |

## Tech

TypeScript (strict) · Phaser 4 · Vite 8 · Vitest · Capacitor 9 (Android) · ESLint + Prettier.
The game simulation (`src/sim`) is pure, deterministic TypeScript, so every level is tested by a bot that
plays it to the end.

## Licence & credits

All art and audio are generated in code for this project. Third-party assets and licences are listed in
[`CREDITS.md`](CREDITS.md). Privacy: [`PRIVACY.md`](PRIVACY.md).
