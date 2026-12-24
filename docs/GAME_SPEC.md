# Echo — Game Specification & Build Brief

> Working title: **Echo**. This document is the source of truth for building the game. Read it fully before writing code. Build in the milestones in section 14, commit after each one, and keep this file updated whenever a design decision changes.
>
> **Decisions log:** every decision that changed this spec is listed in section 16, newest first.
>
> **Name note:** several games on Google Play already use "Echo" in their names. Keep "Echo" as the code name, but choose a distinctive store title before publishing (see section 13.4).

---

## 1. Elevator pitch

You wake up in total darkness. You can't see a thing, but every sound you make sends out an **echo pulse** that briefly lights up the walls around you in glowing lines. The catch: **the creatures in the dark are blind, and they hunt by sound.** Every ping that shows you the way also tells them where you are.

**Target feeling:** tense, quiet, clever. "I need to see… but if I ping now, it hears me."

**Genre:** real-time stealth/exploration puzzle. **Session length:** levels take 1–4 minutes. Fully playable offline. Best with headphones, but fully playable without sound (section 9).

### 1.1 Player-experience priorities (these win any trade-off)

1. **The first 60 seconds must hook.** On first launch there are **no menus before play**: the splash fades straight into level 1. The "Play with headphones" note is a 2-second overlay inside level 1, not a screen. The username is chosen **after** level 1 is cleared (section 10). The first ping is the "wow" moment: a choreographed reveal where the ring sweeps out and the cave lights up in neon, with sound and haptics in sync. The first creature encounter happens in **level 2** (the Sleeper), never later than level 3.
2. **Feel over features.** The ping, the reveal, the heartbeat and the catch must feel amazing, with sound, haptics and visuals designed together. They are polished (milestone 3) **before** content is added, and judged on the real phone.
3. **A reason to come back every day: the Daily Dive** (section 6.1) ships in v1, with a streak counter.
4. **Shareable results.** After every level a good-looking **result card** (stars, pings, time, level or daily date) can be shared as an image (section 10).
5. **No filler levels.** Every level introduces **one surprise or twist**, recorded in its level file (section 6).
6. **Store-ready from the start.** Milestone 8 produces store screenshots and a short gameplay GIF/video for the README and the Play Store listing (section 13.4).

---

## 2. Platform, build & delivery requirements

### 2.1 Target devices
| Item | Requirement |
|---|---|
| Primary device | Android phones, specifically the **Samsung Galaxy S25 Ultra**: tall ~19.5:9 high-DPI **AMOLED** screen, 120 Hz, punch-hole camera, gesture navigation |
| Also must work | Mid-range Android phones at a steady 60 fps |
| Orientation | **Portrait** |
| Minimum Android version | **API 26 (Android 8.0)**, Capacitor 9's minimum |
| Target / compile SDK | **API 37** (Capacitor 9 default). Google Play requires **API 36 or higher** for new apps and updates since 31 Aug 2026 (checked 2026-12-22); re-check before each store release |
| Application ID | **`com.soumyadeepb1992.echo`** (decided; permanent once published). Debug builds use the suffix `.debug` (`com.soumyadeepb1992.echo.debug`, app name **"Echo Dev"**) so debug and release install side by side |

### 2.2 Tech stack
| Item | Choice |
|---|---|
| Language | **TypeScript** (strict) |
| Engine | **Phaser** (latest stable major version; verify before pinning) |
| Bundler | **Vite** |
| Android wrapper | **Capacitor** (latest stable) → native Android project in `android/` |
| Native plugins | Haptics, Preferences (local save), App (pause on background, back button), Status Bar / safe areas, Keep Awake while playing |
| Tests | **Vitest** |
| Lint/format | ESLint + Prettier |

**Pinned versions (checked 2026-12-22):** Phaser 4.3.0 · Vite 8.4.5 · TypeScript 6.0.3 (7.x is not yet supported by typescript-eslint 8.77) · Vitest 5.1.2 · ESLint 10.17 + typescript-eslint 8.77 · Prettier 3.10 · Capacitor 9.2 (CLI needs Node ≥ 24; Android Gradle Plugin 9.4.1, Gradle 9.8.2) · CI: Node 24, Temurin JDK 21.

### 2.3 "Nothing installed locally" rule (important)
The developer **does not want Node.js, Java, Android Studio or the Android SDK installed on their PC.** Therefore:
- **All building, testing and packaging happens in GitHub Actions.** Never tell the developer to run `npm`, `npx`, `gradle` or `keytool` on their machine.
- If you (Claude Code) run in an environment where Node is available (e.g. a cloud session), you may run lint/tests there for speed, but **CI is the source of truth**. *Decision 2026-12-22:* the developer's PC already has Node 22, Java 11 and the GitHub CLI; Claude may run **project-local** `npm install`, lint, type-check, tests and the web build there. **No global installs, ever.** Capacitor's CLI needs Node 24, so `cap` commands only run in CI.
- Signing keys (debug and Play upload) are generated **locally with the existing `keytool`**, with the developer's explicit OK each time, stored **outside the repo**, and given to CI only as repository secrets (section 13.2).
- If Node is **not** available where you're running: write code carefully, push, and rely on CI results. Keep commits small so failures are easy to find.
- The Capacitor `android/` project must be **committed to the repo**. If it can't be generated locally, create a one-time workflow, `bootstrap-android.yml` (manual trigger), that runs the Capacitor commands to create `android/` and **opens a pull request** with the generated files. After it's merged, delete or disable that workflow.
- The developer tests the game by: (a) opening the **web preview** in their phone's browser (section 13.3), and (b) installing the **APK** from GitHub on their S25 Ultra.

