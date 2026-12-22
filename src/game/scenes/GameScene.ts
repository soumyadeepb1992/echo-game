import Phaser from 'phaser';
import { LEVELS } from '../../levels';
import {
  exitApp,
  haptics,
  isNative,
  keepScreenAwake,
  listenToLifecycle,
} from '../../services/platform';
import { FixedTimestep } from '../../sim/fixedTimestep';
import { Simulation, type SimEvent, type TickInput } from '../../sim/simulation';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import { Joystick } from '../input/Joystick';
import { PulseButton } from '../input/PulseButton';
import { WorldRenderer } from '../render/WorldRenderer';
import { Dialog, type DialogButton } from '../ui/Dialog';
import { COLORS, FONT } from '../ui/theme';
import { readSafeArea, type SafeArea } from '../viewport';

/** Tiles visible across the screen width. */
const TILES_ACROSS = 9;
/** Where the player sits vertically (0 = top): a little high, as the thumbs cover the bottom. */
const PLAYER_SCREEN_Y = 0.44;
const RESTART_AFTER_CATCH_MS = 650;

type DialogKind = 'pause' | 'result';

/**
 * Milestone 2: the first playable slice. Runs the pure simulation on a fixed timestep and draws
 * it with simple Neon Sonar graphics. Controls: floating joystick (anywhere) + Pulse button.
 */
export class GameScene extends Phaser.Scene {
  private rs = 1;
  private viewW = 0;
  private viewH = 0;
  private safe: SafeArea = { top: 0, right: 0, bottom: 0, left: 0 };
  private tile = 40;
  private sim!: Simulation;
  private loop = new FixedTimestep();
  private prevPlayer: Vec2 = { x: 0, y: 0 };
  private renderPlayer: Vec2 = { x: 0, y: 0 };
  private world!: WorldRenderer;
  private worldLayer!: Phaser.GameObjects.Container;
  private hudLayer!: Phaser.GameObjects.Container;
  private hudGraphics!: Phaser.GameObjects.Graphics;
  private flash!: Phaser.GameObjects.Rectangle;
  private pingText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private joystick = new Joystick();
  private pulse = new PulseButton(0, 0);
  private pauseButton = { x: 0, y: 0, r: 26 };
  private pausePointer: number | null = null;
  private pendingPing: number | null = null;
  private keyboardPingAt: number | null = null;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private dialog: Dialog | null = null;
  private dialogKind: DialogKind | null = null;
  private paused = false;
  private restartAt: number | null = null;
  private hasMoved = false;
  private hasPinged = false;
  private now = 0;

  constructor() {
    super('Game');
  }

  create(): void {
    this.rs = (this.registry.get('renderScale') as number | undefined) ?? 1;
    this.viewW = this.scale.width / this.rs;
    this.viewH = this.scale.height / this.rs;
    this.safe = readSafeArea();
    this.tile = this.viewW / TILES_ACROSS;
    this.now = this.time.now;

    const level = LEVELS[0];
    if (!level) throw new Error('no levels');
    this.sim = new Simulation(level, `${level.data.id}:${Date.now()}`);
    this.loop = new FixedTimestep();
    this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
    this.renderPlayer = { ...this.prevPlayer };
    this.dialog = null;
    this.dialogKind = null;
    this.paused = false;
    this.restartAt = null;
    this.pendingPing = null;
    this.hasMoved = false;
    this.hasPinged = false;
    this.joystick = new Joystick();

    // Two cameras: the world camera follows the player; the HUD camera stays still.
    this.worldLayer = this.add.container(0, 0);
    this.hudLayer = this.add.container(0, 0).setDepth(10);
    const cam = this.cameras.main;
    cam.setOrigin(0, 0).setZoom(this.rs).setBackgroundColor(0x000000);
    cam.ignore(this.hudLayer);
    const hudCam = this.cameras
      .add(0, 0, this.scale.width, this.scale.height)
      .setOrigin(0, 0)
      .setZoom(this.rs);
    hudCam.ignore(this.worldLayer);

    this.world = new WorldRenderer(this, this.worldLayer, this.tile, level.exit);
    this.createHud(level.data.name, level.data.par);
    this.createInput();
    this.centerCamera(true);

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

  // HUD ------------------------------------------------------------------------------------------

  private text(
    x: number,
    y: number,
    value: string,
    size: number,
    color: string,
  ): Phaser.GameObjects.Text {
    const t = this.add.text(x, y, value, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      resolution: this.rs,
    });
    this.hudLayer.add(t);
    return t;
  }

