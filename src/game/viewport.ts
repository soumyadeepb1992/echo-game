/**
 * High-DPI handling. Phaser 4 has no `resolution` setting, so the game canvas is sized in
 * device pixels (CSS size × render scale) and shown with Scale.FIT at the CSS size.
 * Scenes work in CSS pixels by zooming their camera by `renderScale`.
 */

/** Cap on internal pixels, so very dense screens don't cost too much fill rate. */
const MAX_RENDER_PIXELS = 1440 * 3200;

export interface ViewportSize {
  /** CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Device pixels per CSS pixel actually used for rendering. */
  readonly renderScale: number;
}

export function measureViewport(el: HTMLElement): ViewportSize {
  const width = Math.max(1, Math.round(el.clientWidth || window.innerWidth));
  const height = Math.max(1, Math.round(el.clientHeight || window.innerHeight));
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const maxScale = Math.sqrt(MAX_RENDER_PIXELS / (width * height));
  const renderScale = Math.max(1, Math.min(dpr, maxScale));
  return { width, height, renderScale };
}
