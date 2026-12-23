import Phaser from 'phaser';
import { LEVELS } from '../../levels';
import { audio } from '../../services/audio';
import { haptics, keepScreenAwake, listenToLifecycle, soundMode } from '../../services/platform';
import { prefs } from '../../services/prefs';
import { campaign, completeLevel, playLevel } from '../../services/campaign';
import { meta, recordDaily, recordLevel } from '../../services/meta';
import { applyDailyCompletion } from '../../services/progress/merge';
import { starsFor } from '../../services/progress/stars';
import { shareImage } from '../../services/share';
import { NAME_DONE, type NameSceneData } from '../../ui/scenes/NameScene';
import { CARD_H, CARD_W, drawResultCard, type CardSegment } from '../../ui/resultCard';
import { applyRow, settingRows } from '../../ui/settingsRows';
import { starText, t, type StringKey } from '../../ui/strings';
import type { StarCount } from '../../services/progress/ProgressStore';
import { BotDriver } from '../../sim/bot';
import { dailyDive, type DailyDive } from '../../sim/daily';
import { FixedTimestep, TICK_MS } from '../../sim/fixedTimestep';
import { Simulation, type SimEvent, type TickInput } from '../../sim/simulation';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import {
  CAPTURE_FAST_TICKS,
  CAUGHT_ROUTE,
  captureClock,
  momentReached,
  publishCaptureState,
  readCaptureConfig,
  useVirtualClock,
  type CaptureConfig,
} from '../debug/capture';
import { Joystick } from '../input/Joystick';
import { PulseButton } from '../input/PulseButton';
import { StoneButton } from '../input/StoneButton';
import { createTextures, TEX } from '../render/textures';
import type { Look } from '../render/FutureLook';
import { WorldRenderer, type DrawState } from '../render/WorldRenderer';
import { Dialog, type DialogButton } from '../ui/Dialog';
import { COMPLETE_TIMING, LevelComplete } from '../ui/LevelComplete';
import { SoundCues, type CueKind } from '../ui/SoundCues';
import { COLORS, FONT } from '../ui/theme';
import { readSafeArea, type SafeArea } from '../viewport';

/** Tiles visible across the screen width. */
const TILES_ACROSS = 9;
/** Where the player sits vertically (0 = top): a little high, as the thumbs cover the bottom. */
const PLAYER_SCREEN_Y = 0.44;
const RESTART_AFTER_CATCH_MS = 650;
/** Heartbeat (spec 7, 8): an alerted creature within this many tiles starts it. */
const HEART_RANGE = 8;
/** A patrolling creature this close also raises the heartbeat, more gently. */
const HEART_RANGE_CALM = 3.5;
const BEAT_SLOW_MS = 1150;
const BEAT_FAST_MS = 400;
/** Frames slower than this on average turn the glow blur off (the most expensive effect). */
const GLOW_MIN_FPS = 48;
/** The exit (and a Mimic pretending to be it) calls every 2.4 s (spec 4). */
const EXIT_CALL_MS = 2400;
/** A tap on the stone button throws this far ahead of you. */
const TAP_THROW = 5;

export interface GameSceneData {
  /** Index into LEVELS; defaults to the level the campaign is on. */
  readonly level?: number;
  /** A UTC day, "YYYY-MM-DD": play that day's Daily Dive instead of a level. */
  readonly daily?: string;
}

/** "24 Dec 2026" for a "YYYY-MM-DD" day. */
export function dailyDate(day: string): string {
  const [y = '', m = '1', d = '1'] = day.split('-');
  const months = t('daily.months').split(',');
  return t('daily.date', { d: String(Number(d)), m: months[Number(m) - 1] ?? m, y });
}

/** What covers the level: a menu, the level-complete sequence, or the name screen over it. */
type DialogKind = 'pause' | 'settings' | 'complete' | 'naming';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The zone a level belongs to, from its id ("z1-03-…" → 1). */
const zoneOf = (id: string): number => Number(/^z(\d+)-/.exec(id)?.[1] ?? 1);

/** Words for creature sounds in subtitles. */
const CREATURE_NAME: Readonly<Record<string, StringKey>> = {
  listener: 'sub.listener',
  sleeper: 'sub.sleeper',
  stalker: 'sub.stalker',
  mimic: 'sub.mimic',
};

