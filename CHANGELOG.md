# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-24

The first release of **Echo: See With Sound**: escape pitch-dark caves by sound.

- 15 levels in three zones (the Caves, the Sunken Station, the Hollow), unlocked one by one.
- Daily Dive: a new cave every day, the same for every player, with a streak.
- Four kinds of creatures that hunt by ear; sneaking, stones, levers, keys, alcoves, rising water,
  crystal walls.
- Holographic sonar look, music and sound made for headphones (with sound arrows and subtitles for
  phone speakers), haptics, calmer effects, bigger text, left-handed controls.
- Stars, your name, and a result card you can share. No ads, no accounts, no data collected.

The milestones below list everything in detail.

### Milestone 8: release pipeline and store material

- `release.yml`: a `vX.Y.Z` tag pushed by the owner builds the **signed APK and AAB** (versionName
  from the tag, versionCode = major×10000 + minor×100 + patch), checks that `package.json` and
  `CHANGELOG.md` match the tag, runs every check, verifies the signature and attaches
  `echo-vX.Y.Z.apk` / `.aab` to a GitHub Release with the changelog notes. Missing signing secrets
  fail with a message naming them. A manual dry run builds an unsigned release without secrets.
- Store material: Play icon (512 × 512) and feature graphic (1024 × 500) in the game's look
  (`store/`, drawn by `scripts/store-art.mjs`); a CI job on `main` makes 1080 × 1920 phone
  screenshots and a 16-second gameplay clip (MP4 + GIF), artifact `echo-store`. Capture mode
  gained `film` (one frame per picture) for the clip.
- Privacy policy (`PRIVACY.md`, and on GitHub Pages at `/privacy.html`), Play listing text and the
  data safety / content rating answers (`store/listing.md`), and a step-by-step release guide in
  the README.
- The screenshots job may now take 40 minutes (more shots).
- **Android Auto Backup** keeps your progress and settings: explicit backup rules include exactly
  the game's save file (the Capacitor Preferences file `CapacitorStorage.xml`) in the phone's
  Google account backup and in phone-to-phone transfers, so reinstalling or moving to a new phone
  keeps your stars, unlocked levels, streak, name and settings. The privacy policy explains it.

### Milestone 7b: Daily Dive

- **Daily Dive**: one new cave a day, the same for every player (the day changes at 00:00 UTC,
  05:30 in India). It opens after level 3 (always open in the test app), from the main menu.
- Each day has one twist from a pool of eight: Sleepers along the way, flooded caves, two guards
  to move with stones, a Mimic, a strict ping limit, no glow moss, two Sleepers at the exit, or
  crystal caves. The intro and the hint say which.
- The cave is built from rooms the generator knows how to make fair, and it writes its own bot
  route; a candidate is used only once the bot escapes it with all three fireflies within par
  on five seeds, otherwise the next candidate of the same day is tried.
- **Streak**: finishing the day's dive extends it, missing a day breaks it. The menu shows the
  current and best streak and says "done today"; replays keep the day's best result.
- The result card says "Daily Dive · streak N" and the date; Share works as for levels.
- Tests: 365 consecutive days are generated and played (valid, three stars possible, 25–110 s for
  the bot, every twist used), and twist checks (no stones → caught by the guard; walking past
  Sleepers → caught).

### Milestone 7: levels 6–15 (zones 2 and 3)

#### Added

- **Zone 2, the Sunken Station**: 6 *Puddles* (water splashes even when you sneak: find the dry way
  past two Sleepers), 7 *Lever Hall* (levers open doors but clank: pull them while the hunter is
  far), 8 *Lockers* (stand still in an alcove and a hunter walks right past you), 9 *Footprints*
  (a Stalker follows the trail of your footsteps: sneak and it loses you), 10 *Blackout Run* (the
  station floods from below: run, but sneak past the Sleeper).
