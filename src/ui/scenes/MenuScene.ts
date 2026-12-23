import Phaser from 'phaser';
import { createTextures } from '../../game/render/textures';
import { WorldRenderer } from '../../game/render/WorldRenderer';
import { COLORS, FONT } from '../../game/ui/theme';
import menuCave from '../../levels/menu-cave.json';
import { audio } from '../../services/audio';
import { exitApp, haptics, isNative } from '../../services/platform';
import { campaign, campaignOptions } from '../../services/campaign';
import { meta } from '../../services/meta';
import { liveStreak } from '../../services/progress/merge';
import { prefs } from '../../services/prefs';
import { utcDay } from '../../sim/daily';
import { FixedTimestep } from '../../sim/fixedTimestep';
import { parseLevel } from '../../sim/level';
import { Simulation, type SimEvent, type TickInput } from '../../sim/simulation';
import { t } from '../strings';
import { UiScene } from '../UiScene';

export interface MenuSceneData {
  /** Coming back from another screen: no title animation, buttons straight away. */
  readonly skipIntro?: boolean;
}

/** Tiles across the screen on the start screen (the game shows 9). */
const TILES_ACROSS = 12;
/** Where the sonar (and the title) sit, as a fraction of the screen height. */
const TITLE_Y = 0.27;
/** The hidden player's alcove in menu-cave.json. */
const ALCOVE = { x: 8.5, y: 13.5 };
/** The sonar pings every few seconds, alternating small and big. */
const PING_EVERY = 230;
const LETTERS = ['E', 'C', 'H', 'O'];

const MENU_LEVEL = parseLevel(menuCave);

/**
 * The animated start screen (spec 10, item 3; milestone 6). Behind the title a real cave runs in
 * the simulation: the sonar pings on its own from a hidden alcove, the walls light up in neon,
 * and a Listener patrols, comes to look at the noise, and leaves red ripples. The title's letters
 * light up as each ring passes. "Tap to start" (which also unlocks the sound) brings in the menu.
 */
export class MenuScene extends UiScene {
  /** The first tap happens once per app session. */
  private static started = false;
  private skipIntro = false;
  private sim!: Simulation;
  private loop = new FixedTimestep();
  private world!: WorldRenderer;
  private worldLayer!: Phaser.GameObjects.Container;
  private tile = 40;
  private letters: Phaser.GameObjects.Text[] = [];
  private tagline!: Phaser.GameObjects.Text;
  private tapText!: Phaser.GameObjects.Text;
  private streakText: Phaser.GameObjects.Text | null = null;
  private startAt = 0;
  private tappedAt: number | null = null;
  private lastPingAt = -Infinity;
  private pendingPing: number | null = null;

  constructor() {
    super('Menu');
  }

  init(data: MenuSceneData): void {
    this.skipIntro = data.skipIntro ?? false;
  }

  protected override prepare(): void {
    createTextures(this);
    this.tile = this.viewW / TILES_ACROSS;
    this.sim = new Simulation(MENU_LEVEL, 'menu');
    this.sim.player.x = ALCOVE.x;
    this.sim.player.y = ALCOVE.y;
    this.loop = new FixedTimestep();
    this.worldLayer = this.add.container(
      this.viewW / 2 - ALCOVE.x * this.tile,
      this.viewH * TITLE_Y - ALCOVE.y * this.tile,
    );
    this.world = new WorldRenderer(
      this,
      this.worldLayer,
      this.tile,
      MENU_LEVEL,
      this.sim.grid,
      this.sim.walls,
      this.rs,
    );
    this.world.calm = prefs.reduceMotion;
    this.world.reticle = false;
    this.startAt = this.now;
    this.lastPingAt = -Infinity;
    this.pendingPing = null;
    audio.setZone(1);
    // Returning from a menu screen, or capturing the menu: the start tap is already done.
    const tapped = MenuScene.started || this.skipIntro || this.capture?.flags.has('tapped');
    this.tappedAt = tapped ? this.now - 10_000 : null;
  }

  protected build(): void {
    const cy = this.viewH * TITLE_Y;
    // The title, letter by letter so each can light up on its own.
    const size = Math.round(Math.min(72, this.viewW * 0.17));
    const style = {
      fontFamily: FONT,
      fontSize: `${size}px`,
      fontStyle: '300',
      color: COLORS.textBright,
      resolution: this.rs,
    };
    const probe = this.add.text(0, 0, 'M', style);
    const gap = probe.width * 0.38;
    probe.destroy();
    this.letters = LETTERS.map((ch) =>
      this.add.text(0, cy, ch, style).setOrigin(0.5).setShadow(0, 0, '#2de2e6', 16, true, true),
    );
    const widths = this.letters.map((l) => l.width);
    const total = widths.reduce((s, w) => s + w, 0) + gap * (LETTERS.length - 1);
    let x = this.viewW / 2 - total / 2;
    this.letters.forEach((l, i) => {
      l.setX(x + (widths[i] ?? 0) / 2);
      x += (widths[i] ?? 0) + gap;
    });
    this.ui.add(this.letters);
    this.tagline = this.text(
      this.viewW / 2,
      cy + size * 0.75,
      t('menu.tagline'),
      16,
      COLORS.textMid,
    );
    this.tapText = this.text(
      this.viewW / 2,
      this.viewH - this.safe.bottom - 120,
      t('menu.tap'),
      17,
      COLORS.textCyan,
    );

    const w = Math.min(300, this.viewW - 56);
    const h = 50;
    const items = [
      { label: t('menu.play'), action: () => this.go('Map'), style: 'primary' as const },
      this.dailyButton(),
      { label: t('menu.settings'), action: () => this.go('Settings') },
      { label: t('menu.profile'), action: () => this.go('Profile') },
      { label: t('menu.credits'), action: () => this.go('Credits') },
    ];
    let y = Math.max(cy + size + 40, this.viewH - this.safe.bottom - 24 - items.length * (h + 10));
    // Spec 6.1: current and best Daily Dive streaks on the main menu.
    const streak = meta.progress.daily;
    this.streakText =
      streak.best > 0
        ? this.text(
            this.viewW / 2,
            y - 16,
            t('menu.streak', { n: liveStreak(streak, utcDay(Date.now())), best: streak.best }),
            13,
            '#ffd27a',
          ).setAlpha(0)
        : null;
    for (const it of items) {
      this.buttons.add({ x: this.viewW / 2, y: y + h / 2, w, h, ...it });
      y += h + 10;
    }
    this.updateIntro(this.now);
  }