/**
 * The game. Runs the pure simulation on a fixed timestep and draws it in the Neon Sonar style,
 * with sound and haptics designed together (milestone 3 feel pass).
 * Controls: floating joystick (anywhere) + Pulse button.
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
  /** The holographic look's visor: corner brackets, scan lines and a slow scanning band. */
  private visorBand: Phaser.GameObjects.Rectangle | null = null;
  private look: Look = 'classic';
  private vignette!: Phaser.GameObjects.Image;
  private staticFx!: Phaser.GameObjects.TileSprite;
  private flash!: Phaser.GameObjects.Rectangle;
  private pingText!: Phaser.GameObjects.Text;
  private invText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private soundNote!: Phaser.GameObjects.Text;
  private titleText!: Phaser.GameObjects.Text;
  /** The level intro card under the title (spec 10 item 5). */
  private introTexts: Phaser.GameObjects.Text[] = [];
  private complete: LevelComplete | null = null;
  private stars: StarCount = 1;
  /** Every wall piece the player revealed, for the result card's picture of the cave. */
  private revealed = new Map<number, CardSegment>();
  private cues!: SoundCues;
  /** HUD texts and their base font sizes, for the text size setting. */
  private sizedTexts: [Phaser.GameObjects.Text, number][] = [];
  private nextHumCueAt = 0;
  // Timed HUD effects, driven by game time (not tweens) so captures are exact.
  private startedAt: number | null = null;
  private hintFadeAt: number | null = null;
  private flashAt = -Infinity;
  private flashStrength = 0;
  private zoomAt = -Infinity;
  private joystick = new Joystick();
  private pulse = new PulseButton(0, 0);
  private stoneButton = new StoneButton(0, 0);
  private pendingThrow: Vec2 | null = null;
  /** Last direction you moved in (a tapped stone flies this way). */
  private facing: Vec2 = { x: 0, y: -1 };
  private nextExitCallAt = 0;
  private levelIndex = 0;
  /** The Daily Dive being played, or null in a campaign level. */
  private daily: DailyDive | null = null;
  private dailyDay: string | null = null;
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
  private charging = false;
  private now = 0;
  /** This frame's length in ms (virtual in capture mode). */
  private frameDelta = 16;
  // Heartbeat and catch effects.
  private heart = 0;
  private nextBeatAt = 0;
  private lastBeatAt = -Infinity;
  private caughtAt = -Infinity;
  private barrel: Phaser.Filters.Barrel | null = null;
  // Automatic quality check for the glow blur.
  private frameTimes: number[] = [];
  private glowCheckAt = 0;
  // Capture mode (web screenshots only).
  private capture: CaptureConfig | null = null;
  private bot: BotDriver | null = null;
  private captureFrame = 0;
  private captureMomentAt: number | null = null;

  constructor() {
    super('Game');
  }

  init(data: GameSceneData): void {
    this.levelIndex = Math.min(LEVELS.length - 1, Math.max(0, data.level ?? campaign.current));
    this.dailyDay = data.daily ?? null;
  }

  /** What to restart with: the same level, or the same day's Daily Dive. */
  private sameLevel(): GameSceneData {
    return this.daily ? { daily: this.daily.day } : { level: this.levelIndex };
  }

  /** "Level 3 · The Listener", or "Daily Dive · 24 Dec 2026". */
  private fullTitle(): string {
    return this.daily
      ? t('daily.title', { date: dailyDate(this.daily.day) })
      : t('pause.titleLevel', { n: this.levelIndex + 1, name: this.sim.level.data.name });
  }

  create(): void {
    this.rs = (this.registry.get('renderScale') as number | undefined) ?? 1;
    this.viewW = this.scale.width / this.rs;
    this.viewH = this.scale.height / this.rs;
    this.safe = readSafeArea();
    this.tile = this.viewW / TILES_ACROSS;
    this.now = this.time.now;
    createTextures(this);

    this.capture = readCaptureConfig();
    if (this.capture) this.levelIndex = Math.min(LEVELS.length - 1, this.capture.level);
    const day = this.capture ? this.capture.daily : this.dailyDay;
    this.daily = day ? dailyDive(day) : null;
    const level = this.daily?.level ?? LEVELS[this.levelIndex];
    if (!level) throw new Error('no levels');
    if (!this.capture && !this.daily) playLevel(this.levelIndex);
    if (this.capture) {
      useVirtualClock(this.game.loop);
      captureClock.next = this.capture.at ? TICK_MS * CAPTURE_FAST_TICKS : TICK_MS;
      haptics.enabled = false; // browsers refuse vibration before a real tap
    }
    this.captureFrame = 0;
    this.captureMomentAt = null;
    const seed = this.capture?.seed ?? `${level.data.id}:${Date.now()}`;
    this.sim = new Simulation(level, seed);
    this.bot = this.capture
      ? new BotDriver(this.capture.route === 'caught' ? CAUGHT_ROUTE : level.data.botRoute)
      : null;
    this.loop = new FixedTimestep();
    this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
    this.renderPlayer = { ...this.prevPlayer };
    this.dialog = null;
    this.dialogKind = null;
    this.paused = false;
    this.restartAt = null;
    this.pendingPing = null;
    this.pendingThrow = null;
    this.facing = { x: 0, y: -1 };
    this.nextExitCallAt = this.now + 1200;
    this.hasMoved = false;
    this.hasPinged = false;
    this.charging = false;
    this.startedAt = null;
    this.hintFadeAt = null;
    this.flashAt = -Infinity;
    this.zoomAt = -Infinity;
    this.heart = 0;
    this.caughtAt = -Infinity;
    this.lastBeatAt = -Infinity;
    this.joystick = new Joystick();
    this.sizedTexts = [];
    this.nextHumCueAt = 0;
    this.complete = null;
    this.revealed = new Map();
    audio.setZone(zoneOf(level.data.id));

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
    this.setupFilters();

    // The holographic look is the game's look (chosen after a trial on level 3); screenshots can
    // still ask for the classic one.
    this.look = this.capture?.look ?? 'future';
    this.world = new WorldRenderer(
      this,
      this.worldLayer,
      this.tile,
      level,
      this.sim.grid,
      this.sim.walls,
      this.rs,
      this.look,
    );
    this.createHud(this.daily ? dailyDate(this.daily.day) : level.data.name, level.data.hint ?? '');
    if (this.look === 'future') this.createVisor();
    this.createInput();
    this.centerCamera(true);

    keepScreenAwake(true);
    void this.checkSoundMode(true);
    const unlisten = listenToLifecycle({
      onPause: () => this.onAppPause(),
      onResume: () => this.onAppResume(),
      onBack: () => this.onBack(),
    });
    const onResize = (): void => {
      // The name screen's keyboard resizes the page; never restart under it or the result.
      if (this.complete) return;
      this.scene.restart(this.sameLevel());
    };
    const onNameDone = (): void => this.showCard();
    this.game.events.on(NAME_DONE, onNameDone);
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      unlisten();
      keepScreenAwake(false);
      audio.chargeStop();
      audio.setTension(0);
      audio.setFlood(0);
      audio.setFireflyHum(0, 0);
      audio.setExitHum(0, 0);
      this.scale.off(Phaser.Scale.Events.RESIZE, onResize);
      this.game.events.off(NAME_DONE, onNameDone);
      this.complete?.destroy();
      this.complete = null;
    });
  }

  /** The catch distortion uses a WebGL filter; without WebGL the game still looks right. */
  private setupFilters(): void {
    this.barrel = null;
    this.frameTimes = [];
    this.glowCheckAt = this.now + 2500;
    if (this.renderer.type !== Phaser.WEBGL) return;
    const cam = this.cameras.main;
    this.barrel = cam.filters?.external.addBarrel(1) ?? null;
    if (this.barrel) this.barrel.active = false;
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
      fontSize: `${Math.round(size * prefs.textScale)}px`,
      color,
      resolution: this.rs,
    });
    this.hudLayer.add(t);
    this.sizedTexts.push([t, size]);
    return t;
  }

  /** The text size setting changed: resize the HUD text (dialogs are rebuilt). */
  private applyTextScale(): void {
    for (const [t, size] of this.sizedTexts) t.setFontSize(Math.round(size * prefs.textScale));
    this.invText.setY(this.pingText.y + this.pingText.height + 4);
  }

  private createHud(name: string, hint: string): void {
    const { top, bottom, left, right } = this.safe;

    // Heartbeat vignette and catch static sit under the controls.
    this.vignette = this.add
      .image(this.viewW / 2, this.viewH / 2, TEX.vignette)
      .setDisplaySize(this.viewW * 1.04, this.viewH * 1.04)
      .setTint(COLORS.red)
      .setAlpha(0);
    this.staticFx = this.add
      .tileSprite(0, 0, this.viewW, this.viewH, TEX.static)
      .setOrigin(0)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);
    this.flash = this.add.rectangle(0, 0, this.viewW, this.viewH, COLORS.red, 0).setOrigin(0);
    this.hudLayer.add([this.vignette, this.staticFx, this.flash]);

    this.hudGraphics = this.add.graphics();
    this.hudLayer.add(this.hudGraphics);

    this.pingText = this.text(left + 16, top + 14, '', 14, COLORS.textMid);
    // Which level this is, small at the top, all the time.
    this.text(
      this.viewW / 2,
      top + 16,
      this.daily
        ? t('daily.hud', { date: name })
        : t('hud.level', { n: this.levelIndex + 1, name }),
      12,
      COLORS.textDim,
    ).setOrigin(0.5, 0);
    this.invText = this.text(left + 16, top + 36, '', 13, COLORS.textDim);
    this.updatePingText();
    this.invText.setY(this.pingText.y + this.pingText.height + 4);

    // The level intro card (spec 10 item 5): level, name, par, fireflies, best stars.
    const data = this.sim.level.data;
    const flies = this.sim.level.items.filter((i) => i.kind === 'firefly').length;
    const best = meta.progress.levels[data.id];
    const card = (y: number, s: string, size: number, color: string): Phaser.GameObjects.Text =>
      this.text(this.viewW / 2, y, s, size, color)
        .setOrigin(0.5)
        .setAlpha(0);
    this.introTexts = [
      card(
        top + 70,
        (this.daily
          ? t('daily.kicker')
          : t('intro.level', { n: this.levelIndex + 1 })
        ).toUpperCase(),
        12,
        COLORS.textDim,
      ),
    ];
    this.titleText = card(top + 96, name, 24, COLORS.textBright);
    this.introTexts.push(
      card(top + 126, t('intro.details', { par: data.par, flies }), 13, COLORS.textMid),
    );
    let lineY = top + 148;
    if (data.pingLimit !== undefined) {
      this.introTexts.push(card(lineY, t('intro.limit', { n: data.pingLimit }), 13, '#ff9fb0'));
      lineY += 22;
    }
    if (best) {
      this.introTexts.push(
        card(lineY, t('intro.best', { stars: starText(best.stars) }), 13, '#ffd27a'),
      );
      lineY += 22;
    }

    // Spec 1.1: a 2-second "play with headphones" note inside the level, not a screen.
    const note = (this.soundNote = card(lineY + 4, t('hud.headphones'), 13, COLORS.textDim));
    note.setAlpha(0);

    this.hintText = this.text(this.viewW / 2, this.viewH - bottom - 160, hint, 13, COLORS.textDim)
      .setOrigin(0.5)
      .setAlign('center')
      .setLineSpacing(6);

    this.cues = new SoundCues(this, this.hudLayer, {
      viewW: this.viewW,
      viewH: this.viewH,
      safe: this.safe,
      renderScale: this.rs,
      textScale: prefs.textScale,
      subtitleY: this.viewH - bottom - 196,
    });

    this.pauseButton = { x: this.viewW - right - 34, y: top + 30, r: 26 };
    this.placeButtons();
  }

  /** The sonar and stone buttons: bottom right, or bottom left in left-handed mode. */
  private placeButtons(): void {
    const { bottom, left, right } = this.safe;
    const pulseX = prefs.leftHanded ? left + 70 : this.viewW - right - 70;
    const stoneX = prefs.leftHanded ? left + 158 : this.viewW - right - 158;
    this.pulse = new PulseButton(pulseX, this.viewH - bottom - 78);
    this.stoneButton = new StoneButton(stoneX, this.viewH - bottom - 62);
  }

  /** The futuristic look's visor over the screen: drawn once, plus a moving band. */
  private createVisor(): void {
    const w = this.viewW;
    const h = this.viewH;
    // Faint scan lines across the whole view: one tiny repeating texture (hundreds of separate
    // lines would be redrawn every frame).
    const key = 'visor-scanline';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, 4, 3);
      const ctx = tex?.getContext();
      if (tex && ctx) {
        ctx.fillStyle = 'rgba(45, 226, 230, 0.035)';
        ctx.fillRect(0, 0, 4, 1);
        tex.refresh();
      }
    }
    const lines = this.add.tileSprite(0, 0, w, h, key).setOrigin(0, 0);
    const g = this.add.graphics();
    // Corner brackets of a diver's visor.
    const m = 6;
    const l = 24;
    g.lineStyle(2, COLORS.cyan, 0.45);
    for (const [x, y, sx, sy] of [
      [m, m, 1, 1],
      [w - m, m, -1, 1],
      [w - m, h - m, -1, -1],
      [m, h - m, 1, -1],
    ] as const) {
      g.lineBetween(x, y, x + sx * l, y);
      g.lineBetween(x, y, x, y + sy * l);
    }
    this.visorBand = this.add
      .rectangle(0, -80, w, 60, COLORS.cyan, 0.035)
      .setOrigin(0, 0)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.hudLayer.addAt(lines, 0);
    this.hudLayer.addAt(g, 1);
    this.hudLayer.addAt(this.visorBand, 2);
  }

  private updatePingText(): void {
    const left = this.sim.pingsLeft;
    const par = this.sim.level.data.par;
    if (left === null) this.pingText.setText(t('hud.pings', { n: this.sim.pingsUsed, par }));
    else if (left > 0) this.pingText.setText(t('hud.pingsLeft', { n: left, par }));
    else this.pingText.setText(t('hud.noPings'));
    this.pingText.setColor(left === 0 ? '#ff9fb0' : COLORS.textMid);
    const parts: string[] = [];
    const flies = this.sim.level.items.filter((i) => i.kind === 'firefly').length;
    if (flies > 0) parts.push(t('hud.fireflies', { n: this.sim.firefliesCollected, total: flies }));
    if (this.sim.keysCarried > 0) parts.push(t('hud.keys', { n: this.sim.keysCarried }));
    this.invText.setText(parts.join(' · '));
  }

  /** The stone button shows only while you carry stones. */
  private get stonesUsable(): boolean {
    return this.sim.stonesCarried > 0 && this.sim.status === 'playing';
  }

  /** Where a stone would land for this aim (null aim = a tap: straight ahead). */
  private throwTarget(aim: { dx: number; dy: number; k: number } | null): Vec2 {
    const p = this.sim.player;
    if (!aim) return { x: p.x + this.facing.x * TAP_THROW, y: p.y + this.facing.y * TAP_THROW };
    const d = TUNING.stone.maxRange * aim.k;
    return { x: p.x + aim.dx * d, y: p.y + aim.dy * d };
  }

  /** Spec 8: respect the phone's Mute mode. Shows a short note when the game is silent. */
  private async checkSoundMode(atStart: boolean): Promise<void> {
    const mode = await soundMode();
    const muted = mode === 'silent';
    audio.setMuted(muted);
    if (atStart && muted && this.soundNote.active) this.soundNote.setText(t('hud.muted'));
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
      kb.on('keydown', () => audio.unlock());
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
      kb.on('keydown-F', () => {
        if (!this.dialog && this.stonesUsable) this.pendingThrow = this.throwTarget(null);
      });
    }
  }

  private css(p: Phaser.Input.Pointer): { x: number; y: number } {
    return { x: p.x / this.rs, y: p.y / this.rs };
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    // Browsers start audio only from a touch: the first touch anywhere unlocks it.
    audio.unlock();
    const { x, y } = this.css(p);
    if (this.dialog) {
      this.dialog.press(x, y);
      return;
    }
    if (this.complete) {
      this.complete.press(x, y);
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
    if (
      this.stoneButton.pointerId === null &&
      this.stonesUsable &&
      this.stoneButton.contains(x, y)
    ) {
      this.stoneButton.press(p.id, x, y);
      return;
    }
    if (this.joystick.pointerId === null) this.joystick.start(p.id, x, y);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    const { x, y } = this.css(p);
    if (this.joystick.pointerId === p.id) this.joystick.move(x, y);
    if (this.stoneButton.pointerId === p.id) this.stoneButton.move(x, y);
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    const { x, y } = this.css(p);
    if (this.dialog) {
      this.dialog.release(x, y);
      return;
    }
    if (this.complete) {
      this.complete.release(x, y);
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
    if (this.stoneButton.pointerId === p.id) {
      const aim = this.stoneButton.release();
      if (this.stonesUsable && !this.paused) this.pendingThrow = this.throwTarget(aim);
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

  private currentCharge(time: number): number | null {
    if (this.keyboardPingAt !== null)
      return Math.min(1, Math.max(0, (time - this.keyboardPingAt - 160) / 900));
    return this.pulse.charge(time);
  }

  // Simulation -----------------------------------------------------------------------------------

  override update(time: number, delta: number): void {
    let ticks: number | null = null;
    if (this.capture) {
      ticks = this.captureTicks();
      if (ticks === null) return; // the picture is ready: hold it
    }
    this.now = time;
    this.frameDelta = delta;
    if (!this.paused && !this.dialog) {
      if (this.sim.status === 'caught' && this.restartAt !== null && time >= this.restartAt) {
        this.restartAt = null;
        const events = this.sim.restartFromCheckpoint();
        this.world.resetEffects();
        this.cues.clear();
        for (const e of events) this.onSimEvent(e);
        this.updatePingText();
        this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
        this.centerCamera(true);
      }
      this.pulse.update(time);
      const input = this.currentInput();
      const mag = Math.hypot(input.moveX, input.moveY);
      if (mag >= TUNING.player.deadZone) {
        this.hasMoved = true;
        this.facing = { x: input.moveX / mag, y: input.moveY / mag };
      }
      if (ticks === null) {
        this.loop.advance(delta, () => this.stepSim(input));
      } else {
        for (let i = 0; i < ticks; i++) {
          this.stepSim(input);
          if (this.captureMomentAt === null && momentReached(this.capture?.at ?? null, this.sim)) {
            // From the moment on: exactly 60 fps (or `ms` per frame).
            captureClock.next = TICK_MS * (this.capture?.holdTicks ?? 1);
            break;
          }
        }
      }
    }

    const a = ticks === null ? this.loop.alpha : 1;
    this.renderPlayer = {
      x: this.prevPlayer.x + (this.sim.player.x - this.prevPlayer.x) * a,
      y: this.prevPlayer.y + (this.sim.player.y - this.prevPlayer.y) * a,
    };
    audio.setListener(this.renderPlayer.x, this.renderPlayer.y);
    this.updateTimedHud(time); // before the camera: it sets the zoom
    this.centerCamera(false);
    const charge = this.currentCharge(time);
    this.updateChargeSound(charge);
    this.updateHeartbeat(time);
    this.updateCatchFx(time);
    this.updateWorldSounds(time);
    const sim = this.sim;
    const aim = this.stoneButton.pointerId !== null ? this.throwTarget(this.stoneButton.aim) : null;
    const state: DrawState = {
      player: this.renderPlayer,
      hidden: sim.player.hidden,
      charge,
      checkpoint: sim.checkpoint,
      flood: sim.floodLevel,
      itemPresent: (id) => sim.isItemPresent(id),
      leverPulled: (i) => sim.isLeverPulled(i),
      lockOpen: (tx, ty) => !sim.grid.isSolid(tx, ty),
      aim,
    };
    this.world.calm = prefs.reduceMotion;
    this.world.draw(time, state);
    this.drawHud(time);
    if (this.visorBand) {
      const k = (time % 7000) / 7000;
      this.visorBand.setY(-80 + k * (this.viewH + 160)).setVisible(!prefs.reduceMotion);
    }
    this.complete?.update(time);
    this.updateCues(time);
    if (!this.capture) this.checkGlowCost(delta);
  }

  private stepSim(input: TickInput): void {
    this.prevPlayer = { x: this.sim.player.x, y: this.sim.player.y };
    let tickInput: TickInput = input;
    if (this.bot) {
      tickInput = this.bot.nextInput(this.sim);
    } else {
      if (this.pendingPing !== null)
        tickInput = { ...tickInput, ping: { charge: this.pendingPing } };
      if (this.pendingThrow !== null) tickInput = { ...tickInput, throw: this.pendingThrow };
    }
    this.pendingPing = null;
    this.pendingThrow = null;
    if (tickInput.moveX !== 0 || tickInput.moveY !== 0) this.hasMoved = true;
    for (const e of this.sim.step(tickInput)) this.onSimEvent(e);
  }

  /**
   * Capture mode runs on a virtual clock (see debug/capture.ts): fast-forward to the moment in
   * long frames, then exactly 60 fps for `hold` frames, then stop the clock.
   * Returns how many ticks to simulate this frame, or null when the picture is ready.
   */
  private captureTicks(): number | null {
    const c = this.capture;
    if (!c) return null;
    if (this.captureMomentAt === null && momentReached(c.at, this.sim)) {
      this.captureMomentAt = this.captureFrame;
      if (c.pause) this.openPause();
      if (c.settings) this.openSettings();
      if (c.film) captureClock.gated = true;
    }
    const done =
      this.captureMomentAt !== null && this.captureFrame - this.captureMomentAt >= c.hold;
    publishCaptureState({
      tick: this.sim.tick,
      frame: this.captureFrame,
      status: this.sim.status,
      pings: this.sim.pingsUsed,
      done,
      renderer: this.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
      walls: this.world.stats,
      now: this.now,
      filming: captureClock.gated,
    });
    if (done) {
      captureClock.next = 0;
      return null;
    }
    this.captureFrame++;
    const fast = this.captureMomentAt === null;
    captureClock.next = fast ? TICK_MS * CAPTURE_FAST_TICKS : TICK_MS * c.holdTicks;
    return fast ? CAPTURE_FAST_TICKS : c.freeze ? 0 : c.holdTicks;
  }

  private onSimEvent(e: SimEvent): void {
    const first = e.type === 'ping' && !this.hasPinged;
    this.world.handle(e, this.now, this.sim.player, first);
    switch (e.type) {
      case 'ping':
        this.remember(e.pieces);
        this.hasPinged = true;
        this.onPing(e, first);
        this.updatePingText();
        break;
      case 'ping-denied':
        audio.denied();
        break;
      case 'footstep':
        if (e.who === 'player') {
          const pace = this.sim.player.pace;
          audio.playerStep(pace === 'run' ? 'run' : pace === 'walk' ? 'walk' : 'sneak', e.water);
        } else {
          audio.creatureStep(e.x, e.y, e.alerted, e.kind, e.water);
          const who = t(CREATURE_NAME[e.kind ?? 'listener'] ?? 'sub.listener');
          this.cue(
            'creature',
            e.x,
            e.y,
            t(e.alerted ? 'sub.running' : 'sub.steps', { who }),
            `steps-${who}`,
          );
        }
        break;
      case 'creature-alerted':
        if (e.woke) {
          const c = this.sim.creatures[e.creatureId];
          audio.sleeperWake(c?.x ?? e.x, c?.y ?? e.y);
          haptics.medium();
          this.cue('creature', c?.x ?? e.x, c?.y ?? e.y, t('sub.wakes'));
        } else {
          audio.creatureAlert(e.x, e.y);
          const c = this.sim.creatures[e.creatureId];
          this.cue('creature', c?.x ?? e.x, c?.y ?? e.y, t('sub.growl'));
        }
        break;
      case 'creature-revealed':
        audio.creatureRevealed(e.x, e.y);
        if (Math.hypot(e.x - this.sim.player.x, e.y - this.sim.player.y) < 5) haptics.light();
        break;
      case 'creature-breath':
        audio.sleeperBreath(e.x, e.y);
        this.cue('creature', e.x, e.y, t('sub.breath'), `breath-${e.creatureId}`);
        break;
      case 'fake-ping':
        audio.fakePing(e.x, e.y);
        this.cue('world', e.x, e.y, t('sub.fakePing'));
        break;
      case 'mimic-call':
        // Deliberately the same cue as the real exit: the Mimic's trick works on screen too.
        audio.exitCall(e.x, e.y);
        this.cue('exit', e.x, e.y, t('sub.bell'), `bell-${e.creatureId}`);
        break;
      case 'stone-thrown':
        audio.stoneThrow();
        haptics.light();
        this.updatePingText();
        break;
      case 'stone-landed':
        this.remember(e.pieces);
        audio.stoneLand(e.x, e.y);
        this.cue('stone', e.x, e.y, t('sub.stone'));
        break;
      case 'pickup':
        audio.pickup(e.kind);
        if (e.kind === 'firefly') this.cue('firefly', e.x, e.y, t('sub.fireflyCaught'));
        haptics.light();
        this.updatePingText();
        break;
      case 'lever':
        audio.lever(e.x, e.y);
        haptics.heavy();
        this.cue('world', e.x, e.y, t('sub.lever'));
        break;
      case 'unlocked':
        audio.unlockDoor();
        haptics.medium();
        this.updatePingText();
        break;
      case 'doors-changed':
        for (const [tx, ty] of e.opened) {
          audio.doorOpen(tx + 0.5, ty + 0.5);
          this.cue('world', tx + 0.5, ty + 0.5, t('sub.door'), 'door');
        }
        break;
      case 'checkpoint':
        audio.checkpoint();
        haptics.medium();
        break;
      case 'caught':
        this.onCaught();
        break;
      case 'escaped':
        this.onEscaped();
        break;
      default:
        break;
    }
  }

  /** The ping: sound, haptics and camera move together with the ring (spec 1.1, 3.2, 8). */
  private onPing(e: Extract<SimEvent, { type: 'ping' }>, first: boolean): void {
    audio.ping(e.charge, first);
    audio.echoes(this.echoHits(e));
    const cam = this.cameras.main;
    const calm = prefs.reduceMotion;
    if (first) {
      // The choreographed first ping: a slow zoom out as the cave lights up, and haptic
      // ticks in time with the ring reaching the walls.
      haptics.heavy();
      this.time.delayedCall(220, () => haptics.light());
      this.time.delayedCall(440, () => haptics.light());
      if (!calm) {
        this.zoomAt = this.now;
      }
    } else if (e.charge >= 0.5) {
      haptics.heavy();
      if (!calm) cam.shake(160, 0.0025 * e.charge);
    } else {
      haptics.light();
    }
  }

  /** Where the echo returns come from: the nearest wall in each direction, timed with the ring. */
  private echoHits(
    e: Extract<SimEvent, { type: 'ping' }>,
  ): { delay: number; x: number; y: number; strength: number }[] {
    const buckets = new Map<number, (typeof e.pieces)[number]>();
    for (const p of e.pieces) {
      const mx = (p.ax + p.bx) / 2;
      const my = (p.ay + p.by) / 2;
      const b = Math.floor(((Math.atan2(my - e.y, mx - e.x) + Math.PI) / (Math.PI * 2)) * 10);
      const cur = buckets.get(b);
      if (!cur || p.dist < cur.dist) buckets.set(b, p);
    }
    const speed = TUNING.pulse.ringSpeed;
    return [...buckets.values()].map((p) => ({
      delay: p.dist / speed,
      x: (p.ax + p.bx) / 2,
      y: (p.ay + p.by) / 2,
      strength: clamp01(1 - p.dist / (e.revealRadius + 1)),
    }));
  }

  /** Sounds that depend on where you are: the exit's bell, a firefly's hum, the flood's roar. */
  private updateWorldSounds(now: number): void {
    const p = this.renderPlayer;
    const playing = this.sim.status === 'playing' && !this.paused && !this.dialog;
    const exit = this.sim.level.exit;
    if (playing && now >= this.nextExitCallAt) {
      this.nextExitCallAt = now + EXIT_CALL_MS;
      if (Math.hypot(exit.x - p.x, exit.y - p.y) < 14) {
        audio.exitCall(exit.x, exit.y);
        this.world.exitCall(now);
        this.cue('exit', exit.x, exit.y, t('sub.bell'), 'bell-exit');
      }
    }
    const toExit = Math.hypot(exit.x - p.x, exit.y - p.y);
    audio.setExitHum(playing ? clamp01(1 - toExit / 6) ** 2 : 0, (exit.x - p.x) / 4);
    let fly: { x: number; y: number } | null = null;
    let hum = 0;
    let pan = 0;
    for (const item of this.sim.level.items) {
      if (item.kind !== 'firefly' || !this.sim.isItemPresent(item.id)) continue;
      const dx = item.tx + 0.5 - p.x;
      const d = Math.hypot(dx, item.ty + 0.5 - p.y);
      const v = clamp01(1 - d / 5);
      if (v > hum) {
        hum = v;
        pan = dx / 3;
        fly = { x: item.tx + 0.5, y: item.ty + 0.5 };
      }
    }
    audio.setFireflyHum(playing ? hum * hum : 0, pan);
    const flood = this.sim.floodLevel;
    const roar = playing && flood !== null ? clamp01(1 - (flood - p.y) / 8) : 0;
    audio.setFlood(roar);
    if (playing && now >= this.nextHumCueAt) {
      this.nextHumCueAt = now + 1200;
      if (fly) this.cue('firefly', fly.x, fly.y, t('sub.fireflyHum'), 'hum-firefly');
      if (roar > 0.2 && flood !== null)
        this.cue('water', p.x, flood, t(roar > 0.6 ? 'sub.floodNear' : 'sub.flood'), 'flood');
    }
  }

  /** A sound you could hear: an arc at the screen edge if it's off screen, and a subtitle. */
  private cue(kind: CueKind, x: number, y: number, words: string, key?: string): void {
    const p = this.sim.player;
    this.cues.add(kind, x, y, x - p.x, y - p.y, words, this.now, key);
  }

  private updateCues(now: number): void {
    const cam = this.cameras.main;
    const k = cam.zoom / this.rs;
    this.cues.update(
      now,
      (x, y) => ({ x: (x * this.tile - cam.scrollX) * k, y: (y * this.tile - cam.scrollY) * k }),
      this.renderPlayer,
      prefs.cues,
      prefs.subtitles || (this.capture?.subs ?? false),
    );
  }

  private onCaught(): void {
    haptics.caught();
    this.time.delayedCall(140, () => haptics.heavy());
    audio.caught();
    audio.chargeStop();
    this.caughtAt = this.now;
    this.restartAt = this.now + RESTART_AFTER_CATCH_MS;
    this.joystick.end();
    if (!prefs.reduceMotion) this.cameras.main.shake(240, 0.012);
    this.flashAt = this.now;
    this.flashStrength = prefs.reduceMotion ? 0.18 : 0.4;
  }

  /** Spec 3.5: chromatic split, heavy static and a lens warp for the moment you're caught. */
  private updateCatchFx(now: number): void {
    const k = (now - this.caughtAt) / RESTART_AFTER_CATCH_MS;
    const calm = prefs.reduceMotion;
    if (k >= 0 && k < 1.25) {
      const f = 1 - Math.min(1, k);
      this.staticFx.setAlpha((calm ? 0.2 : 0.5) * f * f);
      this.staticFx.tilePositionX = Math.floor(Math.random() * 256);
      this.staticFx.tilePositionY = Math.floor(Math.random() * 256);
      if (this.barrel) {
        this.barrel.active = !calm;
        this.barrel.amount = 1 + 0.18 * f * Math.sin(k * 30);
      }
      this.world.aberration = calm ? 0 : 7 * f;
      return;
    }
    this.staticFx.setAlpha(0);
    if (this.barrel) this.barrel.active = false;
  }

  /** Spec 7, 8: a heartbeat that speeds up as an alerted creature gets closer. */
  private updateHeartbeat(now: number): void {
    let target = 0;
    if (this.sim.status === 'playing') {
      for (const c of this.sim.creatures) {
        const d = Math.hypot(c.x - this.sim.player.x, c.y - this.sim.player.y);
        const hunting = c.mode === 'alerted' || c.mode === 'searching' || c.mode === 'tracking';
        const v = hunting
          ? clamp01((HEART_RANGE - d) / (HEART_RANGE - 1.2))
          : 0.55 * clamp01((HEART_RANGE_CALM - d) / (HEART_RANGE_CALM - 1));
        target = Math.max(target, v);
      }
    }
    // Ease towards the target so the heartbeat never jumps.
    const dt = Math.min(0.1, this.frameDelta / 1000);
    this.heart += (target - this.heart) * (1 - Math.exp(-dt * 3));
    audio.setTension(this.heart);

    const h = this.heart;
    if (h > 0.05 && !this.paused && !this.dialog) {
      if (now >= this.nextBeatAt) {
        this.lastBeatAt = now;
        this.nextBeatAt = now + BEAT_SLOW_MS + (BEAT_FAST_MS - BEAT_SLOW_MS) * h;
        audio.heartbeat(h);
        if (h > 0.6) haptics.medium();
        else haptics.light();
        if (h > 0.25) this.time.delayedCall(190, () => haptics.light());
      }
    } else {
      this.nextBeatAt = now;
    }

    // The vignette breathes with each beat ("lub-dub").
    const since = now - this.lastBeatAt;
    const lub = Math.exp(-since / 120) + 0.6 * Math.exp(-Math.max(0, since - 190) / 120);
    const calm = prefs.reduceMotion;
    const pulse = calm ? 0.3 : Math.min(1, lub);
    this.vignette.setAlpha(h * (0.22 + 0.5 * pulse) * (calm ? 0.6 : 1));
    if (now - this.caughtAt > RESTART_AFTER_CATCH_MS * 1.25) {
      this.world.aberration = calm ? 0 : h * h * 2.2 * (0.4 + 0.6 * pulse);
    }
  }

  private updateChargeSound(charge: number | null): void {
    const held = charge !== null && charge > 0;
    if (held && !this.charging) {
      this.charging = true;
      audio.chargeStart();
    }
    if (this.charging) {
      if (held) audio.chargeUpdate(charge);
      else {
        this.charging = false;
        audio.chargeStop();
      }
    }
  }

  /** The glow blur is the costliest effect: turn it off if this phone can't keep up. */
  private checkGlowCost(delta: number): void {
    if (!this.world.hasSoftGlow) return;
    this.frameTimes.push(delta);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    if (this.now < this.glowCheckAt || this.frameTimes.length < 90) return;
    this.glowCheckAt = this.now + 2000;
    const avg = this.frameTimes.reduce((s, v) => s + v, 0) / this.frameTimes.length;
    if (1000 / avg < GLOW_MIN_FPS) this.world.disableSoftGlow();
  }

  private centerCamera(snap: boolean): void {
    const cam = this.cameras.main;
    // The visible world size depends on the zoom (the first ping zooms briefly).
    const vw = this.scale.width / cam.zoom;
    const vh = this.scale.height / cam.zoom;
    const tx = this.renderPlayer.x * this.tile - vw / 2;
    const ty = this.renderPlayer.y * this.tile - vh * PLAYER_SCREEN_Y;
    if (snap) {
      cam.setScroll(tx, ty);
      return;
    }
    // Gentle follow, framerate independent.
    const k = 1 - Math.pow(0.0001, this.frameDelta / 1000);
    cam.setScroll(cam.scrollX + (tx - cam.scrollX) * k, cam.scrollY + (ty - cam.scrollY) * k);
  }

  /** Fades and the first-ping zoom, computed from game time. */
  private updateTimedHud(now: number): void {
    this.startedAt ??= now;
    const t = now - this.startedAt;
    const fade = (start: number, inMs: number, holdUntil: number, outMs: number): number =>
      t < start
        ? 0
        : t < start + inMs
          ? (t - start) / inMs
          : t < holdUntil
            ? 1
            : clamp01(1 - (t - holdUntil) / outMs);
    this.titleText.setAlpha(fade(0, 600, 2600, 900));
    this.introTexts.forEach((tx, i) => tx.setAlpha(fade(150 + i * 120, 500, 2600, 900)));
    this.soundNote.setAlpha(fade(300, 500, 2600, 500));

    // Hint: dims after the first ping, fades out once the player has moved and pinged.
    if (this.hasMoved && this.hasPinged && this.hintFadeAt === null) this.hintFadeAt = now;
    const hint = this.hasPinged ? 0.5 : 1;
    this.hintText.setAlpha(
      this.hintFadeAt === null ? hint : hint * clamp01(1 - (now - this.hintFadeAt) / 800),
    );

    this.flash.setAlpha(this.flashStrength * clamp01(1 - (now - this.flashAt) / 550));

    const z = (now - this.zoomAt) / 1100;
    const cam = this.cameras.main;
    cam.setZoom(z >= 0 && z < 1 ? this.rs * (1 + 0.07 * (1 - z) ** 3) : this.rs);
  }

  private drawHud(now: number): void {
    const g = this.hudGraphics;
    g.clear();
    // Pause button.
    const pb = this.pauseButton;
    g.lineStyle(1.5, COLORS.cyan, 0.5);
    g.strokeCircle(pb.x, pb.y, pb.r * 0.8);
    g.fillStyle(COLORS.cyan, 0.7);
    g.fillRect(pb.x - 6, pb.y - 7, 4, 14);
    g.fillRect(pb.x + 2, pb.y - 7, 4, 14);

    // Before the first ping, the sonar button calls softly for a tap.
    if (!this.hasPinged) {
      const k = (now % 1600) / 1600;
      g.lineStyle(2, COLORS.cyan, 0.5 * (1 - k));
      g.strokeCircle(this.pulse.x, this.pulse.y, this.pulse.radius + 4 + 22 * k);
    }

    this.joystick.draw(g);
    this.pulse.draw(
      g,
      now,
      this.sim.pingCooldown / TUNING.pulse.cooldownTicks,
      this.sim.pingsLeft === 0,
    );
    if (this.stonesUsable) this.stoneButton.draw(g, this.sim.stonesCarried);
    else if (this.stoneButton.pointerId !== null) this.stoneButton.cancel();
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
    this.stoneButton.cancel();
    this.dialog = new Dialog(this, this.hudLayer, {
      viewW: this.viewW,
      viewH: this.viewH,
      renderScale: this.rs,
      textScale: prefs.textScale,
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
      { label: t('pause.resume'), action: () => this.resume() },
      { label: t('pause.restart'), action: () => this.scene.restart(this.sameLevel()) },
      { label: t('pause.settings'), action: () => this.openSettings() },
      this.daily
        ? { label: t('pause.menu'), action: () => this.scene.start('Menu', { skipIntro: true }) }
        : { label: t('pause.map'), action: () => this.scene.start('Map') },
    ];
    this.openDialog('pause', this.fullTitle(), [], buttons);
  }

  /** Sound, vibration and accessibility settings (spec 8–10), saved on the device. */
  private openSettings(): void {
    const buttons: DialogButton[] = settingRows(false).map((row) => ({
      label: row.label,
      action: () => {
        applyRow(row);
        this.applyTextScale();
        this.openSettings(); // rebuilt so the labels show the new state
      },
    }));
    buttons.push({ label: t('common.back'), action: () => this.openPause() });
    this.openDialog('settings', t('settings.title'), [], buttons);
  }

  private startLevel(index: number): void {
    this.scene.restart({ level: index } satisfies GameSceneData);
  }

  private resume(): void {
    this.closeDialog();
    this.paused = false;
    keepScreenAwake(true);
  }

  /** Keeps every revealed wall piece for the result card. */
  private remember(
    pieces: readonly { key: number; ax: number; ay: number; bx: number; by: number }[],
  ): void {
    for (const p of pieces) {
      if (p.key >= 2 ** 40) continue; // a Mimic's fake walls
      this.revealed.set(p.key, { ax: p.ax, ay: p.ay, bx: p.bx, by: p.by });
    }
  }

  private get totalFireflies(): number {
    return this.sim.level.items.filter((i) => i.kind === 'firefly').length;
  }

  /** You escaped: stars, saved progress, then the level-complete sequence (spec 10 item 7). */
  private onEscaped(): void {
    haptics.medium();
    audio.escaped();
    audio.setTension(0);
    audio.setFlood(0);
    this.joystick.end();
    if (this.pulse.pointerId !== null) this.pulse.release(this.now);
    this.stoneButton.cancel();
    const data = this.sim.level.data;
    this.stars = starsFor({
      fireflies: this.sim.firefliesCollected,
      totalFireflies: this.totalFireflies,
      pings: this.sim.pingsUsed,
      par: data.par,
    });
    if (!this.capture && this.daily) {
      void recordDaily(this.daily.day, {
        levelId: data.id,
        stars: this.stars,
        pings: this.sim.pingsUsed,
        timeMs: this.sim.elapsedMs,
        fireflies: this.sim.firefliesCollected,
      });
    } else if (!this.capture) {
      completeLevel(this.levelIndex, LEVELS.length);
      void recordLevel({
        levelId: data.id,
        stars: this.stars,
        pings: this.sim.pingsUsed,
        timeMs: this.sim.elapsedMs,
        fireflies: this.sim.firefliesCollected,
      });
    }
    const cam = this.cameras.main;
    const k = cam.zoom / this.rs;
    this.dialogKind = 'complete';
    this.complete = new LevelComplete(
      this,
      this.hudLayer,
      {
        viewW: this.viewW,
        viewH: this.viewH,
        safe: this.safe,
        renderScale: this.rs,
        textScale: prefs.textScale,
        origin: {
          x: (this.renderPlayer.x * this.tile - cam.scrollX) * k,
          y: (this.renderPlayer.y * this.tile - cam.scrollY) * k,
        },
        stars: this.stars,
        calm: prefs.reduceMotion,
      },
      this.now,
    );
    this.time.delayedCall(COMPLETE_TIMING.cardMs, () => {
      // First escape ever: choose a name before the card, which shows it (spec 10, 11).
      if (!meta.user && !this.capture) {
        this.dialogKind = 'naming';
        this.scene.launch('Name', { from: 'Game' } satisfies NameSceneData);
        this.scene.bringToTop('Name');
      } else {
        this.showCard();
      }
    });
  }

  /** The result card and its buttons: Next / Retry / Map / Share. */
  private showCard(): void {
    if (!this.complete || this.complete.cardShown) return;
    this.dialogKind = 'complete';
    const data = this.sim.level.data;
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawResultCard(ctx, {
        kicker: this.daily
          ? t('daily.cardKicker', {
              n: applyDailyCompletion(meta.progress.daily, this.daily.day).current,
            })
          : t('intro.level', { n: this.levelIndex + 1 }),
        title: this.daily ? dailyDate(this.daily.day) : data.name,
        stars: this.stars,
        pings: this.sim.pingsUsed,
        par: data.par,
        timeMs: this.sim.elapsedMs,
        fireflies: this.sim.firefliesCollected,
        totalFireflies: this.totalFireflies,
        caught: this.sim.caughtCount,
        username: meta.user?.username ?? '',
        walls: [...this.revealed.values()],
        start: this.sim.level.start,
        exit: this.sim.level.exit,
      });
    }
    const next = this.levelIndex + 1;
    const hasNext = !this.daily && next < LEVELS.length;
    const w = Math.min(150, (this.viewW - 52) / 2);
    const gx = this.viewW / 2;
    const share = (): void => {
      void shareImage(
        canvas,
        `echo-${data.id}.png`,
        this.daily
          ? t('daily.shareText', { date: dailyDate(this.daily.day), stars: starText(this.stars) })
          : t('result.shareText', { level: data.name, stars: starText(this.stars) }),
      );
    };
    this.complete.showCard(
      canvas,
      [
        hasNext
          ? {
              x: gx - w / 2 - 6,
              y: 26,
              w,
              h: 52,
              label: t('result.next'),
              style: 'primary',
              action: () => this.startLevel(next),
            }
          : this.daily
            ? {
                x: gx - w / 2 - 6,
                y: 26,
                w,
                h: 52,
                label: t('result.menu'),
                style: 'primary',
                action: () => this.scene.start('Menu', { skipIntro: true }),
              }
            : {
                x: gx - w / 2 - 6,
                y: 26,
                w,
                h: 52,
                label: t('result.map'),
                style: 'primary',
                action: () => this.scene.start('Map'),
              },
        {
          x: gx + w / 2 + 6,
          y: 26,
          w,
          h: 52,
          label: t('result.retry'),
          action: () => this.scene.restart(this.sameLevel()),
        },
        hasNext
          ? {
              x: gx - w / 2 - 6,
              y: 90,
              w,
              h: 52,
              label: t('result.map'),
              action: () => this.scene.start('Map'),
            }
          : {
              x: gx - w / 2 - 6,
              y: 90,
              w,
              h: 52,
              label: this.daily ? t('result.map') : t('menu.play'),
              style: 'ghost',
              action: () =>
                this.daily
                  ? this.scene.start('Map')
                  : this.scene.start('Menu', { skipIntro: true }),
            },
        { x: gx + w / 2 + 6, y: 90, w, h: 52, label: t('result.share'), action: share },
      ],
      this.now,
    );
  }

  private onAppPause(): void {
    this.paused = true;
    keepScreenAwake(false);
    audio.chargeStop();
    audio.suspend();
  }

  private onAppResume(): void {
    audio.resume();
    void this.checkSoundMode(false);
    // Resume into the pause menu, never straight back into danger (spec 2.4).
    if (!this.dialog && !this.complete) this.openPause();
  }

  private onBack(): void {
    if (this.dialogKind === 'pause') this.resume();
    else if (this.dialogKind === 'settings') this.openPause();
    else if (this.dialogKind === 'complete') {
      if (this.complete?.cardShown) {
        if (this.daily) this.scene.start('Menu', { skipIntro: true });
        else this.scene.start('Map');
      }
    } else if (this.dialogKind === null) this.openPause();
    // 'naming': the name screen on top handles Back itself.
  }
}
