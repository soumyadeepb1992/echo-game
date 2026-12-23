import { prefs, TEXT_SCALES, updateSettings, type Settings } from '../services/prefs';
import { t, type StringKey } from './strings';

export interface SettingRow {
  readonly label: string;
  readonly change: Partial<Settings>;
}

const onOff = (v: boolean): string => t(v ? 'common.on' : 'common.off');
const SIZE_NAMES: readonly StringKey[] = [
  'settings.textNormal',
  'settings.textLarge',
  'settings.textLarger',
];

/**
 * The settings (spec 8–10) as rows: each shows its value and, tapped, applies `change`. Shared by
 * the Settings screen and the in-level pause menu. `full` adds the rows that only make sense
 * outside a level (frame rate, buttons side).
 */
export function settingRows(full: boolean): SettingRow[] {
  const i = Math.max(0, TEXT_SCALES.indexOf(prefs.textScale));
  const rows: SettingRow[] = [
    { label: t('settings.sound', { v: onOff(prefs.sound) }), change: { sound: !prefs.sound } },
    { label: t('settings.music', { v: onOff(prefs.music) }), change: { music: !prefs.music } },
    {
      label: t('settings.haptics', { v: onOff(prefs.haptics) }),
      change: { haptics: !prefs.haptics },
    },
    { label: t('settings.cues', { v: onOff(prefs.cues) }), change: { cues: !prefs.cues } },
    {
      label: t('settings.subtitles', { v: onOff(prefs.subtitles) }),
      change: { subtitles: !prefs.subtitles },
    },
    {
      label: t('settings.calm', { v: onOff(prefs.reduceMotion) }),
      change: { reduceMotion: !prefs.reduceMotion },
    },
    {
      label: t('settings.text', { v: t(SIZE_NAMES[i] ?? 'settings.textNormal') }),
      change: { textScale: TEXT_SCALES[(i + 1) % TEXT_SCALES.length] ?? 1 },
    },
  ];
  if (full) {
    rows.push(
      {
        label: t('settings.hand', {
          v: t(prefs.leftHanded ? 'settings.handLeft' : 'settings.handRight'),
        }),
        change: { leftHanded: !prefs.leftHanded },
      },
      {
        label: t('settings.fps', { v: t(prefs.fps60 ? 'settings.fps60' : 'settings.fps120') }),
        change: { fps60: !prefs.fps60 },
      },
    );
  }
  return rows;
}

export function applyRow(row: SettingRow): void {
  updateSettings(row.change);
}
