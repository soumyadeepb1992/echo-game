import type Phaser from 'phaser';

/** Textures generated in code at start-up (spec 7: all art is generated in code). */
export const TEX = {
  glow: 'echo-glow',
  vignette: 'echo-vignette',
  static: 'echo-static',
} as const;

function canvasTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return;
  paint(tex.getContext());
  tex.refresh();
}

export function createTextures(scene: Phaser.Scene): void {
  // Soft round glow: white, so it can be tinted to any colour and added (ADD blend).
  canvasTexture(scene, TEX.glow, 128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

  // Screen-edge vignette: clear in the middle, opaque white at the edges (tinted red in use).
  canvasTexture(scene, TEX.vignette, 256, 512, (ctx) => {
    const g = ctx.createRadialGradient(128, 256, 90, 128, 256, 300);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);
  });

  // TV static for the catch (spec 3.5). Sparse bright specks and scanlines.
  canvasTexture(scene, TEX.static, 256, 256, (ctx) => {
    const img = ctx.createImageData(256, 256);
    let s = 0x2545f491;
    for (let i = 0; i < 256 * 256; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      const r = (s >>> 0) / 4294967296;
      const row = Math.floor(i / 256);
      const v = r > 0.55 ? Math.floor(((r - 0.55) / 0.45) * 255) : 0;
      const scan = row % 3 === 0 ? 0.55 : 1;
      img.data[i * 4] = v * scan;
      img.data[i * 4 + 1] = v * scan;
      img.data[i * 4 + 2] = v * scan;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
}
