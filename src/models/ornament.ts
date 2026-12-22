import * as THREE from 'three';
import { seededRandom } from '../world/noise';

/** Цвета казахского войлока и вышивки. */
export const FELT = {
  cream: '#e9dfc9',
  madder: '#82261f',
  indigo: '#1f3a63',
  ochre: '#cf9a3c',
  brown: '#4a2f20',
} as const;

/** Қошқар мүйіз — «бараний рог», главный мотив казахского орнамента. Стоит на точке (x, y), растёт вверх. */
export function drawHorn(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, squash = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size * squash, size);
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 0.115;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -0.02);
    ctx.quadraticCurveTo(0, -0.35, side * 0.035, -0.56);
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const r = 0.24 * (1 - t * 0.74);
      const a = Math.PI + t * Math.PI * 2.25;
      ctx.lineTo(side * (0.275 + Math.cos(a) * r), -0.62 + Math.sin(a) * r);
    }
    ctx.stroke();
    // Малый завиток у основания.
    ctx.beginPath();
    ctx.moveTo(0, -0.08);
    ctx.quadraticCurveTo(side * 0.2, -0.05, side * 0.27, -0.19);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, -0.99);
  ctx.lineTo(0.08, -0.85);
  ctx.lineTo(0, -0.71);
  ctx.lineTo(-0.08, -0.85);
  ctx.fill();
  ctx.restore();
}

/** Полоса с рогами и зубчиками «тұмарша» по краям. */
export function drawBand(
  ctx: CanvasRenderingContext2D,
  y: number,
  h: number,
  count: number,
  colors: { ground: string; motif: string; edge: string },
  squash = 1,
) {
  const w = ctx.canvas.width;
  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, y, w, h);
  ctx.fillStyle = colors.edge;
  ctx.fillRect(0, y, w, h * 0.07);
  ctx.fillRect(0, y + h * 0.93, w, h * 0.07);
  const step = w / count;
  for (let i = 0; i < count; i++) {
    const cx = (i + 0.5) * step;
    drawHorn(ctx, cx, y + h * 0.86, h * 0.72, colors.motif, squash);
    ctx.fillStyle = colors.edge;
    ctx.beginPath();
    ctx.moveTo(i * step - h * 0.13 * squash, y + h * 0.5);
    ctx.lineTo(i * step, y + h * 0.27);
    ctx.lineTo(i * step + h * 0.13 * squash, y + h * 0.5);
    ctx.lineTo(i * step, y + h * 0.73);
    ctx.fill();
  }
}

function feltGrain(ctx: CanvasRenderingContext2D, seed: number, amount: number) {
  const { width, height } = ctx.canvas;
  const random = seededRandom(seed);
  for (let i = 0; i < amount; i++) {
    const l = random() < 0.5 ? 255 : 60;
    ctx.fillStyle = `rgba(${l}, ${l * 0.93}, ${l * 0.8}, ${random() * 0.07})`;
    ctx.fillRect(random() * width, random() * height, 2 + random() * 16, 1 + random() * 5);
  }
}

function finish(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d')! };
}

/** Стена юрты: войлок, швы полотнищ, узорная лента «басқұр» сверху. */
export function createWallTexture(accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(2048, 256);
  ctx.fillStyle = FELT.cream;
  ctx.fillRect(0, 0, 2048, 256);
  const shade = ctx.createLinearGradient(0, 0, 0, 256);
  shade.addColorStop(0, 'rgba(90, 62, 38, 0.16)');
  shade.addColorStop(0.4, 'rgba(90, 62, 38, 0)');
  shade.addColorStop(1, 'rgba(74, 52, 32, 0.42)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 2048, 256);
  feltGrain(ctx, 4, 5000);
  ctx.strokeStyle = 'rgba(80, 55, 35, 0.4)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 256 + 40, 70);
    ctx.lineTo(i * 256 + 46, 256);
    ctx.stroke();
  }
  drawBand(ctx, 4, 76, 26, { ground: accent, motif: '#f3e6c6', edge: FELT.ochre }, 0.72);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 236, 2048, 6);
  return finish(canvas);
}