  private createHud(name: string, par: number): void {
    const { top, bottom, left, right } = this.safe;
    this.hudGraphics = this.add.graphics();
    this.hudLayer.add(this.hudGraphics);

    this.pingText = this.text(left + 16, top + 14, '', 14, COLORS.textMid);
    this.updatePingText(par);

    const title = this.text(this.viewW / 2, top + 52, name, 20, COLORS.textBright).setOrigin(0.5);
    this.tweens.add({ targets: title, alpha: 0, delay: 2200, duration: 900 });

    this.hintText = this.text(
      this.viewW / 2,
      this.viewH - bottom - 150,
      'Drag anywhere to move · push further to run\nTap the ping button to see · hold it to see further',
      13,
      COLORS.textDim,
    )
      .setOrigin(0.5)
      .setAlign('center')
      .setLineSpacing(6);

    this.pauseButton = { x: this.viewW - right - 34, y: top + 30, r: 26 };
    this.pulse = new PulseButton(this.viewW - right - 70, this.viewH - bottom - 78);

    this.flash = this.add.rectangle(0, 0, this.viewW, this.viewH, COLORS.red, 0).setOrigin(0);
    this.hudLayer.add(this.flash);
  }

  private updatePingText(par: number): void {
    this.pingText.setText(`PINGS ${this.sim.pingsUsed} · PAR ${par}`);
  }

  // Input ----------------------------------------------------------------------------------------

