import Phaser from 'phaser';
import { FixedTimestep, TICK_RATE } from '../../sim/fixedTimestep';
import {
  appVersion,
  displayInfo,
  exitApp,
  type DisplayInfo,
  haptics,
  isNative,
  keepScreenAwake,
  listenToLifecycle,
  platformName,
} from '../../services/platform';
import { readSafeArea, type SafeArea } from '../viewport';

const CYAN = 0x2de2e6;
const MAGENTA = 0xff2bd6;
const AMBER = 0xffc46b;
const HOLD_MS = 400;
const FONT = 'system-ui, -apple-system, Roboto, sans-serif';

interface DialogButton {
  readonly label: string;
  readonly action: () => void;
}

/**
 * Milestone 1 placeholder + phone diagnostics. Shows frame rate, display refresh rate, pixel ratio and
 * safe-area insets, and tests haptics, the back button and pause/resume. Replaced in milestone 2.
 */
export class DiagnosticsScene extends Phaser.Scene {
  private renderScale = 1;
  private viewW = 0;
  private viewH = 0;
  private safe: SafeArea = { top: 0, right: 0, bottom: 0, left: 0 };
  private info!: Phaser.GameObjects.Text;
  private dialog: Phaser.GameObjects.Container | null = null;
  private dialogKind: 'pause' | 'exit' | null = null;
  private sim = new FixedTimestep();
  private simTicks = 0;
  private simTicksPerSecond = 0;
  private secondMs = 0;
  private frameDeltas: number[] = [];
  private pressStartMs = 0;
  private paused = false;
  private version = '…';
  private display: DisplayInfo | null = null;

  constructor() {
    super('Diagnostics');
  }

