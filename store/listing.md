# Google Play listing: text and form answers (spec 13.4)

Copy these into the Play Console. The pictures: `store/icon-512.png`, `store/feature-1024x500.png`,
and the phone screenshots and gameplay clip from the latest CI run's **`echo-store`** artifact
(Actions → latest run on `main` → Artifacts).

## Store listing

**App name** (max 30): `Echo: See With Sound`

**Short description** (max 80):

> Escape pitch-dark caves by sound. Ping to see, sneak past what hunts by ear.

**Full description** (max 4000):

> You wake in a cave so dark you can't see your own hands. The only way out is to listen.
>
> Tap the sonar and a ring of sound sweeps out, lighting the walls in neon for a heartbeat before
> the dark swallows them again. Hold to ping further. Remember the way, then move.
>
> But every sound you make carries. Footsteps, splashes, the clank of a lever, your own ping:
> the creatures of the deep hunt by ear.
>
> • Sleepers lie still until a noise wakes them, then rush faster than you can run.
> • Listeners patrol and follow whatever they hear.
> • The Stalker follows your footsteps. Sneak, and you leave no trail.
> • The Mimic copies the exit's call and shows you walls that aren't there.
>
> Sneak to stay quiet. Throw stones to lure hunters away. Hide in alcoves. Find the three
> fireflies in every level, and escape in as few pings as you can for three stars.
>
> FEATURES
> • 15 hand-made levels in three zones: the Caves, the Sunken Station and the Hollow
> • Daily Dive: a new cave every day, the same for every player, with its own twist. Keep your
>   streak going!
> • A holographic sonar look made for dark rooms and OLED screens
> • Made for headphones: hear where every sound comes from. Playable on a phone speaker too, with
>   sound arrows and subtitles
> • Haptics on every ping, step and heartbeat
> • Calmer effects, bigger text and left-handed controls
> • Share a picture of your result
> • No ads, no accounts, no data collected. Works offline.

**Category:** Game → Puzzle (or Adventure). **Tags:** stealth, puzzle, atmospheric.

**Contact email:** the developer account's email (entered in the Play Console; not stored here).
**Website:** <https://github.com/soumyadeepb1992/echo-game>
**Privacy policy:** <https://soumyadeepb1992.github.io/echo-game/privacy.html>

**Promo video (optional):** Play takes a YouTube link. Upload `gameplay.mp4` from the `echo-store`
artifact to YouTube (unlisted is fine) and paste its link.

## App content forms

**Privacy policy:** the URL above.

**Ads:** No, the app contains no ads.

**App access:** All functionality is available without special access (no login).

**Data safety:**

- Does your app collect or share any of the required user data types? **No.**
- Progress, settings and the chosen name are stored on the device and never sent to the developer
  or any server: no personal data is collected or shared. Sharing a result card uses Android's
  share sheet, started by the user.
- **Android Auto Backup** is on, limited to the one save file (`CapacitorStorage.xml`: progress,
  settings, chosen name). Android puts it in the player's own Google account backup and restores
  it on reinstall or a new phone; the developer never receives it. The privacy policy says so.
  If the Console's data safety help asks about backups, this is Android's system backup, not a
  transfer to the developer.
- Phase 2 (accounts, milestone 9) will change this: email address and username for the account,
  cloud-saved progress. Update this form and `PRIVACY.md` before that release.

**Content rating (IARC questionnaire):** category Game. Answers:

- Violence: fantasy creatures chase the player; being caught shows a red flash and the attempt
  restarts. No blood, no injury, no death shown. (Mild fantasy threat.)
- Fear: dark, tense atmosphere with a heartbeat sound; no horror imagery.
- No sexual content, language, drugs, alcohol, tobacco or gambling.
- Users can't interact or share content with each other inside the app (Share opens the system
  share sheet with a picture of the player's result).
- No location sharing, no purchases.

Expected result: a low age rating (e.g. PEGI 7 / ESRB Everyone 10+ for mild fantasy threat).

**Target audience:** 13 and over (avoids the extra rules for apps aimed at children; the game is
still suitable for younger players).

**News app:** No. **Government app:** No. **Financial features:** None. **Health:** None.