  private createInput(): void {
    // Joystick + pulse + a spare finger. Pointers belong to the game, so add them only once.
    if (this.input.manager.pointersTotal < 4)
      this.input.addPointer(4 - this.input.manager.pointersTotal);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) =>
      this.onPointerDown(p),
    );
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) =>
      this.onPointerMove(p),
    );
    this.input.on(Phaser.Input.Events.POINTER_UP, (p: Phaser.Input.Pointer) => this.onPointerUp(p));
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, (p: Phaser.Input.Pointer) =>
      this.onPointerUp(p),
    );

    const kb = this.input.keyboard;
    if (kb) {
      this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT,CTRL,SPACE,ESC') as Record<
        string,
        Phaser.Input.Keyboard.Key
      >;
      kb.on('keydown-SPACE', () => {
        if (this.keyboardPingAt === null && !this.dialog) this.keyboardPingAt = this.now;
      });
      kb.on('keyup-SPACE', () => {
        if (this.keyboardPingAt === null) return;
        const held = this.now - this.keyboardPingAt;
        this.keyboardPingAt = null;
        this.queuePing(held < 160 ? 0 : Math.min(1, (held - 160) / 900));
      });
      kb.on('keydown-ESC', () => this.onBack());
    }
  }

  private css(p: Phaser.Input.Pointer): { x: number; y: number } {
    return { x: p.x / this.rs, y: p.y / this.rs };
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    const { x, y } = this.css(p);
    if (this.dialog) {
      this.dialog.press(x, y);
      return;
    }
    if (Math.hypot(x - this.pauseButton.x, y - this.pauseButton.y) <= this.pauseButton.r + 8) {
      this.pausePointer = p.id;
      return;
    }
    if (this.pulse.pointerId === null && this.pulse.contains(x, y)) {
      this.pulse.press(p.id, this.now);
      return;
    }
    if (this.joystick.pointerId === null) this.joystick.start(p.id, x, y);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (this.joystick.pointerId === p.id) {
      const { x, y } = this.css(p);
      this.joystick.move(x, y);
    }
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    const { x, y } = this.css(p);
    if (this.dialog) {
      this.dialog.release(x, y);
      return;
    }
    if (this.pausePointer === p.id) {
      this.pausePointer = null;
      if (Math.hypot(x - this.pauseButton.x, y - this.pauseButton.y) <= this.pauseButton.r + 16) {
        haptics.light();
        this.openPause();
      }
      return;
    }
    if (this.pulse.pointerId === p.id) {
      this.queuePing(this.pulse.release(this.now));
      return;
    }
    if (this.joystick.pointerId === p.id) this.joystick.end();
  }

  private queuePing(charge: number): void {
    if (this.sim.status === 'playing' && !this.paused) this.pendingPing = charge;
  }

  private currentInput(): TickInput {
    let { x, y } = this.joystick.vector;
    const k = this.keys;
    if (this.joystick.pointerId === null && k.W) {
      const kx = (k.D?.isDown || k.RIGHT?.isDown ? 1 : 0) - (k.A?.isDown || k.LEFT?.isDown ? 1 : 0);
      const ky = (k.S?.isDown || k.DOWN?.isDown ? 1 : 0) - (k.W.isDown || k.UP?.isDown ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        const mag = k.SHIFT?.isDown ? 1 : k.CTRL?.isDown ? 0.35 : 0.65;
        const len = Math.hypot(kx, ky);
        x = (kx / len) * mag;
        y = (ky / len) * mag;
      }
    }
    return { moveX: x, moveY: y };
  }

  // Simulation -----------------------------------------------------------------------------------

  override update(time: number, delta: number): void {
    this.now = time;
    if (!this.paused && !this.dialog) {
      if (this.sim.status === 'caught' && this.restartAt !== null && time >= this.restartAt) {
        this.restartAt = null;
        this.sim.restartFromCheckpoint();
        this.world.resetEffects();
        this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
        this.centerCamera(true);
      }
      this.pulse.update(time);
      const input = this.currentInput();
      if (input.moveX !== 0 || input.moveY !== 0) this.hasMoved = true;
      this.loop.advance(delta, () => {
        this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
        const charge = this.pendingPing;
        this.pendingPing = null;
        const events = this.sim.step(charge === null ? input : { ...input, ping: { charge } });
        for (const e of events) this.onSimEvent(e);
      });
    }

    const a = this.loop.alpha;
    this.renderPlayer = {
      x: this.prevPlayer.x + (this.sim.player.x - this.prevPlayer.x) * a,
      y: this.prevPlayer.y + (this.sim.player.y - this.prevPlayer.y) * a,
    };
    this.centerCamera(false);
    const charge =
      this.keyboardPingAt !== null
        ? Math.min(1, Math.max(0, (time - this.keyboardPingAt - 160) / 900))
        : this.pulse.charge(time);
    this.world.draw(time, this.renderPlayer, charge);
    this.drawHud(time);
  }

  private onSimEvent(e: SimEvent): void {
    this.world.handle(e, this.now, this.sim.player);
    switch (e.type) {
      case 'ping':
        this.hasPinged = true;
        if (e.charge >= 0.5) {
          haptics.heavy();
          this.cameras.main.shake(140, 0.003 * e.charge);
        } else {
          haptics.light();
        }
        this.updatePingText(this.sim.level.data.par);
        break;
      case 'caught':
        haptics.caught();
        this.cameras.main.shake(220, 0.012);
        this.flash.setAlpha(0.55);
        this.tweens.add({ targets: this.flash, alpha: 0, duration: 600 });
        this.restartAt = this.now + RESTART_AFTER_CATCH_MS;
        this.joystick.end();
        break;
      case 'escaped':
        haptics.medium();
        this.joystick.end();
        this.time.delayedCall(450, () => this.showResult());
        break;
      default:
        break;
    }
  }

  private centerCamera(snap: boolean): void {
    const cam = this.cameras.main;
    const tx = this.renderPlayer.x * this.tile - this.viewW / 2;
    const ty = this.renderPlayer.y * this.tile - this.viewH * PLAYER_SCREEN_Y;
    if (snap) {
      cam.setScroll(tx, ty);
      return;
    }
    // Gentle follow, framerate independent.
    const k = 1 - Math.pow(0.0001, this.game.loop.delta / 1000);
    cam.setScroll(cam.scrollX + (tx - cam.scrollX) * k, cam.scrollY + (ty - cam.scrollY) * k);
  }

  private drawHud(now: number): void {
    const g = this.hudGraphics;
    g.clear();
    if (this.hasMoved && this.hasPinged && this.hintText.alpha === 1) {
      this.tweens.add({ targets: this.hintText, alpha: 0, duration: 800 });
    }
    // Pause button.
    const pb = this.pauseButton;
    g.lineStyle(1.5, COLORS.cyan, 0.5);
    g.strokeCircle(pb.x, pb.y, pb.r * 0.8);
    g.fillStyle(COLORS.cyan, 0.7);
    g.fillRect(pb.x - 6, pb.y - 7, 4, 14);
    g.fillRect(pb.x + 2, pb.y - 7, 4, 14);

    this.joystick.draw(g);
    this.pulse.draw(g, now, this.sim.pingCooldown / TUNING.pulse.cooldownTicks);
  }

  // Dialogs & lifecycle --------------------------------------------------------------------------

  private openDialog(
    kind: DialogKind,
    title: string,
    lines: string[],
    buttons: DialogButton[],
  ): void {
    this.closeDialog();
    this.joystick.end();
    if (this.pulse.pointerId !== null) this.pulse.release(this.now);
    this.dialog = new Dialog(this, this.hudLayer, {
      viewW: this.viewW,
      viewH: this.viewH,
      renderScale: this.rs,
      title,
      lines,
      buttons,
    });
    this.dialogKind = kind;
  }

  private closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = null;
    this.dialogKind = null;
  }

  private openPause(): void {
    const buttons: DialogButton[] = [
      { label: 'Resume', action: () => this.resume() },
      { label: 'Restart level', action: () => this.scene.restart() },
      { label: 'Diagnostics', action: () => this.scene.start('Diagnostics') },
    ];
    if (isNative()) buttons.push({ label: 'Leave Echo', action: () => exitApp() });
    this.openDialog('pause', 'Paused', [], buttons);
  }

  private resume(): void {
    this.closeDialog();
    this.paused = false;
    keepScreenAwake(true);
  }

  private showResult(): void {
    const s = Math.round(this.sim.elapsedMs / 1000);
    const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const par = this.sim.level.data.par;
    const lines = [`Time ${time}   ·   Pings ${this.sim.pingsUsed} (par ${par})`];
    if (this.sim.caughtCount > 0) lines.push(`Caught ${this.sim.caughtCount}×`);
    this.openDialog('result', 'Escaped', lines, [
      { label: 'Play again', action: () => this.scene.restart() },
    ]);
  }

  private onAppPause(): void {
    this.paused = true;
    keepScreenAwake(false);
  }

  private onAppResume(): void {
    // Resume into the pause menu, never straight back into danger (spec 2.4).
    if (!this.dialog) this.openPause();
  }

  private onBack(): void {
    if (this.dialogKind === 'pause') this.resume();
    else if (this.dialogKind === null) this.openPause();
  }
}