### 2.4 Performance targets
- Steady **60 fps** minimum; support **120 fps** where available, with a setting to cap at 60 for battery.
- Cold start to main menu under 3 s on the S25 Ultra.
- Render at device pixel ratio for crisp lines; cap internal resolution if frame time suffers.
- Use **true black (#000000)** for the darkness. It looks stunning on AMOLED and saves battery.
- Respect safe areas (camera cutout at the top, gesture bar at the bottom).
- Pause automatically when the app goes to background; resume into a pause menu.
- Android back button: in a level → pause menu; in menus → go back one screen; on the main menu → confirm before exiting. Never instantly quit mid-level.

---

## 3. Core mechanics

### 3.1 Darkness & vision
- The screen is pitch black. The player character has only a **faint aura** (about 1 tile radius) so they never feel lost.
- Nothing else is visible unless revealed by an **echo**, by **glow moss** (permanently lit patches), or by a creature making noise.

### 3.2 The echo pulse
- **Tap the Pulse button → small ping.** **Hold → charge a big ping** (up to ~1 s); release to fire. Bigger ping = larger radius = louder.
- A pulse is an **expanding ring** from the player's position. As the ring passes wall edges that are **in line of sight** from the origin, those edges light up as glowing neon lines, then fade over ~2.5 s.
- Walls block the pulse: areas behind walls stay dark. (Implementation hint: compute a **visibility polygon** from the pulse origin once, then reveal the wall segments inside it as the ring's radius reaches them. Don't cast thousands of rays per frame.)
- Pulses reveal creatures they touch as a **red silhouette** for a moment.
- **Pulse cooldown:** ~0.6 s between pings, so players can't spam.

### 3.3 Sound & noise
Everything is driven by **noise events**: `{ position, loudness (radius), source }`.

| Source | Noise radius (guide values; tune in playtesting) |
|---|---|
| Sneaking (joystick pushed < 50%) | 0.5 tiles (practically silent) |
| Walking | 1.5 tiles |
| Running (joystick > 80%) | 3.5 tiles |
| Small ping | 4 tiles |
| Big ping | 8 tiles |
| Splashing through water | 4 tiles |
| Lever / door | 5 tiles |
| Thrown echo stone landing | 6 tiles (at the landing spot) |

- Noise travels farther in open space and is **muffled by walls** (each wall between source and listener halves the effective radius). Implement this with a simple flood fill or path distance on the tile grid.
- **Footstep ripples:** the player's own footsteps draw faint short-lived rings, so the player can *see* how loud they're being.
- Creatures' footsteps also create **faint red ripples**. This is the main way players track monsters they can't see.

### 3.4 Movement & controls (portrait)
- **Floating joystick:** touch and drag anywhere on the left/lower part of the screen. Push distance sets speed: sneak / walk / run (with clear visual feedback on the joystick ring).
- **Pulse button** (bottom right): tap = small ping, hold = charge big ping.
- **Stone button** (above the Pulse button, shows the count): drag from it to aim a throw arc, release to throw an echo stone.
- **Left-handed mode** mirrors the layout.
- Character movement is continuous (not grid-locked) with a circle collider against wall segments. Smooth, responsive, no sliding on ice.
- Minimum touch target 48 dp. Buttons must be reachable with one thumb on a 6.9" phone.

### 3.5 Losing, checkpoints, winning
- **Caught:** if a creature touches the player, the screen distorts (chromatic split, heavy static), there's a strong haptic hit, then a quick restart from the last **checkpoint** (glowing campfire-like beacon; longer levels have 1–2). Restarting must take under 1 s. No long death screens.
- **Win:** reach the **exit** (a soft warm light you can hear before you see).

### 3.6 Stars (per level)
- ★ Escape.
- ★★ Also collect all **3 fireflies** hidden in the level (they hum faintly when you're near).
- ★★★ Also finish using **par pulses or fewer** (shown on the level card, e.g. "Par: 12 pings").

---

## 4. Creatures

Creatures are **blind**. They react only to noise. Each has a distinct sound and silhouette.

| Creature | Behaviour |
|---|---|
| **Sleeper** | Dormant in place. Wakes when a noise reaches it, rushes to the noise position, searches ~4 s, then falls back asleep where it stands |
| **Listener** | Patrols a fixed route. On hearing noise, walks to its source, searches, then returns to patrol. The core enemy |
| **Stalker** | Slowly follows the player's **footstep trail** (recent noise positions), so it punishes running and backtracking. Loses the trail if the player sneaks for a while |
| **Mimic** (late game) | Emits **fake pings** that light up misleading walls, and imitates the exit's sound. Revealed for what it is if a real pulse hits it |

**Shared rules**
- Pathfinding: A* on the tile grid, deterministic (stable tie-breaking).
- States: idle/patrol → alerted (heading to noise) → searching → return. Show the state through sound and ripple colour/intensity, never with UI icons above heads (that breaks the darkness).
- Creature speed is tuned so a **running** player escapes a Listener in a straight line, but not a Sleeper's rush.
- All creature behaviour uses a **seeded RNG** per level so it's testable and reproducible.

---

## 5. World objects

| Object | Behaviour |
|---|---|
| Wall | Blocks movement, pulses and (partly) sound |
| Glow moss | Permanently visible soft light; safe orientation points |
| Water | Walking through it is loud (splash noise) |
| Echo stones | Pickups. Throw them to make noise somewhere else (decoys) and briefly reveal the landing area |
| Lever + door | Lever opens a linked door; the lever clank is noisy |
| Key + locked door | Carry the key to the door |
| Hiding alcove | While inside and still, creatures can't detect you; footsteps are silent |
| Crystal wall | Reflects pulses (they bounce once), letting you see around corners. Late game |
| Collapsing floor / flood | Used in chase levels: a rising danger forces you to move fast (and loud) |
| Firefly | Collectible for stars; hums faintly when nearby |
| Checkpoint beacon | Saves progress within the level |
| Exit | Ends the level |

---

## 6. Levels: version 1 content (15 levels, 3 zones)

Levels are **data-driven JSON** (tile grid + entities + creature routes + par pulses + checkpoints + a required **`twist`** field: one sentence naming the level's new surprise; the validator rejects levels without one, and no two levels may share a twist). The camera follows the player; levels can be larger than the screen. Write a **level validator** that runs in tests: exit reachable, all fireflies reachable, all links valid, checkpoints on walkable tiles.

**Zone 1: The Caves** (learning)
1. *First Ping*: no creatures. Learn to ping and navigate.
2. *Soft Steps*: a Sleeper sits beside the only path. Learn sneaking.
3. *The Listener*: first hunter. Learn that it goes where it heard you.
4. *Stone's Throw*: echo stones as decoys.
5. *Two Hunters*: split two Listeners apart with decoys.

**Zone 2: The Sunken Station**
6. *Puddles*: water makes noise; find the dry route.
7. *Lever Hall*: levers open doors but clank loudly.
8. *Lockers*: hiding alcoves.
9. *Footprints*: first Stalker.
10. *Blackout Run*: chase level with a rising flood; run, and use pings sparingly.

**Zone 3: The Hollow**
11. *Crystal Garden*: reflecting pulses around corners.
12. *Mimic*: fake pings and a fake exit.
13. *Echo Chamber*: a huge room where pulses travel far and everything hears you.
14. *Silent Path*: a puzzle level with a strict ping limit.
15. *The Deep*: finale combining everything.

Each level must be playtested in a simple automated way: write a **scripted "bot route"** (sequence of moves and pings) for each level that a test runs through the simulation to confirm the level can be completed. This catches broken levels before they ship.

### 6.1 Daily Dive (in v1)

- **One shared, procedurally generated level per day.** The seed is the **UTC date** (`"YYYY-MM-DD"`), so every player gets the same level; the day rolls over at 00:00 UTC (05:30 in India).
- The generator lives in `src/sim` (pure, seeded RNG) and builds a cave from the zone-1 to zone-3 vocabulary the player has unlocked; it also produces a **bot route** for its own level. A test generates and plays **365 consecutive days** to prove every Daily Dive is completable, valid and inside the target length (1–3 minutes).
- Each day uses one **daily twist** picked from a pool (e.g. "two Sleepers guard the exit", "no stones", "flooded floor"), shown on the intro card.
- **Streak counter:** completing the day's dive extends the streak; missing a day resets it to 0. Current and best streaks are shown on the main menu. Same-day replays are allowed and keep the best result, but count once for the streak.
- Unlocks after level 3 so the first session stays focused.
- The result card says "Daily Dive · 22 Dec 2026" so shares from the same day are comparable.

**Optional after v1:** *Endless Depths* mode: unlimited procedurally generated mazes from any seed.

---

## 7. Art direction: "Neon Sonar"

The darkness is the canvas. The game must look striking in screenshots and on an AMOLED screen.

- **Background:** true black. No grid, no texture: real darkness.
- **Revealed walls:** crisp glowing cyan/teal lines with bloom; brightest at the moment the ring passes, then fading with a slight flicker. Older reveals fade to a faint "memory" outline for a few seconds.
- **The pulse ring:** a thin bright ring with a soft trailing gradient; big pings have a second, slower ring.
- **Player:** a small warm white/amber figure with a soft aura.
- **Creatures:** deep red/magenta silhouettes when revealed; their footsteps leave red ripples. When one is close, the screen edges breathe with a dark red **heartbeat vignette** and slight chromatic aberration.
- **Glow moss:** soft green bioluminescence with gentle particles.
- **Water:** reveals as rippling blue lines; splashes leave brighter rings.
- **Exit:** warm golden light with dust motes.
- Use Phaser's post-processing (glow/bloom, vignette, chromatic effects) tastefully; keep it fast on mid-range phones.
- **All art is generated in code** (vector lines, shapes, particles) or as SVGs created for this project. External assets only if **CC0 or clearly licensed** for commercial use; list each one in `CREDITS.md`. Fonts: open-licence only, bundled locally.

**Juice checklist:** screen shake on catches and big pings (subtle), easing on all UI, buttons squash on press, collectibles burst into particles, level-complete screen with the exit light flooding the screen and stars landing one by one.

**Photosensitivity:** avoid rapid full-screen flashes. Provide a **Reduce flashing & motion** setting that tones down vignette pulses, shake and chromatic effects.

---

## 8. Audio & haptics (core to the game)

- **Spatial stereo audio:** creature sounds and footsteps are panned left/right and attenuated by distance, so headphone players can locate threats by ear. A "Headphones recommended" note appears on first launch.
- **Sounds:** ping (small and big variants, satisfying and crisp), echo returns (subtle reflections timed with the reveal), player footsteps (sneak/walk/run/water), creature breathing and steps (distinct per type), lever clank, stone throw and impact, firefly hum, exit hum, catch sting, level-complete chime.
- **Music:** minimal ambient drones per zone that rise in intensity when a creature is alerted.
- Sounds can be synthesised (e.g. with a jsfxr-style generator or Web Audio) and exported to small files, or use CC0/licensed sources (credited).
- **Haptics:** light tap on ping, firmer for big ping; a **heartbeat haptic** that speeds up as the nearest alerted creature gets closer; strong buzz when caught. Toggle in settings.
- Respect the phone's silent mode and volume; pause audio when the app is backgrounded.

---

## 9. Accessibility: playable without sound

Because the game leans on audio, every important sound must also have a **visual cue**:
- **Sound direction indicators:** small arcs at the screen edge pointing toward off-screen noises (red for creatures, gold for exit, green for fireflies). On by default, toggle in settings.
- Footstep ripples (section 3.3) show creatures' movement visually.
- Optional subtitles for key sounds ("[growl, left]").
- Colour-blind-safe palette check; creatures also differ in **shape**, not just colour.
- Text readable at arm's length; adjustable UI scale.

---

## 10. Screens & UI

**In-game HUD (minimal, so the darkness stays dark)**
- Top (below the safe area): level name (fades after 2 s), ping counter vs par, firefly count, pause button.
- Bottom (above the gesture bar): joystick zone, Pulse button, Stone button with count.

**Screens**
1. Splash / loading
2. First launch: **no menus**. Straight into level 1 with a 2-second "Play with headphones" overlay. After clearing level 1: **choose your username** (guest profile, section 11; skippable, defaulting to a generated name such as `Diver_4821`, changeable in Profile)
3. Main menu: Play, **Daily Dive** (with streak), Settings, Profile, Credits
4. Zone map / level select with stars and locks
5. Level intro card (name, par pings, firefly count)
6. Pause menu (Resume, Restart, Settings, Quit to Map)
7. Level complete: the exit light floods the screen and stars land one by one, then the **result card** (level name or Daily Dive date, stars, pings vs par, time, fireflies, a small neon render of the revealed cave, username, game logo). Buttons: Next / Retry / Map / **Share**. Share renders the card to a PNG (1080×1350, portrait) and opens the Android share sheet (`@capacitor/share` + `@capacitor/filesystem`; Web Share API on the web preview)
8. Settings: music, SFX, haptics, sound direction indicators, subtitles, reduce flashing & motion, left-handed mode, 60/120 fps cap, UI scale, language (English first; structure all strings for later localisation, e.g. Japanese)
9. Profile: username, stats (levels cleared, stars, total pings), sign-in status ("coming soon" until milestone 9)
10. Credits & licences, Privacy policy link

**Tutorial:** zone 1 teaches through play with one-line contextual hints. No walls of text.

---

## 11. Users: username & login

Design for growth from day one; ship in two phases.

### Phase 1 (v1, offline): guest profile
- After clearing level 1 on first launch, the player picks a **username** (section 10), stored locally with a generated guest UUID. Nothing blocks the first level.
- Rules: 3–16 characters, letters/numbers/underscore, basic profanity blocklist, reserved names blocked.
- Progress and settings saved locally with Capacitor Preferences.

### Phase 2 (milestone 9): real accounts
- Backend: **Supabase** (Auth + Postgres), behind interfaces so it could be swapped for Firebase.
- Sign-in: **Google** and **email magic link**, working inside the Android app (deep-link redirect back into the app) and the web preview.
- On first sign-in, **merge local progress** into the account (keep the best per level).
- Usernames become **globally unique** (case-insensitive), checked on the server.
- **In-app account deletion** (Google Play requires this for apps that let users create accounts) and a **privacy policy** page.
- Optional later: leaderboards (fewest pings, fastest time) and daily-seed rankings.

### Required code structure (create in Phase 1)
```ts
interface AuthService {
  getCurrentUser(): Promise<User | null>;   // guest or signed-in
  signInWithGoogle(): Promise<User>;
  signInWithEmail(email: string): Promise<void>;
  signOut(): Promise<void>;
  linkGuestToAccount(): Promise<void>;
  deleteAccount(): Promise<void>;
}
interface ProfileService { /* get/set/validate username */ }
interface ProgressStore  { /* load/save progress: local now, cloud later */ }
```
Phase 1 ships `LocalAuthService` and `LocalProgressStore`; Phase 2 adds Supabase implementations behind a config flag.

### Database sketch (Phase 2)
- `profiles(id uuid PK = auth user id, username citext UNIQUE, created_at)`
- `progress(user_id, level_id, stars, best_pings, best_time_ms, updated_at, PK(user_id, level_id))`
- Row Level Security: users write only their own rows. Keep the schema as SQL migrations in `supabase/`.

---

## 12. Project structure & engineering rules

```
echo-game/
  src/
    sim/        # pure TypeScript simulation: world, movement, noise, creatures, pulses (NO Phaser imports)
    game/       # Phaser scenes, rendering, effects, input → sim actions
    ui/         # menus, HUD, settings
    services/   # AuthService, ProfileService, ProgressStore, Audio, Haptics
    levels/     # level JSON + bot routes
    config/
  tests/        # Vitest: noise propagation, creature AI states, visibility, level validator, bot routes, username rules
  android/      # Capacitor Android project (committed)
  supabase/     # migrations (Phase 2)
  .github/workflows/
  docs/GAME_SPEC.md
  CLAUDE.md  README.md  CHANGELOG.md  CREDITS.md  PRIVACY.md  .env.example
```

- The **simulation runs on a fixed timestep** (e.g. 60 ticks/s) separate from rendering, with a seeded RNG, so bot-route tests are reproducible.
- `src/sim` must not import Phaser.
- Create **`CLAUDE.md`** in milestone 0: architecture rules, the "nothing installed locally" rule (section 2.3), how CI works, how to release.
- Conventional Commits; semantic versioning starting at `0.1.0`; `CHANGELOG.md` per release.
- **Never commit secrets**: no keystores, passwords or `.env` files. `.gitignore` must cover `node_modules`, `dist`, Android build output, `*.jks`, `*.keystore`, `.env*` (except `.env.example`).

---

## 13. CI/CD on GitHub: APK and AAB

Everything below runs on GitHub-hosted runners using standard actions (set up Node, set up Java (Temurin JDK), set up the Android SDK, cache dependencies).

### 13.1 Workflows
1. **`ci.yml`** (every push and pull request):
   install → lint → type-check → tests → web build → `cap sync android` → Gradle **debug APK**. Upload the debug APK as a workflow artifact (so every commit can be tested on the phone).
   - The debug APK is signed with a **stable debug key** (secret `ANDROID_DEBUG_KEYSTORE_BASE64`, generated locally; see 13.2) so new builds install over old ones and keep saved progress. When the secret is absent (e.g. pull requests from forks), the build falls back to the runner's default debug key.
   - *Proposed, needs the developer's OK before it is built:* on pushes to `main`, also refresh a rolling **`debug-latest` pre-release** with the APK attached, for one-tap download on the phone.
2. **`release.yml`** (on a pushed tag `v*`, e.g. `v0.1.0`):
   everything in `ci.yml`, plus:
   - Build a **signed release APK** (`assembleRelease`) and a **signed release AAB** (`bundleRelease`).
   - `versionName` = tag without the `v`; `versionCode` = derived automatically and always increasing (e.g. from the tag: major×10000 + minor×100 + patch, or the workflow run number).
   - Create a **GitHub Release** for the tag and attach: `echo-vX.Y.Z.apk`, `echo-vX.Y.Z.aab`, and release notes from `CHANGELOG.md`.
   - If signing secrets are missing, fail with a clear message explaining which secrets to add.
**Workflow security rules:** never use `pull_request_target`; default `permissions: contents: read`; no workflow that uses secrets runs on pull requests from forks; signed release builds run **only on `v*` tags pushed by the developer** (the release job checks `github.actor == github.repository_owner`); actions pinned to major versions.

3. **`pages.yml`** (on push to `main`, optional): deploy the web build to **GitHub Pages** as a quick phone-browser preview. (Free GitHub accounts only support Pages on public repositories; skip this workflow if the repo is private.)
4. ~~`create-upload-key.yml`~~: **dropped** (decision 2026-12-22, see 13.2). The upload key is generated locally.
5. **`bootstrap-android.yml`** (manual, run once if needed; see 2.3).

### 13.2 Signing (keys generated locally, never in CI)

*Decision 2026-12-22:* the repository is **public**, and workflow artifacts on public repos can be downloaded by any signed-in GitHub user, so the upload key is **never** created or stored as a CI artifact.

- **Debug key** (milestone 1): a throwaway keystore made once with the `keytool` already on the developer's PC, stored in `D:\Soumyadeep\personal\ECHO-keys\debug\`, added as repository secrets `ANDROID_DEBUG_KEYSTORE_BASE64` (+ standard `android` passwords, alias `androiddebugkey`). Not sensitive, but still never committed.
- **Play upload key** (milestone 8): generated locally with `keytool` (RSA 4096, 30-year validity, strong random passwords), with the developer's explicit OK, into `D:\Soumyadeep\personal\ECHO-keys\upload\` (outside the repo). Claude then walks the developer through:
  1. **Backing it up** in two places: a password manager entry (keystore file attached + passwords + alias) and an offline drive (USB stick), and checking the backup opens.
  2. Adding the **repository secrets** in GitHub (Settings → Secrets and variables → Actions): `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- `release.yml` decodes the keystore into the runner's temp folder only, and fails with a clear message naming any missing secret.
- Use **Play App Signing** in the Play Console (Google holds the app signing key; ours is only the upload key, which Google can reset if it's ever lost).
- Document this step by step in the README, written for a non-expert.

### 13.3 How the developer tests on the S25 Ultra
- **Every commit:** open the latest `ci.yml` run on GitHub → download the debug APK artifact → install on the phone (allow "install unknown apps" for the browser/files app once).
- **Releases:** download the APK from the GitHub Release page on the phone and install.
- **Quick look:** open the GitHub Pages link in Chrome on the phone (if enabled).
- Write these steps in the README.

### 13.4 Google Play readiness (document in README; don't automate uploads yet)
- **Application ID** (e.g. `com.<developername>.echo`): permanent once published. **Ask the developer** what to use before creating the Android project.
- A distinctive **store title** (not just "Echo"), short and long descriptions, icon (512×512), feature graphic (1024×500), phone screenshots. Generate the icon and feature graphic in the game's art style as part of milestone 8.
- **Screenshots and gameplay GIF/video** are produced automatically in CI: a job plays chosen bot routes in headless Chromium at a tall-phone resolution (1440×3120), captures screenshots at scripted moments and records a short clip (GIF for the README, MP4 for the Play listing). The sim is deterministic, so the captures are reproducible.
- **Privacy policy** hosted at a public URL (e.g. a page on GitHub Pages) and `PRIVACY.md` in the repo.
- Data safety form notes (what data is collected: none in Phase 1; account email and username in Phase 2).
- Content rating questionnaire notes (mild fantasy threat, no violence shown).
- The first AAB is uploaded **manually** in the Play Console. Note in the README that Google may require new personal developer accounts to run a closed test with a minimum number of testers before going to production; the developer should check the current rule in the Play Console.
- Optional later: automate uploads to an internal testing track with a Play service account.

---

## 14. Milestones (build in this order; commit and summarise after each)

Order changed on 2026-12-22 to put **feel before content** (section 1.1).

0. **Setup:** project scaffold, folder structure, `CLAUDE.md`, README skeleton, `.gitignore`, `ci.yml` building the web version and running tests. Service interfaces (`AuthService`, `ProfileService`, `ProgressStore`) and username rules. Application ID decided: `com.soumyadeepb1992.echo`.
1. **Android pipeline first:** Capacitor Android project committed (via `bootstrap-android.yml`). `ci.yml` produces an installable **debug APK** (stable debug key, `.debug` suffix, "Echo Dev") of a placeholder/diagnostics scene (FPS, refresh rate, pixel ratio, safe areas, haptic test, back button, pause on background). Confirm with the developer that it installs and runs on the S25 Ultra **before** building gameplay.
2. **Core sim with simple graphics:** movement + joystick, walls, visibility polygon, pulse reveal, noise events and propagation, Listener creature, catching, exit, on a sandbox level. Tests for noise and visibility.
3. **Feel pass on the core loop:** the Neon Sonar look for the ping, the reveal, the heartbeat vignette and the catch, together with their **sounds and haptics** (sections 7–8). Includes the choreographed first-ping "wow" moment. Review on the phone and in tall-aspect screenshots before moving on.
4. **All creatures and objects** from sections 4–5; level JSON loader + validator (incl. `twist`); zone 1 levels (1–5) with bot routes and passing tests; first-launch flow straight into level 1.
5. **Remaining audio, haptics and accessibility:** full sound set and music (section 8), sound direction indicators, subtitles, reduce flashing & motion (section 9).
6. **Menus & meta:** all screens, stars, unlocks, local saves (`LocalAuthService`, `LocalProgressStore`), settings, guest username flow after level 1, **result card + share**.
7. **Content:** levels 6–15 with bot routes and one twist each; difficulty curve pass.
   - **7b. Daily Dive:** seeded generator in `src/sim`, generated bot routes, 365-day test, daily twist pool, streak counter, menu entry, daily result card.
8. **Release pipeline:** `release.yml` producing signed **APK + AAB** on a tag and attaching them to a GitHub Release; upload key generated locally (13.2); store assets, **screenshots and gameplay GIF/video** (13.4); privacy policy; README release guide. Tag **v1.0.0** (with the developer's OK).
9. **Accounts (Phase 2):** Supabase auth, unique usernames, merge guest progress, cloud save, account deletion. Behind a feature flag.
10. *(Optional)* Endless Depths (any seed); leaderboards, incl. Daily Dive rankings.

**Definition of done for every milestone:** CI is green, no TypeScript errors, no console errors, the debug APK from CI installs and runs on the phone, `CHANGELOG.md` updated, and a short summary listing what to test by hand.

---

## 15. Out of scope for v1
- Multiplayer
- Ads and in-app purchases
- iOS build (keep code portable so Capacitor iOS can be added later)
- Automatic Play Store uploads

---

## 16. Decisions log

| Date | Decision |
|---|---|
| 2026-12-22 | Spec file renamed to `docs/GAME_SPEC.md` (matches section 12). |
| 2026-12-22 | Application ID `com.soumyadeepb1992.echo`; debug builds `.debug` suffix, name "Echo Dev". |
| 2026-12-22 | Added section 1.1 player-experience priorities: no menus before level 1, first-ping wow, creature by level 2, feel before features, shareable result card, one twist per level, store screenshots/GIF. |
| 2026-12-22 | Daily Dive moved into v1 (section 6.1, milestone 7b); UTC date seed, streak counter. |
| 2026-12-22 | Milestones reordered: feel pass (M3) before creatures and zone 1 (M4). |
| 2026-12-22 | Claude may run project-local npm/lint/tests on the developer's PC (existing Node 22); never global installs. |
| 2026-12-22 | Signing keys generated locally with `keytool` (with the developer's OK), stored outside the repo, passed to CI as secrets; `create-upload-key.yml` dropped. Repo stays public for now. |
| 2026-12-22 | Workflow security: no `pull_request_target`, no secrets on fork PRs, signed releases only on owner-pushed `v*` tags. |
| 2026-12-22 | TypeScript pinned to 6.0.x (typescript-eslint does not support 7.x yet). |
| 2026-12-23 | Sounds are synthesised live with the Web Audio API (no audio files): ping, echo returns, footsteps, creature steps/alert/reveal, heartbeat, catch, escape, cave drone with tension. Spatial: stereo pan + distance falloff from the player. |
| 2026-12-23 | Sound effects / Music (incl. ambience) / Vibration toggles added to the pause menu ahead of the M6 settings screen, saved with Capacitor Preferences (`src/services/prefs.ts`). |
| 2026-12-23 | Every sound must be audible on a phone speaker (which plays little below ~250 Hz): deep tones are only for headphones, each sound also has content above 250 Hz. Guarded by a CI level check with a minimum per sound. |
| 2026-12-23 | Phone sound mode: **Mute → game silent** (with a short "Phone on Mute" note); Vibrate and Sound → game sound plays (it is media audio). Audio pauses when the app goes to the background. |
| 2026-12-23 | Wall/ring glow is a blurred glow layer (WebGL Blur filter) instead of full-screen bloom; it switches itself off (cheap stroked glow) if the phone averages under 48 fps. |
| 2026-12-23 | Heartbeat (sound, haptic, red vignette, slight chromatic split) is driven by the nearest *hunting* creature within 8 tiles, and more gently by a patrolling one within 3.5 tiles. |
| 2026-12-23 | M4 level format: tiles `# . P E ~ h C D X` plus items `m o k f c l` in the map; `levers` link lever tiles to door tiles; optional `flood` (`fromRow`, `rowsPerSecond`, `delaySeconds`), `startStones` and `hint` (one-line tip shown at the start). |
| 2026-12-23 | Objects work by **touch** (within 0.6 tiles), with no "use" button: pick-ups, levers, locked doors (with a key) and beacons. Echo stones: carry up to 3, used up when thrown, range 7 tiles (a tap throws 5 tiles the way you last moved), landing noise 6 tiles, lights walls within 2.5 tiles. |
| 2026-12-23 | Creature details: Sleeper rush 5 tiles/s (faster than running, 4.3); Stalker follows your trail at 2 tiles/s (slower than walking, faster than sneaking); **sneaking leaves no trail** and stones don't fool it; Mimic fake pings show real walls shifted 1–2 tiles, and it calls like the exit; one real pulse exposes it for the rest of the attempt. |
| 2026-12-23 | Checkpoints restore the state you had at the beacon (stones, keys, pick-ups, levers, doors); creatures reset; a flood restarts 7 rows below the beacon. Crystal walls reflect like mirrors (mirror image of the origin), once, within the pulse's range. |
| 2026-12-23 | Every level hides **3 fireflies**; tests prove each level's twist matters (its bot route without the key move gets caught). First launch → level 1 directly; later launches continue the last level; a simple level list in the pause menu until the M6 level map. |
| 2026-12-23 | The test app ("Echo Dev", `.debug`) opens every level in Choose level so each can be checked on the phone; the release app unlocks levels by escaping. |
| 2026-12-23 | M5 music: one generated piece per zone (pad chords + sparse bell notes, all above ~170 Hz so phone speakers play it), on the Music bus with the ambience, about 10 dB under the footsteps' loudest; tension speeds the notes and adds a low pulse. The exit also hums within 6 tiles. |
| 2026-12-23 | M5 accessibility: sound arrows on by default (colours: red creature, gold exit, green firefly, white stone, blue water, orange world), subtitles off by default (`[words, direction]`, direction left/right/above/below/close), text size 1×/1.15×/1.3×. A Mimic's bell shows the same gold arrow as the exit (its trick works without sound too). "Reduce flashing & motion" is labelled **Calmer effects** in the menu. |
| 2026-12-23 | M6 start screen: animated (user's request) with a live simulated cave behind the title (`src/levels/menu-cave.json`; the player hides in an alcove so it can never be caught); "Tap to start" once per app session, which also unlocks audio. Launches after the first open it; the first launch still goes straight to level 1. |
| 2026-12-23 | M6 stars build on each other: 2 stars need all fireflies, 3 also need par or fewer pings. The name screen comes after the stars of the first escape and before the result card (which shows the name); skipping saves a generated `Diver_NNNN`. |
| 2026-12-23 | M6 settings add "Buttons on the: Left/Right" (left-handed mode) and "Frame rate: Smooth (up to 120) / Battery saver (60)". Language shows English only until translations exist. Diagnostics moved from the pause menu to Settings. |
| 2026-12-23 | Share uses `@capacitor/share` + `@capacitor/filesystem` (PNG written to the app cache, shared through the existing FileProvider); no storage permission needed. |
| 2026-12-23 | Capture mode (`?bot&at=…&hold=…` on the web build) plays bot routes on a virtual clock; CI job "Screenshots (tall phone)" saves 1080×2340 shots of key moments with the runner's Chrome via `playwright-core` (no browser download). |
| 2026-12-24 | M7 levels 6–15 as designed in section 6. Two new level options: `pingLimit` (Silent Path: 3 pings; further pings are refused, the HUD counts down) and `echo` (Echo Chamber: 2, every noise radius and the ping's reach multiplied). Crystal Garden's lesson is visual (reflections light hidden walls), so its test compares what a ping lights with and without the crystals. |
| 2026-12-24 | Every level's bot route collects all 3 fireflies within par (a test checks it), so three stars are always possible. Bot routes may use `"find": true` on a `goto` to walk the shortest path, avoiding water. |
| 2026-12-24 | The level map shows one zone per page (‹ › and page dots; each zone has its own accent colour) instead of all 15 levels on one screen. Zone names: The Caves, The Sunken Station, The Hollow. |
| 2026-12-24 | Visual style: the **holographic look** (floor scan grid lit by the ping, wall ticks and sparks, segmented ping ring, diver reticle, visor overlay) replaces plain "Neon Sonar" everywhere, after the user tried it on level 3. It only decorates what the simulation reveals. The classic look stays in the code for comparison shots (`look=classic`). |
| 2026-12-24 | The HUD always shows the level's number and name at the top; the pause menu's title is "Level N · Name". |
| 2026-12-24 | Daily Dive generator (`src/sim/daily.ts`): a stack of rooms (cave, Sleeper passage, flooded room with a dry path, guard room with a stone, Mimic cave with a false-exit pocket) built from the seed `daily:<day>:<attempt>`; the first candidate whose bot route escapes with 3 fireflies within par on five seeds in 25–110 s ships. Twist pool: sleepers, flooded, guards, mimic, silent (ping limit = par), dark (no glow moss), exitSleepers, crystal. Par = route pings + 3. |
| 2026-12-24 | Daily Dive opens once level 3 is finished (all open in the test app); the menu shows "Daily streak N · best M" in gold and "Daily Dive · done today" once played; the day's best is stored as level `daily-<day>`. The streak shown is 0 once a whole day was missed. |
| 2026-12-24 | Play screenshots are **1080 × 1920** (9:16), not the phone's 1080 × 2340: Play rejects screenshots whose long side is more than twice the short one. The clip is level 1 (first ping to escape), 720 × 1280 at 30 fps, recorded frame by frame in capture mode (`film`); ffmpeg comes from the `ffmpeg-static` npm package (downloads from GitHub), installed unsaved in the CI job only. The promo video on Play is a YouTube link, so the MP4 is for uploading there. |
| 2026-12-24 | Store title **"Echo: See With Sound"**. The icon and feature graphic are drawn from HTML in `store/art/` and committed as PNGs (rendered once locally, so fonts don't vary between machines). |
| 2026-12-24 | Milestone 9 (accounts) stays off for the launch. **Android Auto Backup** is on with explicit rules (`res/xml/backup_rules.xml` up to Android 11, `data_extraction_rules.xml` from 12) that include only `CapacitorStorage.xml`, where all progress and settings live; cloud backup and device transfer. The privacy policy and the data safety notes say no personal data is collected and explain that Android's own backup goes to the player's Google account, never to the developer. |