/** Крыша юрты: крупная аппликация по нижнему краю, лучи к шаңыраку. v = 0 у стены, v = 1 у шаңырака. */
export function createRoofTexture(accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(2048, 512);
  ctx.fillStyle = '#eee5d1';
  ctx.fillRect(0, 0, 2048, 512);
  feltGrain(ctx, 8, 7000);
  const n = 16;
  const step = 2048 / n;
  // Складки войлока по жердям уық.
  for (let i = 0; i < n * 3; i++) {
    const g = ctx.createLinearGradient((i * step) / 3, 0, ((i + 1) * step) / 3, 0);
    g.addColorStop(0, 'rgba(70, 48, 28, 0.17)');
    g.addColorStop(0.35, 'rgba(255, 250, 235, 0.1)');
    g.addColorStop(1, 'rgba(70, 48, 28, 0)');
    ctx.fillStyle = g;
    ctx.fillRect((i * step) / 3, 0, step / 3, 512);
  }
  // Зубчатый край.
  ctx.fillStyle = accent;
  ctx.fillRect(0, 470, 2048, 42);
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * step;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(i * step + 3, 472);
    ctx.quadraticCurveTo(cx - 10, 420, cx, 262);
    ctx.quadraticCurveTo(cx + 10, 420, (i + 1) * step - 3, 472);
    ctx.fill();
    drawHorn(ctx, cx, 492, 118, '#f3e6c6', 0.86);
    drawHorn(ctx, i * step, 402, 96, i % 2 ? FELT.indigo : FELT.ochre, 0.8);
  }
  drawHorn(ctx, 2048, 402, 96, FELT.ochre, 0.8);
  ctx.fillStyle = FELT.ochre;
  ctx.fillRect(0, 496, 2048, 7);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 26, 2048, 30);
  ctx.fillStyle = FELT.ochre;
  ctx.fillRect(0, 56, 2048, 6);
  return finish(canvas);
}

/** Войлочная дверь «киіз есік» с одним большим узором. */
export function createDoorTexture(accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 384);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = FELT.ochre;
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 232, 360);
  ctx.strokeStyle = '#f3e6c6';
  ctx.lineWidth = 3;
  ctx.strokeRect(26, 26, 204, 332);
  drawHorn(ctx, 128, 186, 150, '#f3e6c6');
  ctx.save();
  ctx.translate(128, 198);
  ctx.scale(1, -1);
  drawHorn(ctx, 0, 0, 150, '#f3e6c6');
  ctx.restore();
  feltGrain(ctx, 12, 900);
  return finish(canvas);
}

/** Ковёр сырмақ: мозаика из двух цветов войлока. */
export function createRugTexture(a: string, b: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 256);
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = b;
  ctx.fillRect(18, 18, 476, 220);
  ctx.fillStyle = a;
  ctx.fillRect(28, 28, 456, 200);
  for (let i = 0; i < 3; i++) {
    const cx = 104 + i * 152;
    drawHorn(ctx, cx, 126, 88, b, 1.15);
    ctx.save();
    ctx.translate(cx, 130);
    ctx.scale(1, -1);
    drawHorn(ctx, 0, 0, 88, b, 1.15);
    ctx.restore();
  }
  feltGrain(ctx, 16, 1500);
  return finish(canvas);
}

/** Ақ киіз: белый войлок с красной каймой и рогами по краям. */
export function createFeltTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 640);
  ctx.fillStyle = '#f0e9da';
  ctx.fillRect(0, 0, 1024, 640);
  feltGrain(ctx, 31, 5000);
  ctx.strokeStyle = FELT.madder;
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, 998, 614);
  ctx.strokeStyle = FELT.ochre;
  ctx.lineWidth = 7;
  ctx.strokeRect(34, 34, 956, 572);
  for (const [n, length, across, turn] of [[9, 1024, 640, 0], [5, 640, 1024, Math.PI / 2]] as const) {
    for (const flip of [0, Math.PI]) {
      ctx.save();
      ctx.translate(512, 320);
      ctx.rotate(turn + flip);
      for (let i = 0; i < n; i++) drawHorn(ctx, ((i + 0.5) / n - 0.5) * (length - 150), across / 2 - 42, 84, FELT.madder, 1.1);
      ctx.restore();
    }
  }
  for (const flip of [1, -1]) {
    ctx.save();
    ctx.translate(512, 320);
    ctx.scale(1, flip);
    drawHorn(ctx, 0, -2, 170, FELT.indigo, 1.2);
    ctx.restore();
  }
  return finish(canvas);
}