- **Zone 3, the Hollow**: 11 *Crystal Garden* (crystal walls bounce your ping onto walls you can't
  see), 12 *Mimic* (a creature that copies the exit's call; your ping shows what it is), 13 *Echo
  Chamber* (sound carries twice as far: sneak, and one stone pulls the exit's guard away), 14
  *Silent Path* (a maze with only three pings: light the way with stones and moss), 15 *The Deep*
  (the finale: drowned hall, locker hall with a lever, and a false exit).
- **Holographic look** (tried on level 3 first, then chosen for the whole game): each ping lights
  a scan grid on the floor that fades behind the ring; lit walls get measuring ticks and a spark
  that runs along them; the ping ring has a turning segmented edge and a faint magenta ghost; a
  targeting reticle turns round the diver; the screen has visor corners, fine scan lines and a slow
  scanning band. "Calmer effects" stops the moving parts. The start screen's cave uses it too.
- **The level's number and name** stay small at the top of the screen, and the pause menu is titled
  with them ("Level 3 · The Listener").
- **Level map by zone**: one page per zone with its own colour, ‹ › to move between them; it opens
  on the zone you're playing. The total shows stars out of 45.
- Levels can now limit pings (`pingLimit`): the intro card says "Only 3 pings in this level", the
  counter counts down and turns pink at zero, and the sonar button is crossed out.
- Levels can make sound carry further (`echo`): footsteps, pings, levers and stones are heard that
  many times further away, and pings reach that much further too.

#### Changed

- Every level's test route now collects all three fireflies, so a three-star run is proven possible
  for all 15 levels (zone 1's routes were extended).
- The test bot can walk to a tile along the shortest dry path (`find` steps), which keeps the longer
  routes short and readable.

### Milestone 6: start screen, menus, stars, name and the shareable result card

#### Added

- **Animated start screen**: behind the title a real cave runs in the simulation. The sonar pings
  from a hidden alcove, the walls light up in neon, and a Listener patrols and comes to look at
  the noise. The title's letters appear one by one and flare with every ping. "Tap to start"
  (which also turns the sound on) brings in Play, Daily Dive (coming soon), Settings, Profile and
  Credits. Back on the start screen asks before leaving the app.
- **First launch** still goes straight into level 1 with no menus; every later launch opens the start
  screen.
- **Level map**: zone 1's levels on a winding path with your stars, locks on levels not yet open
  and a ring on the current one; zones 2 and 3 are shown as coming in a later update (milestone 7
  added them).
- **Stars** (spec 3.6): ★ escape, ★★ also all three fireflies, ★★★ also par pings or fewer.
- **Level intro card**: level number, name, par, fireflies and your best stars as the level starts.
- **Level complete**: the exit light floods the screen, the stars land one by one with a chime each,
  then the **result card**: level, stars, pings vs par, time, fireflies, a neon picture of the cave
  you revealed, and your name. Buttons: Next, Retry, Map, **Share** (the Android share sheet with a
  1080×1350 picture; the Web Share API or a download on the web).
- **Choose your name** after escaping level 1 for the first time (3–16 letters, numbers or _;
  skippable, which gives a name such as Diver_4821). Change it any time in **Profile**, which also
  shows levels escaped, stars, fireflies and pings sent.
- **Settings screen** from the start screen, with two new settings: **buttons on the left** (for
  left-handed players) and **battery saver** (draws at 60 fps instead of up to 120).
- **Credits** with licences and a privacy note (everything stays on the phone).
- Progress, best results and the guest profile are saved on the phone (`LocalAuthService`,
  `LocalProfileService`, `LocalProgressStore`), ready for sign-in in milestone 9.
- All words shown to players go through one lookup table (`src/ui/strings.ts`), ready for
  translation.

#### Changed

- The pause menu is now Resume, Restart level, Settings, Quit to map.

### Milestone 5: music, sound arrows, subtitles and calmer effects

#### Added

- **Music** for each zone (spec 8): a slow pad moving through four chords with sparse bell notes on
  top, all synthesised. When a creature hunts you the notes come faster, the pad brightens and a low
  pulse joins in. Zone 1 (the Caves) is dark A minor; zones 2 and 3 are written for later levels.
- The **exit hums** warmly when you are close, as well as ringing its bell.
- **Sound arrows** (spec 9, on by default): small arcs at the screen edge point at sounds you
  can't see: red for creatures, gold for the exit's bell, green for fireflies, white for stones,
  blue for the flood, orange for levers, doors and fake pings.
- **Subtitles** (off by default), e.g. "[Sleeper wakes, snarling, left]" or "[stone clacks, right]".
- **Settings** in the pause menu: sound effects, music, vibration, sound arrows, subtitles,
  **calmer effects** (reduce flashing and motion: no shake, no colour split, softer catch effect and
  heartbeat, no wall flicker or zoom) and **text size** (normal, large, larger). All saved on the
  device.
- The sound-level check now also measures the music (calm and hunted) and the exit hum.

### Milestone 4: creatures, objects and the Caves (levels 1–5)

#### Added

- **Five levels** (zone 1, "The Caves"): *First Ping*, *Soft Steps*, *The Listener*, *Stone's Throw*,
  *Two Hunters*. Each has a one-line hint at the start, three hidden fireflies, and a bot route that a test
  plays to the exit on several seeds. Tests also prove each level's twist matters: the same route without
  sneaking or without the stones gets caught.
- **First launch goes straight into level 1**; later launches continue the level you last played.
  Escaping unlocks the next level (**Next level** on the result screen); **Choose level** in the pause menu.
- **All four creatures** (spec 4): the **Sleeper** (breathes in its sleep, wakes at a noise and rushes
  faster than you can run, searches, then sleeps where it stands), the **Stalker** (follows your footstep
  trail; stones don't fool it; sneak to lose it), the **Mimic** (fake pings that light walls in the wrong
  place and the exit's bell, until a real ping exposes it), and the Listener. Each has its own silhouette
  and footstep sound.
- **All objects** (spec 5): glow moss (always lit), water (loud splashes), **echo stones** (pick up, then
  tap the stone button to throw ahead or drag from it to aim; the landing clacks, lures creatures and
  lights the walls nearby), levers and doors, keys and locked doors, hiding alcoves (stand still inside
  and nothing can catch you; footsteps are silent), crystal walls (pulses bounce once: see round
  corners), a rising flood, fireflies (they hum when you are near), checkpoint beacons (restart there,
  with what you carried there), and the exit's soft bell every few seconds.
- The test app ("Echo Dev") lists every level in **Choose level**, so each can be tried straight away.
- New sounds for all of the above, each checked on a phone speaker by the CI level check.
- Level format: new tiles and items, `levers`, `flood`, `startStones`, `hint`; the validator checks
  that the exit, fireflies and checkpoints are reachable, every lever and door is linked, there are
  enough keys, and ids and twists are unique.

#### Changed

- The milestone 2 test level is now level 3, *The Listener*.
- Wall memory keys are based on wall positions, so opened doors don't scramble what you remember.

### Milestone 3: feel pass on the core loop

#### Added

- **Sound**, all synthesised in code (Web Audio, no audio files): crisp small ping and deep big ping with a
  sonar echo, echo returns from the walls (panned, timed with the ring), charging hum while holding the
  sonar button, footsteps for sneak/walk/run, creature steps, "it heard you" clicks and growl, a tone when a
  ping reveals a creature, heartbeat, catch sting, escape chime, and a low cave drone that darkens when a
  creature hunts you. Creature sounds are panned and fade with distance.
- **Heartbeat**: sound + haptic + red screen-edge vignette + slight colour split, faster as a hunting
  creature gets closer.
- **Catch**: TV static, red/blue colour split, lens warp, shake, double haptic hit, then restart.
- **First-ping "wow"**: slower zoom-out as the cave lights up, brighter rings with sparkles, longer wall
  flash, a chime cascade, and haptic ticks in time with the ring.
- **Neon Sonar look**: blurred glow on walls, rings and the player (WebGL), soft trailing ring gradient,
  exit light with drifting dust motes, creature silhouettes with a red glow, smooth wall lines (no seams).
- "Best with headphones" note at the start; "Phone on Mute: no sound" when the phone is muted.
- The sonar button pulses gently until your first ping.
- Pause menu toggles for **Sound effects**, **Music** (music and cave ambience) and **Vibration**,
  remembered on the device (Capacitor Preferences). The full settings screen comes in milestone 6.
- Capture mode and a CI job that saves tall-phone screenshots of key moments (`echo-screenshots`).

#### Fixed

- The cave ambience was inaudible on phone speakers (all its notes were below 110 Hz, which phone speakers
  can't play). It now has a hum with audible overtones, moving air, distant water drips, and a throbbing
  tension layer when hunted. The heartbeat, footsteps, creature steps and catch sound were also too quiet
  on a speaker and were raised. A CI check (`scripts/audio-levels.mjs`) now measures every sound as a
  phone speaker would play it and fails if one becomes too quiet.

#### Changed

- Respects the phone's Mute mode; audio pauses in the background.
- Glow switches to a cheaper style automatically if a phone can't hold 48 fps.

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
