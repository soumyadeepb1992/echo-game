import Phaser from 'phaser';
import './style.css';
import { DiagnosticsScene } from './game/scenes/DiagnosticsScene';
import { GameScene } from './game/scenes/GameScene';
import { audio } from './services/audio';
import { haptics, isTestBuild, setupSystemBars } from './services/platform';
import { loadSettings, onSettingsChange, prefs, type Settings } from './services/prefs';
import { campaignOptions, loadCampaign } from './services/campaign';
import { LEVELS } from './levels';
import { measureViewport } from './game/viewport';

const parent = document.getElementById('game');
if (!parent) throw new Error('#game element missing');

setupSystemBars();

// Saved settings first, so the first sound and buzz already respect them.
await loadSettings();
// First launch: straight into level 1; later launches continue the level last played.
await loadCampaign(LEVELS.length);
campaignOptions.allLevelsOpen = await isTestBuild();
const applySettings = (s: Settings): void => {
  audio.setEnabled(s.sound, s.music);
  haptics.enabled = s.haptics;
};
applySettings(prefs);
onSettingsChange(applySettings);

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
  // The first scene starts automatically; add ?diag to the URL to open diagnostics on the web.
  scene: new URLSearchParams(window.location.search).has('diag')
    ? [DiagnosticsScene, GameScene]
    : [GameScene, DiagnosticsScene],
});

window.addEventListener('resize', () => {
  const v = measureViewport(parent);
  game.registry.set('renderScale', v.renderScale);
  game.scale.setGameSize(Math.round(v.width * v.renderScale), Math.round(v.height * v.renderScale));
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy(true));
}
