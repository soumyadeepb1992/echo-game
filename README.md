# Echo

> See with sound. Something in the dark is listening.

Echo is a tense, quiet stealth game for Android phones. You're in total darkness; every ping lights up the
cave around you in glowing lines, and tells the blind creatures exactly where you are.

**Status:** early development (milestone 7b: all 15 levels in three zones and the Daily Dive, plus the start screen, level map, stars, your name and a shareable result card). Full design: [`docs/GAME_SPEC.md`](docs/GAME_SPEC.md).

## How to play

You are in total darkness. **Reach the warm golden light: that's the exit.**

| Action | Phone | Keyboard (web preview) |
|---|---|---|
| Move | Touch and drag **anywhere**; a joystick appears under your thumb. Push a little to **sneak** (green knob, almost silent), about halfway to **walk** (cyan), all the way to **run** (orange, loud) | WASD / arrows · hold Ctrl to sneak · hold Shift to run |
| See (ping) | **Tap** the round sonar button at the bottom right: a ring sweeps out and lights up the walls nearby for a moment | Tap Space |
| Big ping | **Hold** the sonar button: it fills up with small buzzes; release to fire a ping that sees much further, but is much louder | Hold Space |
| Throw a stone | Once you carry echo stones, a stone button appears left of the sonar button. **Tap** it to throw a stone ahead of you, or **press and drag** from it to aim (further drag = further throw), then let go | F (throws ahead) |
| Pause | The **II** button at the top right, or your phone's **Back** button | Esc |
| Choose a level | Start screen → **Play** opens the level map (levels unlock as you escape). In a level: pause → **Quit to map** | |
| Settings | Start screen → **Settings**, or pause → **Settings**: sound effects, music, vibration, sound arrows, subtitles, calmer effects, text size, buttons on the left, battery saver (all remembered) | |
| Share a result | After you escape, tap **Share** on the result card | |

**Sound:** play with headphones if you can: creatures are heard on the side they are on, and the walls
echo back as the ring reaches them. If your phone is on **Mute**, the game is silent too (set it to Sound or
Vibrate to hear it).