  create(): void {
    this.renderScale = (this.registry.get('renderScale') as number | undefined) ?? 1;
    this.cameras.main.setOrigin(0, 0).setZoom(this.renderScale);
    this.viewW = this.scale.width / this.renderScale;
    this.viewH = this.scale.height / this.renderScale;
    this.safe = readSafeArea();
    this.sim = new FixedTimestep();
    this.frameDeltas = [];
    this.dialog = null;
    this.dialogKind = null;
    this.paused = false;

    this.drawSafeAreaGuides();
    this.drawLabels();
    this.info = this.text(this.safe.left + 14, this.safe.top + 40, '', 13, '#8fb3b8');
    this.info.setLineSpacing(4);

    void appVersion().then((v) => (this.version = v));

    this.input.on(Phaser.Input.Events.POINTER_DOWN, () => {
      this.pressStartMs = this.time.now;
    });
    this.input.on(Phaser.Input.Events.POINTER_UP, (p: Phaser.Input.Pointer) => {
      if (this.dialog) return;
      const big = this.time.now - this.pressStartMs >= HOLD_MS;
      this.ping(p.worldX, p.worldY, big);
    });

    keepScreenAwake(true);
    const unlisten = listenToLifecycle({
      onPause: () => this.onAppPause(),
      onResume: () => this.onAppResume(),
      onBack: () => this.onBack(),
    });

    const onResize = (): void => {
      this.scene.restart();
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      unlisten();
      keepScreenAwake(false);
      this.scale.off(Phaser.Scale.Events.RESIZE, onResize);
    });
  }

  override update(_time: number, delta: number): void {
    if (this.paused) return;
    this.frameDeltas.push(delta);
    if (this.frameDeltas.length > 120) this.frameDeltas.shift();

    this.simTicks += this.sim.advance(delta, () => undefined);
    this.secondMs += delta;
    if (this.secondMs >= 1000) {
      this.simTicksPerSecond = Math.round((this.simTicks * 1000) / this.secondMs);
      this.simTicks = 0;
      this.secondMs = 0;
      this.refreshInfo();
    }
  }

  private refreshInfo(): void {
    const sorted = [...this.frameDeltas].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 16.7;
    const hz = Math.round(1000 / median);
    // Peak: 10th-percentile frame time, i.e. the rate while touching (Samsung boosts on touch).
    const fast = sorted[Math.floor(sorted.length * 0.1)] ?? median;
    const peakHz = Math.round(1000 / fast);
    void displayInfo().then((d) => (this.display = d));
    const d = this.display;
    const rates = d?.modes
      ? [...new Set(d.modes.map((m) => Math.round(m.refreshRate)))].sort((a, b) => a - b).join('/')
      : '';
    const renderer = this.game.renderer.type === Phaser.WEBGL ? 'WebGL' : 'Canvas';
    const s = this.safe;
    const build = (import.meta.env.VITE_BUILD_ID ?? 'local').slice(0, 20);
    this.info.setText(
      [
        `build   ${build}`,
        `app     ${platformName()} · ${this.version}`,
        `render  ${renderer}`,
        `fps     ${this.game.loop.actualFps.toFixed(0)}  (display ≈ ${hz} Hz · peak ${peakHz})`,
        `sim     ${this.simTicksPerSecond} ticks/s  (fixed ${TICK_RATE})`,
        `pixels  dpr ${window.devicePixelRatio.toFixed(2)} · scale ${this.renderScale.toFixed(2)}`,
        `view    ${this.viewW.toFixed(0)}×${this.viewH.toFixed(0)} css · ${this.scale.width}×${this.scale.height} px`,
        `safe    top ${s.top} · bottom ${s.bottom} · left ${s.left} · right ${s.right}`,
        ...(d
          ? [
              `device  ${d.model} · Android ${d.androidVersion} (API ${d.sdkInt})`,
              `modes   ${rates} Hz · now ${Math.round(d.currentRefreshRate ?? 0)} Hz`,
              `ids     current ${d.currentModeId ?? '?'} · preferred ${d.preferredModeId}`,
              `power   saving ${d.powerSaveMode ? 'ON (limits to 60 Hz)' : 'off'}`,
            ]
          : []),
      ].join('\n'),
    );
  }

  private drawSafeAreaGuides(): void {
    const g = this.add.graphics();
    const { top, right, bottom, left } = this.safe;
    g.fillStyle(MAGENTA, 0.12);
    if (top > 0) g.fillRect(0, 0, this.viewW, top);
    if (bottom > 0) g.fillRect(0, this.viewH - bottom, this.viewW, bottom);
    if (left > 0) g.fillRect(0, 0, left, this.viewH);
    if (right > 0) g.fillRect(this.viewW - right, 0, right, this.viewH);
    g.lineStyle(1, MAGENTA, 0.6);
    g.strokeRect(
      left + 0.5,
      top + 0.5,
      this.viewW - left - right - 1,
      this.viewH - top - bottom - 1,
    );
  }

  private drawLabels(): void {
    const { top, bottom, left } = this.safe;
    this.text(left + 14, top + 12, 'ECHO · diagnostics', 15, '#2de2e6').setLetterSpacing(2);
    const hint = isNative()
      ? 'tap: small ping · hold: big ping · back: exit dialog'
      : 'tap: small ping · hold: big ping';
    this.text(this.viewW / 2, this.viewH - bottom - 18, hint, 13, '#5a7a80').setOrigin(0.5, 1);
    this.text(
      this.viewW / 2,
      this.viewH - bottom - 40,
      'magenta = outside the safe area',
      12,
      '#7a3a6e',
    ).setOrigin(0.5, 1);
  }

  private text(
    x: number,
    y: number,
    value: string,
    size: number,
    color: string,
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, value, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      resolution: this.renderScale,
    });
  }

  private ping(x: number, y: number, big: boolean): void {
    if (big) haptics.heavy();
    else haptics.light();
    const reach = Math.hypot(this.viewW, this.viewH) * (big ? 0.9 : 0.45);
    this.ring(x, y, reach, big ? 1700 : 1100, big ? 3 : 2);
    if (big) this.time.delayedCall(180, () => this.ring(x, y, reach * 0.7, 2200, 1.5));
    this.flashDot(x, y);
  }

  private ring(x: number, y: number, reach: number, duration: number, width: number): void {
    const g = this.add.graphics();
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration,
      ease: 'Cubic.easeOut',
      onUpdate: (tween) => {
        const t = tween.getValue() ?? 0;
        g.clear();
        g.lineStyle(width, CYAN, (1 - t) * 0.9);
        g.strokeCircle(x, y, 6 + t * reach);
      },
      onComplete: () => g.destroy(),
    });
  }

  private flashDot(x: number, y: number): void {
    const dot = this.add.circle(x, y, 5, AMBER, 1);
    this.tweens.add({
      targets: dot,
      alpha: 0,
      scale: 2.2,
      duration: 450,
      onComplete: () => dot.destroy(),
    });
  }

  // Lifecycle -----------------------------------------------------------------------------------

  private onAppPause(): void {
    this.paused = true;
    keepScreenAwake(false);
  }

  private onAppResume(): void {
    // Resume into a pause menu, never straight back into play (spec 2.4).
    if (this.dialogKind !== 'pause') this.showPauseDialog();
  }

  private onBack(): void {
    if (this.dialogKind === 'pause') this.resumePlay();
    else if (this.dialogKind === 'exit') this.closeDialog();
    else this.showExitDialog();
  }

  private showPauseDialog(): void {
    this.openDialog('pause', 'Paused', [{ label: 'Resume', action: () => this.resumePlay() }]);
  }

  private showExitDialog(): void {
    this.openDialog('exit', 'Leave Echo?', [
      { label: 'Stay', action: () => this.closeDialog() },
      { label: 'Leave', action: () => exitApp() },
    ]);
  }

  private resumePlay(): void {
    this.closeDialog();
    this.paused = false;
    keepScreenAwake(true);
  }

  private openDialog(kind: 'pause' | 'exit', title: string, buttons: DialogButton[]): void {
    this.closeDialog();
    const w = this.viewW;
    const h = this.viewH;
    const shade = this.add.rectangle(0, 0, w, h, 0x000000, 0.8).setOrigin(0).setInteractive();
    const heading = this.text(w / 2, h / 2 - 70, title, 24, '#e8f6f7').setOrigin(0.5);
    const items: Phaser.GameObjects.GameObject[] = [shade, heading];
    const bw = 132;
    const bh = 52; // ≥ 48 dp touch target
    const gap = 16;
    const total = buttons.length * bw + (buttons.length - 1) * gap;
    buttons.forEach((b, i) => {
      const x = w / 2 - total / 2 + i * (bw + gap) + bw / 2;
      const y = h / 2 + 10;
      const box = this.add
        .rectangle(x, y, bw, bh, 0x041214, 1)
        .setStrokeStyle(1.5, CYAN, 0.8)
        .setInteractive({ useHandCursor: true });
      const label = this.text(x, y, b.label, 17, '#2de2e6').setOrigin(0.5);
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => box.setScale(0.96));
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => box.setScale(1));
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => {
        haptics.light();
        b.action();
      });
      items.push(box, label);
    });
    this.dialog = this.add.container(0, 0, items).setDepth(100);
    this.dialogKind = kind;
  }

  private closeDialog(): void {
    this.dialog?.destroy(true);
    this.dialog = null;
    this.dialogKind = null;
  }
}
