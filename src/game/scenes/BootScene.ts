import Phaser from 'phaser';

/**
 * Milestone 0 placeholder: true-black screen, a faint title, and a sonar ring on every tap.
 * Replaced by the real scenes from milestone 2 on.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    const scale = this.registry.get('renderScale') as number;
    const cam = this.cameras.main;
    cam.setOrigin(0, 0).setZoom(scale);

    const width = this.scale.width / scale;
    const height = this.scale.height / scale;

    this.add
      .text(width / 2, height / 2, 'ECHO', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '28px',
        color: '#2de2e6',
      })
      .setOrigin(0.5)
      .setAlpha(0.35)
      .setLetterSpacing(12);

    this.add
      .text(width / 2, height / 2 + 40, 'tap to ping', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#5a7a80',
      })
      .setOrigin(0.5);

    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      this.ping(pointer.worldX, pointer.worldY);
    });
  }

  private ping(x: number, y: number): void {
    const ring = this.add.graphics();
    const maxRadius = Math.max(this.scale.width, this.scale.height) / 2;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 1400,
      ease: 'Cubic.easeOut',
      onUpdate: (tween) => {
        const t = tween.getValue() ?? 0;
        ring.clear();
        ring.lineStyle(2, 0x2de2e6, 1 - t);
        ring.strokeCircle(x, y, 8 + t * maxRadius);
      },
      onComplete: () => ring.destroy(),
    });
  }
}
