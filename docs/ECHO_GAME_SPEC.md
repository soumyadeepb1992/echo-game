# Echo — Game Specification & Build Brief

> Working title: **Echo**. This document is the source of truth for building the game. Read it fully before writing code. Build in the milestones in section 14, commit after each one, and keep this file updated whenever a design decision changes.
>
> **Name note:** several games on Google Play already use "Echo" in their names. Keep "Echo" as the code name, but choose a distinctive store title before publishing (see section 13.4).

---

## 1. Elevator pitch

You wake up in total darkness. You can't see a thing, but every sound you make sends out an **echo pulse** that briefly lights up the walls around you in glowing lines. The catch: **the creatures in the dark are blind, and they hunt by sound.** Every ping that shows you the way also tells them where you are.

**Target feeling:** tense, quiet, clever. "I need to see… but if I ping now, it hears me."

**Genre:** real-time stealth/exploration puzzle. **Session length:** levels take 1–4 minutes. Fully playable offline. Best with headphones, but fully playable without sound (section 9).

---

## 2. Platform, build & delivery requirements

### 2.1 Target devices
| Item | Requirement |
|---|---|
| Primary device | Android phones, specifically the **Samsung Galaxy S25 Ultra**: tall ~19.5:9 high-DPI **AMOLED** screen, 120 Hz, punch-hole camera, gesture navigation |
| Also must work | Mid-range Android phones at a steady 60 fps |
| Orientation | **Portrait** |
| Minimum Android version | Whatever the chosen Capacitor version supports; target the **API level Google Play currently requires** for new apps (check at build time, don't guess) |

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

### 2.3 "Nothing installed locally" rule (important)
The developer **does not want Node.js, Java, Android Studio or the Android SDK installed on their PC.** Therefore:
- **All building, testing and packaging happens in GitHub Actions.** Never tell the developer to run `npm`, `npx`, `gradle` or `keytool` on their machine.
- If you (Claude Code) run in an environment where Node is available (e.g. a cloud session), you may run lint/tests there for speed, but **CI is the source of truth**.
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

Levels are **data-driven JSON** (tile grid + entities + creature routes + par pulses + checkpoints). The camera follows the player; levels can be larger than the screen. Write a **level validator** that runs in tests: exit reachable, all fireflies reachable, all links valid, checkpoints on walkable tiles.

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

**Optional after v1:** *Endless Depths* mode: procedurally generated mazes from a seed, with a **daily seed** everyone shares.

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
2. First launch: "Play with headphones" note, then **choose your username** (guest profile, section 11)
3. Main menu: Play, Settings, Profile, Credits
4. Zone map / level select with stars and locks
5. Level intro card (name, par pings, firefly count)
6. Pause menu (Resume, Restart, Settings, Quit to Map)
7. Level complete (stars, pings used, time, Next / Retry / Map)
8. Settings: music, SFX, haptics, sound direction indicators, subtitles, reduce flashing & motion, left-handed mode, 60/120 fps cap, UI scale, language (English first; structure all strings for later localisation, e.g. Japanese)
9. Profile: username, stats (levels cleared, stars, total pings), sign-in status ("coming soon" until milestone 9)
10. Credits & licences, Privacy policy link

**Tutorial:** zone 1 teaches through play with one-line contextual hints. No walls of text.

---

## 11. Users: username & login

Design for growth from day one; ship in two phases.

### Phase 1 (v1, offline): guest profile
- First launch: the player picks a **username**, stored locally with a generated guest UUID.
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
2. **`release.yml`** (on a pushed tag `v*`, e.g. `v0.1.0`):
   everything in `ci.yml`, plus:
   - Build a **signed release APK** (`assembleRelease`) and a **signed release AAB** (`bundleRelease`).
   - `versionName` = tag without the `v`; `versionCode` = derived automatically and always increasing (e.g. from the tag: major×10000 + minor×100 + patch, or the workflow run number).
   - Create a **GitHub Release** for the tag and attach: `echo-vX.Y.Z.apk`, `echo-vX.Y.Z.aab`, and release notes from `CHANGELOG.md`.
   - If signing secrets are missing, fail with a clear message explaining which secrets to add.
3. **`pages.yml`** (on push to `main`, optional): deploy the web build to **GitHub Pages** as a quick phone-browser preview. (Free GitHub accounts only support Pages on public repositories; skip this workflow if the repo is private.)
4. **`create-upload-key.yml`** (manual trigger, run once; see 13.2).
5. **`bootstrap-android.yml`** (manual, run once if needed; see 2.3).

### 13.2 Signing (no local tools needed)
Google Play needs AABs signed with an **upload key**. Because nothing is installed locally, generate it in CI:
- `create-upload-key.yml` (manual trigger with inputs for the key alias) generates a new keystore with `keytool` on the runner using a strong random password, then uploads **one workflow artifact** containing: the keystore file, a text file with the passwords and alias, and the keystore's base64 text (ready to paste into a secret). Set the artifact **retention to 1 day**.
- The developer downloads it, **stores a backup somewhere safe** (password manager or offline drive), then adds these **repository secrets** in GitHub (Settings → Secrets and variables → Actions):
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- Then they delete that workflow run so the artifact is gone.
- Document this step by step in the README, written for a non-expert.
- Recommend that the repository be **private** at least while the key artifact exists.
- Use **Play App Signing** in the Play Console (Google holds the app signing key; ours is only the upload key, which Google can reset if it's ever lost).

### 13.3 How the developer tests on the S25 Ultra
- **Every commit:** open the latest `ci.yml` run on GitHub → download the debug APK artifact → install on the phone (allow "install unknown apps" for the browser/files app once).
- **Releases:** download the APK from the GitHub Release page on the phone and install.
- **Quick look:** open the GitHub Pages link in Chrome on the phone (if enabled).
- Write these steps in the README.

### 13.4 Google Play readiness (document in README; don't automate uploads yet)
- **Application ID** (e.g. `com.<developername>.echo`): permanent once published. **Ask the developer** what to use before creating the Android project.
- A distinctive **store title** (not just "Echo"), short and long descriptions, icon (512×512), feature graphic (1024×500), phone screenshots. Generate the icon and feature graphic in the game's art style as part of milestone 8.
- **Privacy policy** hosted at a public URL (e.g. a page on GitHub Pages) and `PRIVACY.md` in the repo.
- Data safety form notes (what data is collected: none in Phase 1; account email and username in Phase 2).
- Content rating questionnaire notes (mild fantasy threat, no violence shown).
- The first AAB is uploaded **manually** in the Play Console. Note in the README that Google may require new personal developer accounts to run a closed test with a minimum number of testers before going to production; the developer should check the current rule in the Play Console.
- Optional later: automate uploads to an internal testing track with a Play service account.

---

## 14. Milestones (build in this order; commit and summarise after each)

0. **Setup:** project scaffold, folder structure, `CLAUDE.md`, README skeleton, `.gitignore`, `ci.yml` building the web version and running tests. Ask the developer for the **application ID** before creating the Android project.
1. **Android pipeline first:** Capacitor Android project committed (via `bootstrap-android.yml` if needed). `ci.yml` produces an installable **debug APK** of a placeholder scene. Confirm with the developer that it installs and runs on the S25 Ultra **before** building gameplay (catches pipeline problems early).
2. **Core sim with simple graphics:** movement + joystick, walls, visibility polygon, pulse reveal, noise events and propagation, Listener creature, catching, exit. Tests for noise and visibility.
3. **All creatures and objects** from sections 4–5; level JSON loader + validator; zone 1 levels (1–5) with bot routes and passing tests.
4. **Art & feel pass:** full Neon Sonar look, pulse and reveal effects, heartbeat vignette, particles, catch effect. Review screenshots at a tall phone aspect ratio critically before moving on.
5. **Audio & haptics** (section 8) and accessibility cues (section 9).
6. **Menus & meta:** all screens, stars, unlocks, local saves, settings, guest username flow.
7. **Content:** levels 6–15 with bot routes; difficulty curve pass.
8. **Release pipeline:** `create-upload-key.yml`, `release.yml` producing signed **APK + AAB** on a tag and attaching them to a GitHub Release; store assets; privacy policy; README release guide. Tag **v1.0.0**.
9. **Accounts (Phase 2):** Supabase auth, unique usernames, merge guest progress, cloud save, account deletion. Behind a feature flag.
10. *(Optional)* Endless Depths with daily seed; leaderboards.

**Definition of done for every milestone:** CI is green, no TypeScript errors, no console errors, the debug APK from CI installs and runs on the phone, `CHANGELOG.md` updated, and a short summary listing what to test by hand.

---

## 15. Out of scope for v1
- Multiplayer
- Ads and in-app purchases
- iOS build (keep code portable so Capacitor iOS can be added later)
- Automatic Play Store uploads
