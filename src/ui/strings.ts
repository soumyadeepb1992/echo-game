/**
 * Every word shown to players goes through `t()` (CLAUDE.md, from milestone 6), so the game can be
 * translated later (spec 10: English first, e.g. Japanese next). Placeholders look like `{name}`.
 */
const en = {
  // Start screen
  'menu.tagline': 'See with sound.',
  'menu.tap': 'Tap to start',
  'menu.play': 'Play',
  'menu.continue': 'Continue · {level}',
  'menu.daily': 'Daily Dive',
  'menu.dailySoon': 'Daily Dive · coming soon',
  'menu.settings': 'Settings',
  'menu.profile': 'Profile',
  'menu.credits': 'Credits',
  'menu.leaveTitle': 'Leave Echo?',
  'menu.leave': 'Leave',
  'menu.stay': 'Stay',
  // Map
  'map.title': 'Choose a level',
  'map.stars': '★ {n} of {total}',
  'map.zone1': 'Zone 1 · The Caves',
  'map.zone1.blurb': 'Learn to listen in the dark.',
  'map.zone2': 'Zone 2 · The Sunken Station',
  'map.zone2.blurb': 'Water, levers and something that follows.',
  'map.zone3': 'Zone 3 · The Hollow',
  'map.zone3.blurb': 'Crystal, false calls and the deep.',
  'map.locked': 'Escape level {n} to open this one',
  // Shared
  'common.back': 'Back',
  'common.on': 'On',
  'common.off': 'Off',
  // Settings
  'settings.title': 'Settings',
  'settings.sound': 'Sound effects: {v}',
  'settings.music': 'Music: {v}',
  'settings.haptics': 'Vibration: {v}',
  'settings.cues': 'Sound arrows: {v}',
  'settings.subtitles': 'Subtitles: {v}',
  'settings.calm': 'Calmer effects: {v}',
  'settings.text': 'Text size: {v}',
  'settings.textNormal': 'Normal',
  'settings.textLarge': 'Large',
  'settings.textLarger': 'Larger',
  'settings.hand': 'Buttons on the: {v}',
  'settings.handRight': 'Right',
  'settings.handLeft': 'Left',
  'settings.fps': 'Frame rate: {v}',
  'settings.fps120': 'Smooth (up to 120)',
  'settings.fps60': 'Battery saver (60)',
  'settings.language': 'Language: English',
  'settings.diagnostics': 'Diagnostics',
  // Profile
  'profile.title': 'Profile',
  'profile.noName': 'No name yet',
  'profile.change': 'Change name',
  'profile.choose': 'Choose a name',
  'profile.cleared': 'Levels escaped: {n} of {total}',
  'profile.stars': 'Stars: {n} of {total}',
  'profile.fireflies': 'Fireflies found: {n}',
  'profile.pings': 'Pings sent: {n}',
  'profile.signIn': 'Sign-in: coming soon',
  'profile.signInNote': 'Your progress is saved on this phone.',
  // Name
  'name.title': 'Choose your name',
  'name.lead': 'It goes on your result cards.',
  'name.placeholder': 'Your name',
  'name.rules': '3–16 letters, numbers or _',
  'name.save': 'Save',
  'name.random': 'Pick one for me',
  'name.skip': 'Skip',
  'name.error.empty': 'Type a name first.',
  'name.error.too_short': 'At least 3 characters, please.',
  'name.error.too_long': 'At most 16 characters, please.',
  'name.error.invalid_chars': 'Only letters, numbers and _ please.',
  'name.error.reserved': 'That name is taken. Try another.',
  'name.error.blocked': "That name isn't allowed. Try another.",
  // Credits
  'credits.title': 'Credits',
  'credits.made': 'Echo · made by soumyadeepb1992',
  'credits.code': 'Built with Phaser (MIT) and Capacitor (MIT)',
  'credits.art': 'Every sound and picture is made in code for this game.',
  'credits.privacy': 'Privacy: Echo keeps your name and progress on this phone only.',
  'credits.policy': 'The full privacy policy comes with version 1.0.',
  'credits.version': 'Version {v}',
  // In the level
  'hud.pings': 'PINGS {n} · PAR {par}',
  'hud.pingsLeft': 'PINGS LEFT {n} · PAR {par}',
  'hud.noPings': 'NO PINGS LEFT',
  'hud.level': '{n} · {name}',
  'hud.fireflies': 'FIREFLIES {n}/{total}',
  'hud.keys': 'KEY ×{n}',
  'hud.headphones': 'Best with headphones',
  'hud.muted': 'Phone on Mute: no sound',
  'intro.level': 'Level {n}',
  'intro.details': 'Par {par} pings · {flies} fireflies',
  'intro.best': 'Best: {stars}',
  'intro.limit': 'Only {n} pings in this level',
  // Pause
  'pause.title': 'Paused',
  'pause.titleLevel': 'Level {n} · {name}',
  'pause.resume': 'Resume',
  'pause.restart': 'Restart level',
  'pause.settings': 'Settings',
  'pause.map': 'Quit to map',
  // Result
  'result.escaped': 'Escaped',
  'result.next': 'Next level',
  'result.retry': 'Retry',
  'result.map': 'Map',
  'result.share': 'Share',
  'result.shareText': 'I escaped {level} in Echo: {stars}. See with sound.',
  'result.zoneDone': 'You escaped the Caves. More of the deep is on its way.',
  'result.newBest': 'New best!',
  'card.pings': 'Pings',
  'card.par': 'par {par}',
  'card.time': 'Time',
  'card.fireflies': 'Fireflies',
  'card.caught': 'Caught {n}×',
  // Subtitles (spec 9)
  'sub.steps': '{who} steps',
  'sub.running': '{who} running',
  'sub.wakes': 'Sleeper wakes, snarling',
  'sub.growl': 'growl, coming to look',
  'sub.breath': 'slow breathing',
  'sub.fakePing': 'a ping, not yours',
  'sub.bell': 'exit bell',
  'sub.stone': 'stone clacks',
  'sub.lever': 'lever clanks',
  'sub.door': 'door grinds open',
  'sub.fireflyCaught': 'firefly caught',
  'sub.fireflyHum': 'firefly humming',
  'sub.floodNear': 'water roaring close',
  'sub.flood': 'water rising',
  'sub.listener': 'Listener',
  'sub.sleeper': 'Sleeper',
  'sub.stalker': 'Stalker',
  'sub.mimic': 'something',
  'dir.left': 'left',
  'dir.right': 'right',
  'dir.above': 'above',
  'dir.below': 'below',
  'dir.close': 'close',
} as const;

export type StringKey = keyof typeof en;

/** All strings, for tests. */
export const STRINGS: Readonly<Record<StringKey, string>> = en;

export function t(key: StringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  );
}

/** "★★☆" for 2 of 3 stars. */
export function starText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars));
}
