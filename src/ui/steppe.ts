/**
 * Живая степь за меню — лёгкая 2D-заглушка (закатное небо, горы, холмы, трава на ветру).
 * Когда у Участника 1 готов мир (WorldApi), за меню показываем его, а это выключаем.
 */
interface Blade {
  x: number;
  y: number;
  h: number;
  lean: number;
  phase: number;
  shade: number;
}

export class Steppe {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private blades: Blade[] = [];
  private birds = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: 0.18 + i * 0.025, v: 0.01 + Math.random() * 0.01 }));
  private w = 0;
  private hgt = 0;
  private running = false;
  private t = 0;
  private last = 0;

  constructor() {
    this.canvas.className = 'layer';
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = window.innerWidth;
    this.hgt = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.hgt * dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.hgt}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round((this.w * 0.55) | 0);
    this.blades = Array.from({ length: count }, () => {
      const depth = Math.random();
      return {
        x: Math.random() * this.w,
        y: this.hgt * (0.68 + depth * 0.34),
        h: 10 + depth * depth * 46,
        lean: (Math.random() - 0.5) * 0.4,
        phase: Math.random() * Math.PI * 2,
        shade: depth,
      };
    });
    this.blades.sort((a, b) => a.y - b.y);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.canvas.style.display = '';
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.t += Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    this.canvas.style.display = 'none';
  }

  private hill(base: number, amp: number, freq: number, seed: number, color: string): void {
    const { ctx, w, hgt } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, hgt);
    for (let x = 0; x <= w; x += 8) {
      const y = hgt * base - amp * (Math.sin(x * freq + seed) * 0.6 + Math.sin(x * freq * 2.3 + seed * 2) * 0.4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, hgt);
    ctx.fill();
  }

  private draw(): void {
    const { ctx, w, hgt, t } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, hgt * 0.7);
    sky.addColorStop(0, '#1d2340');
    sky.addColorStop(0.45, '#7a4a52');
    sky.addColorStop(0.8, '#e09a5a');
    sky.addColorStop(1, '#f4c27a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hgt);

    // Солнце и свечение
    const sx = w * 0.68;
    const sy = hgt * 0.56;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, hgt * 0.5);
    glow.addColorStop(0, 'rgba(255,220,150,0.85)');
    glow.addColorStop(0.08, 'rgba(255,200,120,0.5)');
    glow.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, hgt);
    ctx.fillStyle = '#ffe6b0';
    ctx.beginPath();
    ctx.arc(sx, sy, hgt * 0.035, 0, Math.PI * 2);
    ctx.fill();

    // Птицы
    ctx.strokeStyle = 'rgba(30,20,25,0.7)';
    ctx.lineWidth = 1.4;
    for (const b of this.birds) {
      b.x = (b.x + b.v * 0.016) % 1.1;
      const bx = b.x * w;
      const by = b.y * hgt + Math.sin(t * 0.8 + b.v * 300) * 6;
      const flap = Math.sin(t * 7 + b.v * 500) * 3;
      ctx.beginPath();
      ctx.moveTo(bx - 7, by - flap);
      ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3, bx + 7, by - flap);
      ctx.stroke();
    }

    // Горы и холмы — дымка вдали
    this.hill(0.6, hgt * 0.09, 0.004, 1.3, 'rgba(110,80,100,0.75)');
    this.hill(0.66, hgt * 0.05, 0.007, 4.1, 'rgba(140,95,80,0.85)');
    this.hill(0.72, hgt * 0.035, 0.005, 7.7, '#8c6a3c');
    const ground = ctx.createLinearGradient(0, hgt * 0.7, 0, hgt);
    ground.addColorStop(0, '#7d6a36');
    ground.addColorStop(1, '#3f3a1c');
    ctx.fillStyle = ground;
    ctx.fillRect(0, hgt * 0.74, w, hgt * 0.26);
    this.hill(0.76, hgt * 0.02, 0.006, 2.2, '#6f6030');

    // Трава: порыв ветра бежит слева направо
    ctx.lineCap = 'round';
    for (const b of this.blades) {
      const gust = Math.sin(b.x * 0.006 - t * 1.6) * 0.5 + 0.5;
      const sway = b.lean + Math.sin(t * 2.2 + b.phase) * 0.08 + gust * 0.35;
      const tipX = b.x + Math.sin(sway) * b.h;
      const tipY = b.y - Math.cos(sway) * b.h;
      const light = 40 + b.shade * 30 + gust * 18;
      ctx.strokeStyle = `hsl(${42 + b.shade * 8}, ${35 + b.shade * 15}%, ${light}%)`;
      ctx.lineWidth = 0.8 + b.shade * 1.6;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.quadraticCurveTo(b.x, b.y - b.h * 0.5, tipX, tipY);
      ctx.stroke();
    }

    const vignette = ctx.createRadialGradient(w / 2, hgt / 2, hgt * 0.3, w / 2, hgt / 2, hgt * 0.95);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, hgt);
  }
}