  /** Daily Dive: opens after level 3 (spec 6.1); says so once today's dive is done. */
  private dailyButton(): { label: string; action: () => void; disabled?: boolean } {
    const open = campaignOptions.allLevelsOpen || campaign.unlocked >= 3;
    if (!open) return { label: t('menu.dailyLocked'), action: () => undefined, disabled: true };
    const today = utcDay(Date.now());
    const done = meta.progress.daily.lastCompletedDay === today;
    return {
      label: done ? t('menu.dailyDone') : t('menu.daily'),
      action: () => this.go('Game', { daily: today }),
    };
  }

  protected override buttonsLive(): boolean {
    return this.tappedAt !== null && this.now - this.tappedAt > 300;
  }

  protected override onTap(): void {
    if (this.tappedAt !== null) return;
    this.tappedAt = this.now;
    MenuScene.started = true;
    audio.unlock();
    haptics.medium();
    this.pendingPing = 1; // a big ping greets the tap
  }

  protected override tick(now: number, delta: number): void {
    this.loop.advance(delta, () => this.step());
    // The player's glow sits behind the title; the alcove's "hidden" dimming isn't wanted here.
    this.world.draw(now, {
      player: this.sim.player,
      hidden: false,
      charge: null,
      checkpoint: -1,
      flood: null,
      itemPresent: (id) => this.sim.isItemPresent(id),
      leverPulled: () => false,
      lockOpen: () => false,
      aim: null,
    });
    audio.setTension(0); // keeps the music going
    this.updateIntro(now);
  }

  private step(): void {
    let input: TickInput = { moveX: 0, moveY: 0 };
    const tick = this.sim.tick;
    if (this.pendingPing !== null) {
      input = { ...input, ping: { charge: this.pendingPing } };
      this.pendingPing = null;
    } else if (tick % PING_EVERY === 40) {
      input = { ...input, ping: { charge: tick % (PING_EVERY * 2) === 40 ? 0.7 : 0 } };
    }
    for (const e of this.sim.step(input)) this.onSimEvent(e);
  }

  private onSimEvent(e: SimEvent): void {
    this.world.handle(e, this.now, this.sim.player, this.lastPingAt === -Infinity);
    switch (e.type) {
      case 'ping':
        this.lastPingAt = this.now;
        audio.ping(e.charge);
        break;
      case 'footstep':
        if (e.who === 'creature') audio.creatureStep(e.x, e.y, e.alerted, e.kind, e.water);
        break;
      case 'creature-alerted':
        audio.creatureAlert(e.x, e.y);
        break;
      default:
        break;
    }
  }

  /** Letters appear one by one, then flare each time a ring leaves the sonar. */
  private updateIntro(now: number): void {
    const t0 = this.skipIntro ? 10_000 : now - this.startAt;
    const flare = Math.exp(-(now - this.lastPingAt) / 260);
    this.letters.forEach((l, i) => {
      const k = Phaser.Math.Clamp((t0 - 250 - i * 170) / 420, 0, 1);
      const shimmer = 0.92 + 0.08 * Math.sin(now / 340 + i * 1.9);
      l.setAlpha(k * shimmer * (0.85 + 0.15 * flare));
      l.setScale(1 + 0.12 * (1 - k) ** 2 + 0.04 * flare);
      l.setShadow(0, 0, '#2de2e6', 10 + 22 * flare, true, true);
    });
    this.tagline.setAlpha(Phaser.Math.Clamp((t0 - 1300) / 600, 0, 1));
    const tapped = this.tappedAt !== null;
    this.tapText.setAlpha(
      tapped ? 0 : Phaser.Math.Clamp((t0 - 1900) / 500, 0, 1) * (0.55 + 0.45 * Math.sin(now / 420)),
    );
    const since = tapped ? now - (this.tappedAt ?? now) : -1;
    for (let i = 0; i < this.buttons.count; i++) {
      this.buttons.setAlpha(i, tapped ? Phaser.Math.Clamp((since - 150 - i * 80) / 260, 0, 1) : 0);
    }
    this.streakText?.setAlpha(tapped ? Phaser.Math.Clamp((since - 150) / 260, 0, 1) : 0);
  }

  protected back(): void {
    if (!isNative()) return;
    this.openDialog(
      t('menu.leaveTitle'),
      [],
      [
        { label: t('menu.leave'), action: () => exitApp() },
        { label: t('menu.stay'), action: () => this.closeDialog() },
      ],
    );
  }

  protected override restartData(): object {
    // A resize (the page settling at launch, or rotation) keeps the "Tap to start" state.
    return { skipIntro: this.tappedAt !== null };
  }
}