**Playing without sound:** small coloured **arrows** at the screen edge point at sounds you can't see
(red: a creature, gold: the exit's bell, green: a firefly, white: a stone). Turn on **Subtitles** in
Settings to read the sounds too, e.g. "[Listener steps, left]". **Calmer effects** turns off screen
shake, flicker and colour split.

**The danger:** the creatures are blind, but they hear everything.

- Your footsteps draw faint **white ripples**. The bigger they are, the further they're heard.
- Every ping lets you see, but it also tells the creatures exactly where you are.
- **Red ripples** are a creature's footsteps. Brighter, bigger red ripples mean it heard something and is coming to check.
- A ping that reaches a creature flashes its **red silhouette** where it was standing. It keeps moving in the dark.
- When a creature is hunting nearby you'll hear and feel a **heartbeat**, and the screen edges pulse red.
  The faster it beats, the closer it is.
- If it touches you, you're caught, and you restart in under a second (from the last beacon you touched).

**The creatures** (each has its own shape when a ping shows it, and its own footsteps):

- **Listener** (round, with ears): patrols, and walks to wherever it heard a noise.
- **Sleeper** (a low, spiny hump): lies still and breathes (soft purple ripples). A noise wakes it and it
  rushes there faster than you can run. **Sneak** past it.
- **Stalker** (tall and thin): once it hears you it follows your footsteps. Stones don't fool it; sneak for
  a while to lose it.
- **Mimic**: sends fake pings that light walls in the wrong place, and chimes like the exit. Ping it to
  expose it.

**Things in the dark:** green **glow moss** is always lit; **water** splashes loudly even when sneaking;
**echo stones** make a noise where they land (creatures go to look); **levers** open doors (loudly);
**keys** open locked doors; in a **hiding alcove**, stand still and nothing can catch you; **crystal
walls** (violet) bounce your ping round corners; a **flood** rises behind you in some levels; touch a
**beacon** (teal diamond) to restart there if caught; the **exit** rings a soft bell every few seconds.

**Stars:** ★ escape; ★★ also collect all 3 fireflies; ★★★ also use par pings or fewer (shown at the top as `PINGS · PAR`).
After your first escape you choose a name (or skip, and get one like Diver_4821); change it in **Profile**.

**The levels:**

- **Zone 1, the Caves:** 1 *First Ping* (no creatures), 2 *Soft Steps* (Sleepers), 3 *The Listener*,
  4 *Stone's Throw* (lure the guard away), 5 *Two Hunters* (split them up with two stones).
- **Zone 2, the Sunken Station:** 6 *Puddles* (find the dry way), 7 *Lever Hall* (pull levers when
  it's safe), 8 *Lockers* (hide in alcoves), 9 *Footprints* (a Stalker follows your steps: sneak),
  10 *Blackout Run* (outrun the rising water).
- **Zone 3, the Hollow:** 11 *Crystal Garden* (crystal walls bounce your ping), 12 *Mimic* (not every
  call is the exit), 13 *Echo Chamber* (every sound carries), 14 *Silent Path* (only three pings),
  15 *The Deep* (everything at once).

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
| `ci.yml` → store job | every push to `main` | Play screenshots (1080 × 1920) and a gameplay clip (MP4 + GIF): artifact `echo-store` |
| `release.yml` | a pushed `vX.Y.Z` tag (developer only) | signed **APK + AAB**, attached to a GitHub Release with notes from `CHANGELOG.md` |
| `pages.yml` | every push to `main` | deploys the web build and the [privacy policy](https://soumyadeepb1992.github.io/echo-game/privacy.html) to GitHub Pages |

## Releasing (Google Play)

Release builds are signed with the **upload key**. Google re-signs the app for players with its own
key (Play App Signing), so if the upload key is ever lost, Google can reset it.

### Once: the upload key

1. The key is made **on the developer's PC** with the `keytool` that comes with Java (never in CI),
   into `D:\Soumyadeep\personal\ECHO-keys\upload\`, outside the project folder. Claude runs this only
   after the developer says OK.
2. **Back it up in two places** before anything else: a password manager entry (attach the
   `.keystore` file and store both passwords and the alias with it) and a USB stick kept offline.
   Check the backup opens.
3. Add four **repository secrets** in GitHub: open the repo → **Settings** → **Secrets and
   variables** → **Actions** → **New repository secret**, once for each:

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | the keystore file as base64 text (Claude makes this file for you to paste) |
   | `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
   | `ANDROID_KEY_ALIAS` | the key alias (`echo-upload`) |
   | `ANDROID_KEY_PASSWORD` | the key password |

   Delete the base64 text file afterwards. Secrets can be replaced but never read back.

### Each release

1. In `CHANGELOG.md`, rename **Unreleased** to the new version (`## [1.0.0] - 2026-12-24`) and set the
   same `version` in `package.json`. Commit, push, wait for green CI.
2. The developer OKs the version; then the tag `v1.0.0` is pushed. `release.yml` checks the versions
   match, runs every test, builds the signed `echo-v1.0.0.apk` and `echo-v1.0.0.aab`, checks the
   signature, and creates the **GitHub Release** with them. `versionCode` = major×10000 + minor×100 +
   patch (1.0.0 → 10000), so it always grows.
3. Try the release APK on the phone first: download `echo-v1.0.0.apk` from the release page and
   install it. It installs as **Echo**, next to **Echo Dev**.
4. A **dry run** (Actions → Release → Run workflow) builds an unsigned release without the secrets,
   to check the release build itself works.

### Google Play (manual, in the Play Console)

1. Create the app: name **Echo: See With Sound**, game, free.
2. Fill in the store listing and the forms with the text in [`store/listing.md`](store/listing.md).
   Pictures: [`store/icon-512.png`](store/icon-512.png),
   [`store/feature-1024x500.png`](store/feature-1024x500.png), and the phone screenshots from the
   latest `echo-store` artifact (Actions → latest run on `main` → Artifacts).
3. Turn on **Play App Signing** (the default) and upload `echo-vX.Y.Z.aab` from the GitHub Release
   to a testing track first.
4. New personal developer accounts may have to run a **closed test** with a minimum number of
   testers for some days before production. Check the current rule in the Play Console.

## Tech

TypeScript (strict) · Phaser 4 · Vite 8 · Vitest · Capacitor 9 (Android) · ESLint + Prettier.
The game simulation (`src/sim`) is pure, deterministic TypeScript, so every level is tested by a bot that
plays it to the end.

## Licence & credits

All art and audio are generated in code for this project. Third-party assets and licences are listed in
[`CREDITS.md`](CREDITS.md). Privacy: [`PRIVACY.md`](PRIVACY.md).
