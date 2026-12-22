import Phaser from 'phaser';
import './style.css';
import { BootScene } from './game/scenes/BootScene';
import { measureViewport } from './game/viewport';

const parent = document.getElementById('game');
if (!parent) throw new Error('#game element missing');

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
  scene: [BootScene],
});

window.addEventListener('resize', () => {
  const v = measureViewport(parent);
  game.registry.set('renderScale', v.renderScale);
  game.scale.setGameSize(Math.round(v.width * v.renderScale), Math.round(v.height * v.renderScale));
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy(true));
}
