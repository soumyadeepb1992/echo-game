import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import { KeepAwake } from '@capacitor-community/keep-awake';

/**
 * Thin wrapper over native plugins so game code never imports Capacitor directly.
 * Every call is safe on the web preview (falls back or does nothing) and never throws.
 */

export const isNative = (): boolean => Capacitor.isNativePlatform();
export const platformName = (): string => Capacitor.getPlatform();

async function quietly(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch {
    // Plugins can be unavailable (web, old WebView, user settings). Never crash the game for it.
  }
}

export const haptics = {
  enabled: true,
  light(): void {
    if (this.enabled) void quietly(() => Haptics.impact({ style: ImpactStyle.Light }));
  },
  medium(): void {
    if (this.enabled) void quietly(() => Haptics.impact({ style: ImpactStyle.Medium }));
  },
  heavy(): void {
    if (this.enabled) void quietly(() => Haptics.impact({ style: ImpactStyle.Heavy }));
  },
  caught(): void {
    if (this.enabled) void quietly(() => Haptics.notification({ type: NotificationType.Error }));
  },
};

export function keepScreenAwake(on: boolean): void {
  void quietly(() => (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()));
}

/** Light status-bar icons over the true-black game. */
export function setupSystemBars(): void {
  if (!isNative()) return;
  void quietly(() => StatusBar.setStyle({ style: Style.Dark }));
}

export interface LifecycleHandlers {
  onPause(): void;
  onResume(): void;
  /** Android back button / back gesture. The handler decides what to do (never quit mid-level). */
  onBack(): void;
}

/** Wires app pause/resume and the back button. Returns a function that removes the listeners. */
export function listenToLifecycle(handlers: LifecycleHandlers): () => void {
  const handles: Promise<PluginListenerHandle>[] = [];
  const onVisibility = (): void => {
    if (document.hidden) handlers.onPause();
    else handlers.onResume();
  };

  if (isNative()) {
    handles.push(
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) handlers.onResume();
        else handlers.onPause();
      }),
      App.addListener('backButton', () => handlers.onBack()),
    );
  } else {
    document.addEventListener('visibilitychange', onVisibility);
  }

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    for (const h of handles) void h.then((handle) => handle.remove());
  };
}

export function exitApp(): void {
  void quietly(() => App.exitApp());
}

export async function appVersion(): Promise<string> {
  if (!isNative()) return 'web';
  try {
    const info = await App.getInfo();
    return `${info.version} (${info.build})`;
  } catch {
    return 'unknown';
  }
}

/**
 * The test app ("Echo Dev", id ending in `.debug`), as opposed to the release app. Test builds open
 * every level so each one can be checked on the phone.
 */
export async function isTestBuild(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    return (await App.getInfo()).id.endsWith('.debug');
  } catch {
    return false;
  }
}

/** Native display / power information (app-local plugin, android/.../DisplayInfoPlugin.java). */
export interface DisplayInfo {
  readonly model: string;
  readonly androidVersion: string;
  readonly sdkInt: number;
  readonly currentModeId?: number;
  readonly currentRefreshRate?: number;
  readonly preferredModeId: number;
  readonly powerSaveMode: boolean;
  readonly modes?: readonly {
    readonly id: number;
    readonly width: number;
    readonly height: number;
    readonly refreshRate: number;
  }[];
}

export type SoundMode = 'normal' | 'vibrate' | 'silent';

const DisplayInfoPlugin = registerPlugin<{
  get(): Promise<DisplayInfo>;
  soundMode(): Promise<{ mode: SoundMode }>;
}>('DisplayInfo');

/** The phone's ringer mode ("normal" on the web or if unknown). */
export async function soundMode(): Promise<SoundMode> {
  if (!isNative()) return 'normal';
  try {
    return (await DisplayInfoPlugin.soundMode()).mode;
  } catch {
    return 'normal';
  }
}

/** Null on the web or if the native plugin is unavailable. */
export async function displayInfo(): Promise<DisplayInfo | null> {
  if (!isNative()) return null;
  try {
    return await DisplayInfoPlugin.get();
  } catch {
    return null;
  }
}
