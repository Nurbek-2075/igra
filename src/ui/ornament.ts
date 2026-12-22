/** Казахский орнамент «қошқар мүйіз» (бараний рог), нарисованный кодом в SVG. */

const NS = 'http://www.w3.org/2000/svg';

function svg(viewBox: string, inner: string, cls: string): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('class', cls);
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = inner;
  return el;
}

/** Завиток рога: архимедова спираль, закрученная внутрь. */
function hornPath(cx: number, cy: number, r: number, turns: number, start: number, dir: 1 | -1): string {
  const steps = 40;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = start + dir * t * turns * Math.PI * 2;
    const rr = r * (1 - t * 0.85);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    d += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

/** Угол рамки: две линии и рог на изгибе. */
export function corner(pos: 'tl' | 'tr' | 'bl' | 'br'): SVGSVGElement {
  const inner = `
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M1 33 V1 H33" stroke-width="1.6"/>
      <path d="M5 26 V5 H26" stroke-width="0.8" opacity="0.6"/>
      <path d="${hornPath(15, 15, 7, 0.9, Math.PI, 1)}" stroke-width="1.3"/>
      <circle cx="5" cy="5" r="1.6" fill="currentColor" stroke="none"/>
    </g>`;
  return svg('0 0 34 34', inner, `corner ${pos}`);
}

export function decoratePanel(panel: HTMLElement): HTMLElement {
  panel.classList.add('panel');
  for (const p of ['tl', 'tr', 'bl', 'br'] as const) panel.appendChild(corner(p));
  return panel;
}

/** Полоса с повторяющимися парами рогов — разделитель в меню. */
export function band(): SVGSVGElement {
  const unit = 36;
  const count = 9;
  let inner = `<g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">`;
  for (let i = 0; i < count; i++) {
    const x = i * unit + unit / 2;
    inner += `<path d="M${x} 16 V9"/>`;
    inner += `<path d="${hornPath(x - 6, 7, 5, 0.85, 0, -1)}"/>`;
    inner += `<path d="${hornPath(x + 6, 7, 5, 0.85, Math.PI, 1)}"/>`;
  }
  inner += `<path d="M0 17 H${unit * count}" opacity="0.5"/></g>`;
  const el = svg(`0 0 ${unit * count} 18`, inner, 'ornament-band');
  el.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return el;
}
