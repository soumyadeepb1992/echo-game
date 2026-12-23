import Phaser from 'phaser';
import './style.css';
import { readCaptureConfig, readScreenCapture } from './game/debug/capture';
import { DiagnosticsScene } from './game/scenes/DiagnosticsScene';
import { GameScene } from './game/scenes/GameScene';
import { CreditsScene } from './ui/scenes/CreditsScene';
import { MapScene } from './ui/scenes/MapScene';
import { MenuScene } from './ui/scenes/MenuScene';
import { NameScene } from './ui/scenes/NameScene';
import { ProfileScene } from './ui/scenes/ProfileScene';
import { SettingsScene } from './ui/scenes/SettingsScene';
import { loadMeta, meta } from './services/meta';
import { audio } from './services/audio';
import { haptics, isTestBuild, setupSystemBars } from './services/platform';
import { loadSettings, onSettingsChange, prefs, type Settings } from './services/prefs';
import { campaign, campaignOptions, loadCampaign } from './services/campaign';
import { LEVELS } from './levels';
import { measureViewport } from './game/viewport';

const parent = document.getElementById('game');
if (!parent) throw new Error('#game element missing');

setupSystemBars();

// Saved settings first, so the first sound and buzz already respect them.
await loadSettings();
await loadCampaign(LEVELS.length);
await loadMeta();
campaignOptions.allLevelsOpen = await isTestBuild();

/**
 * Which screen opens (spec 1.1, 10): the very first launch goes straight into level 1 with no
 * menus; once you have escaped a level or have a name, the animated start screen.
 */
function firstScene(): string {
  const q = new URLSearchParams(window.location.search);
  if (q.has('diag')) return 'Diagnostics';
  if (readCaptureConfig()) return 'Game';
  const shot = readScreenCapture();
  if (shot) return shot.screen.charAt(0).toUpperCase() + shot.screen.slice(1);
  const played = Object.keys(meta.progress.levels).length > 0 || campaign.unlocked > 0;
  return played || meta.user ? 'Menu' : 'Game';
}

const initial = measureViewport(parent);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent,
  backgroundColor: '#000000',
  banner: false,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: Math.round(initial.width * initial.renderScale),
    height: Math.round(initial.height * initial.renderScale),
  },
  callbacks: {
    preBoot: (g) => g.registry.set('renderScale', initial.renderScale),
  },
  // The first scene in the list starts automatically.
  // The first scene in the list starts automatically. Keys, not class names: the production
  // build shortens class names.
  scene: (() => {
    const all: [string, typeof Phaser.Scene][] = [
      ['Menu', MenuScene],
      ['Game', GameScene],
      ['Map', MapScene],
      ['Settings', SettingsScene],
      ['Profile', ProfileScene],
      ['Credits', CreditsScene],
      ['Name', NameScene],
      ['Diagnostics', DiagnosticsScene],
    ];
    const first = firstScene();
    return [...all.filter(([k]) => k === first), ...all.filter(([k]) => k !== first)].map(
      ([, scene]) => scene,
    );
  })(),
});

const applySettings = (s: Settings): void => {
  audio.setEnabled(s.sound, s.music);
  haptics.enabled = s.haptics;
  // Battery saver caps drawing at 60 fps; the simulation always runs at 60 ticks/s.
  if (!readCaptureConfig() && !readScreenCapture()) game.loop.setFPSLimit(s.fps60 ? 60 : 0);
};
applySettings(prefs);
onSettingsChange(applySettings);

window.addEventListener('resize', () => {
  const v = measureViewport(parent);
  game.registry.set('renderScale', v.renderScale);
  game.scale.setGameSize(Math.round(v.width * v.renderScale), Math.round(v.height * v.renderScale));
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy(true));
}
