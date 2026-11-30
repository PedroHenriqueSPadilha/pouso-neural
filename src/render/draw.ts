import { HIDDEN, INPUT_LABELS, INPUTS, inputWeight, OUTPUT_LABELS, outputWeight } from '../sim/nn.ts';
import { Rng } from '../sim/rng.ts';
import type { Rocket } from '../sim/rocket.ts';
import type { Trainer } from '../sim/trainer.ts';
import { PAD_W } from '../sim/world.ts';
import type { Gesture, Mood, Narration } from './narrator.ts';

const FONT = '"Ubuntu Sans", "Inter", "Segoe UI", system-ui, sans-serif';

export type Mode = 'portrait' | 'landscape';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Onde cada parte fica na tela. Em pé (vídeo e celular) ou deitado (computador).
interface Layout {
  mode: Mode;
  w: number;
  h: number;
  worldLeft: number;
  worldRight: number;
  worldTop: number;
  worldBottom: number;
  groundY: number;
  scale: number; // pixels por metro
  worldX: number; // onde começa o mundo de 200 m
  rocketK: number; // tamanho do desenho do foguete
  sidebarX?: number;
  hud: { x: number; labelY: number; numY: number; chipsY: number; chipsAlign: 'left' | 'right'; chipsX: number };
  bit: { x: number; y: number; s: number };
  bubble: { left: number; right: number; cy: number };
  chart: Box;
  network: Box;
}

function portraitLayout(): Layout {
  const scale = 4.7;
  return {
    mode: 'portrait',
    w: 1080,
    h: 1350,
    worldLeft: 0,
    worldRight: 1080,
    worldTop: 304,
    worldBottom: 1000,
    groundY: 960,
    scale,
    worldX: (1080 - 200 * scale) / 2,
    rocketK: 1,
    hud: { x: 40, labelY: 34, numY: 86, chipsY: 30, chipsAlign: 'right', chipsX: 1040 },
    bit: { x: 118, y: 212, s: 1 },
    bubble: { left: 232, right: 1040, cy: 186 },
    chart: { x: 40, y: 1020, w: 490, h: 310 },
    network: { x: 550, y: 1020, w: 490, h: 310 },
  };
}

// Deitado: o céu ocupa a largura que sobrar, e a coluna da direita tem o resto.
function landscapeLayout(w: number): Layout {
  const h = 1080;
  const side = 680;
  const sx0 = w - side;
  // O chão fica acima da barra de botões, que flutua no rodapé: a plataforma nunca some atrás dela.
  const groundY = 930;
  const scale = Math.min((sx0 - 60) / 200, (groundY - 20) / 145);
  return {
    mode: 'landscape',
    w,
    h,
    worldLeft: 0,
    worldRight: sx0,
    worldTop: 0,
    worldBottom: h,
    groundY,
    scale,
    worldX: (sx0 - 200 * scale) / 2,
    rocketK: scale / 5,
    sidebarX: sx0,
    hud: { x: sx0 + 30, labelY: 52, numY: 108, chipsY: 132, chipsAlign: 'left', chipsX: sx0 + 30 },
    bit: { x: sx0 + 100, y: 318, s: 1.15 },
    bubble: { left: sx0 + 200, right: w - 30, cy: 292 },
    chart: { x: sx0 + 30, y: 424, w: side - 60, h: 276 },
    network: { x: sx0 + 30, y: 720, w: side - 60, h: 334 },
  };
}

const C = {
  bg: '#15171c',
  card: '#1e2128',
  border: '#2d313a',
  text: '#eef0f3',
  muted: '#8a919c',
  soft: '#c9ced6',
  orange: '#e4572e',
  green: '#61c554',
  red: '#ed6a5e',
  blue: '#6c9bd2',
  flame: '#f4a259',
  flameCore: '#ffd166',
  robot: '#eef0f3',
  robotShade: '#cfd4db',
  robotDark: '#2d313a',
};

// Tela final do vídeo.
export interface Ending {
  k: number; // quadros desde o começo da tela final
  generations: number;
  firstLanded: number;
  lastLanded: number;
  total: number;
  photo?: CanvasImageSource;
}

export interface Frame {
  say?: Narration;
  timelapse?: boolean; // gerações passando rápido: mostra só o contador
  ending?: Ending;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
function easeOut(v: number): number {
  return 1 - (1 - v) ** 3;
}

interface ArmPose {
  sh: number; // ângulo do ombro: 0 = braço para baixo, positivo = para fora
  el: number; // dobra do cotovelo, somada ao ombro
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private L: Layout = portraitLayout();
  private k = 1; // pixels de tela por unidade do desenho
  private stars: [number, number, number][] = [];
  private hills: [number, number][][] = [];
  private tick = 0;
  private backdrop: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.setLayout('portrait');
  }

  get mode(): Mode {
    return this.L.mode;
  }

  // Em pé: 1080 x 1350 fixo. Deitado: ocupa a janela inteira, com 1080 de altura lógica.
  setLayout(mode: Mode, cssW = 0, cssH = 0, dpr = 1): void {
    if (mode === 'portrait') {
      this.L = portraitLayout();
      this.k = 1;
      this.canvas.width = 1080;
      this.canvas.height = 1350;
    } else {
      const pxW = Math.round(cssW * dpr);
      const pxH = Math.round(cssH * dpr);
      this.k = pxH / 1080;
      this.L = landscapeLayout(pxW / this.k);
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }
    this.backdrop = null;
    const rng = new Rng(2026);
    this.stars = [];
    const count = Math.round((this.L.w * this.L.h) / 12000);
    for (let i = 0; i < count; i++) {
      this.stars.push([rng.range(0, this.L.w), rng.range(0, this.L.h), rng.range(0.8, 2.2)]);
    }
    this.hills = [];
    for (const [base, amp] of [[150, 90], [70, 55]] as const) {
      const pts: [number, number][] = [];
      let h = rng.range(0.3, 0.7);
      for (let x = 0; x <= this.L.w + 40; x += 40) {
        h = Math.min(1, Math.max(0, h + rng.range(-0.25, 0.25)));
        pts.push([x, this.L.groundY - base * 0.4 - h * amp]);
      }
      this.hills.push(pts);
    }
  }

  private sx(x: number): number {
    return this.L.worldX + x * this.L.scale;
  }

  private sy(y: number): number {
    return this.L.groundY - y * this.L.scale;
  }

  draw(t: Trainer, f: Frame = {}): void {
    this.tick++;
    const ctx = this.ctx;
    const L = this.L;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, L.w, L.h);
    if (f.ending) {
      this.drawEnding(f.ending, f.say);
      return;
    }
    this.drawWorld(t, f.timelapse === true);
    if (L.sidebarX !== undefined) {
      ctx.fillStyle = C.border;
      ctx.fillRect(L.sidebarX, 0, 2, L.h);
    }
    this.drawHud(t, f.timelapse === true);
    this.drawChart(t, f.timelapse === true);
    this.drawNetwork(t.leader);
    if (f.say) {
      this.drawBit(L.bit.x, L.bit.y, L.bit.s, f.say);
      this.drawBubble(L.bubble.left, L.bubble.right, L.bubble.cy, f.say, 28);
    }
  }

  // ---------- mundo ----------

  private drawStars(top: number, bottom: number, alpha: number, ctx = this.ctx): void {
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (const [x, y, r] of this.stars) {
      if (y < top || y > bottom) continue;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // O fundo não muda: é pintado uma vez por layout e depois só copiado a cada quadro.
  private drawSky(): void {
    if (!this.backdrop) this.backdrop = this.paintBackdrop();
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.backdrop, 0, 0);
    ctx.restore();
  }

  private paintBackdrop(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    const L = this.L;
    const sky = ctx.createLinearGradient(0, L.worldTop, 0, L.groundY);
    sky.addColorStop(0, '#10141c');
    sky.addColorStop(1, '#1b2130');
    ctx.fillStyle = sky;
    ctx.fillRect(L.worldLeft, L.worldTop, L.worldRight - L.worldLeft, L.groundY - L.worldTop);
    this.drawStars(this.L.worldTop, this.L.groundY - 160, 0.28, ctx);

    ['#1d2330', '#232a38'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, L.groundY);
      for (const [x, y] of this.hills[i]) ctx.lineTo(x, y);
      ctx.lineTo(L.worldRight, L.groundY);
      ctx.closePath();
      ctx.fill();
    });

    ctx.fillStyle = '#2b3140';
    ctx.fillRect(L.worldLeft, L.groundY, L.worldRight - L.worldLeft, L.worldBottom - L.groundY);
    ctx.fillStyle = '#394052';
    ctx.fillRect(L.worldLeft, L.groundY, L.worldRight - L.worldLeft, 3);
    return c;
  }

  private drawWorld(t: Trainer, timelapse: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    const L = this.L;
    ctx.rect(L.worldLeft, L.worldTop, L.worldRight - L.worldLeft, L.worldBottom - L.worldTop);
    ctx.clip();
    this.drawSky();

    if (timelapse) {
      this.drawTimelapse(t);
      ctx.restore();
      return;
    }

    this.drawPad(this.sx(t.scenario.padX), L.groundY, PAD_W * L.scale, t.elapsed);

    const byStatus = (s: Rocket['status']) => t.rockets.filter((r, i) => i !== 0 && r.status === s);
    for (const r of byStatus('crashed')) this.drawWreck(r, t.elapsed);
    for (const r of byStatus('missed')) this.drawRocket(r, 0.5, false);
    for (const r of byStatus('landed')) this.drawRocket(r, 0.85, false);
    for (const r of byStatus('flying')) this.drawRocket(r, 0.45, false);

    const leader = t.leader;
    if (leader.status === 'crashed') this.drawWreck(leader, t.elapsed);
    else if (leader.status !== 'lost') this.drawRocket(leader, 1, true);

    ctx.restore();
  }

  private drawTimelapse(t: Trainer): void {
    const ctx = this.ctx;
    const L = this.L;
    const cx = (L.worldLeft + L.worldRight) / 2;
    const cy = (L.worldTop + L.groundY) / 2;
    ctx.fillStyle = 'rgba(21,23,28,0.55)';
    ctx.fillRect(L.worldLeft, L.worldTop, L.worldRight - L.worldLeft, L.worldBottom - L.worldTop);

    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 300, cy - 160, 600, 300, 28);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = C.orange;
    ctx.font = `800 22px ${FONT}`;
    ctx.fillText('A C E L E R A N D O', cx, cy - 95);
    for (const dx of [-26, 4]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx, cy - 75);
      ctx.lineTo(cx + dx + 26, cy - 58);
      ctx.lineTo(cx + dx, cy - 41);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 92px ${FONT}`;
    ctx.fillText(`Geração ${t.generation}`, cx, cy + 55);
    const last = t.history[t.history.length - 1];
    ctx.fillStyle = C.soft;
    ctx.font = `500 28px ${FONT}`;
    if (last) ctx.fillText(`Na geração anterior, ${last.landed} de ${t.rockets.length} pousaram.`, cx, cy + 108);
    ctx.textAlign = 'left';
  }

  // Plataforma de pouso. No céu, com tempo: faixas de luz verdes marcam onde pousar,
  // as luzes dos postes piscam e a placa no chão diz o que é.
  private drawPad(cx: number, groundY: number, w = PAD_W * this.L.scale, tempo?: number): void {
    const ctx = this.ctx;
    const x = cx - w / 2;
    if (tempo !== undefined) {
      const alto = Math.min(260, 36 * this.L.scale);
      const luz = ctx.createLinearGradient(0, groundY, 0, groundY - alto);
      luz.addColorStop(0, 'rgba(97, 197, 84, 0.2)');
      luz.addColorStop(1, 'rgba(97, 197, 84, 0)');
      ctx.fillStyle = luz;
      ctx.fillRect(x, groundY - alto, w, alto);
      const borda = ctx.createLinearGradient(0, groundY, 0, groundY - alto);
      borda.addColorStop(0, 'rgba(97, 197, 84, 0.75)');
      borda.addColorStop(1, 'rgba(97, 197, 84, 0)');
      ctx.fillStyle = borda;
      ctx.fillRect(x - 2, groundY - alto, 4, alto);
      ctx.fillRect(x + w - 2, groundY - alto, 4, alto);
    }
    ctx.fillStyle = '#3a4152';
    ctx.fillRect(x - 6, groundY - 2, w + 12, 16);
    ctx.fillStyle = C.orange;
    ctx.fillRect(x, groundY - 6, w, 10);
    ctx.fillStyle = '#ffffff';
    for (let i = 1; i < 6; i++) ctx.fillRect(x + (w * i) / 6 - 6, groundY - 4, 12, 3);
    ctx.fillStyle = C.green;
    ctx.fillRect(x - 4, groundY - 14, 6, 8);
    ctx.fillRect(x + w - 2, groundY - 14, 6, 8);
    if (tempo === undefined) return;

    const pisca = 0.55 + 0.45 * Math.sin(tempo * 5);
    for (const px of [x - 1, x + w + 1]) {
      ctx.fillStyle = '#5b6478';
      ctx.fillRect(px - 2, groundY - 34, 4, 22);
      ctx.fillStyle = `rgba(97, 197, 84, ${0.25 * pisca})`;
      ctx.beginPath();
      ctx.arc(px, groundY - 36, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(150, 235, 130, ${pisca})`;
      ctx.beginPath();
      ctx.arc(px, groundY - 36, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.font = `700 15px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(130, 220, 115, 0.95)';
    ctx.fillText('▲ PLATAFORMA DE POUSO', cx, groundY + 30);
    ctx.restore();
  }

  // Desenha o foguete com a base em (px, py).
  private rocketShape(px: number, py: number, angle: number, thrust: number, alpha: number, seed: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.scale(this.L.rocketK, this.L.rocketK);

    if (thrust > 0.05) {
      const flicker = 0.85 + 0.15 * Math.sin(this.tick * 1.7 + seed);
      const len = (12 + thrust * 36) * flicker;
      ctx.fillStyle = C.flame;
      ctx.beginPath();
      ctx.moveTo(-7, -8);
      ctx.lineTo(7, -8);
      ctx.lineTo(0, -8 + len);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.flameCore;
      ctx.beginPath();
      ctx.moveTo(-3.5, -8);
      ctx.lineTo(3.5, -8);
      ctx.lineTo(0, -8 + len * 0.55);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = '#aab1bc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, -15);
    ctx.lineTo(-13, 0);
    ctx.moveTo(6, -15);
    ctx.lineTo(13, 0);
    ctx.stroke();

    ctx.fillStyle = '#eef0f3';
    ctx.beginPath();
    ctx.roundRect(-8, -50, 16, 42, 3);
    ctx.fill();
    ctx.fillStyle = C.orange;
    ctx.beginPath();
    ctx.moveTo(-8, -49);
    ctx.lineTo(8, -49);
    ctx.lineTo(0, -61);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d313a';
    ctx.fillRect(-8, -25, 16, 4);
    ctx.restore();
  }

  private drawRocket(r: Rocket, alpha: number, leader: boolean): void {
    this.rocketShape(this.sx(r.x), this.sy(r.y), r.angle, r.status === 'flying' ? r.thrust : 0, alpha, r.x);
    const tagY = this.sy(r.y) - 78 * this.L.rocketK;
    if (r.status === 'landed') this.badge(this.sx(r.x), tagY + (leader ? -34 : 0));
    if (leader) this.leaderTag(this.sx(r.x), tagY);
  }

  private badge(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x - 1, y + 4);
    ctx.lineTo(x + 5, y - 4);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  private leaderTag(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.font = `700 18px ${FONT}`;
    const w = ctx.measureText('líder').width + 22;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 15, w, 30, 15);
    ctx.fill();
    ctx.fillStyle = C.bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('líder', x, y + 1);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  private drawWreck(r: Rocket, now: number): void {
    const ctx = this.ctx;
    const age = Math.max(0, now - r.endedAt);
    const x = this.sx(r.x);
    const y = Math.min(this.L.groundY, this.sy(r.y));

    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.translate(x, y - 6);
    ctx.rotate(Math.sign(r.angle || 1) * 1.25);
    ctx.fillStyle = '#5b6270';
    ctx.fillRect(-7, -20, 14, 20);
    ctx.restore();

    if (age < 0.7) {
      const k = age / 0.7;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = C.flame;
      ctx.beginPath();
      ctx.arc(x, y - 10, 12 + k * 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.flameCore;
      ctx.beginPath();
      ctx.arc(x, y - 10, 6 + k * 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (age < 3) {
      const k = (age - 0.7) / 2.3;
      ctx.save();
      ctx.globalAlpha = 0.35 * (1 - k);
      ctx.fillStyle = '#8a919c';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(x + (i - 1) * 12, y - 20 - k * 60 - i * 10, 10 + k * 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---------- placar ----------

  private drawHud(t: Trainer, timelapse: boolean): void {
    const ctx = this.ctx;
    const hud = this.L.hud;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.muted;
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText('GERAÇÃO', hud.x, hud.labelY);
    ctx.fillStyle = C.text;
    ctx.font = `800 52px ${FONT}`;
    ctx.fillText(String(t.generation), hud.x, hud.numY);

    const flying = t.count('flying');
    const landed = t.count('landed');
    const failed = t.rockets.length - flying - landed;
    const show = (n: number) => (timelapse ? '–' : String(n));
    const chips: [string, string, string][] = [
      ['No ar', show(flying), '#ffffff'],
      ['Pousaram', show(landed), C.green],
      ['Falharam', show(failed), C.red],
    ];
    ctx.font = `700 23px ${FONT}`;
    const widths = chips.map(([label, n]) => ctx.measureText(`${label}  ${n}`).width + 56);
    const total = widths.reduce((a, b) => a + b, 0) + 12 * (chips.length - 1);
    let x = hud.chipsAlign === 'right' ? hud.chipsX - total : hud.chipsX;
    chips.forEach(([label, n, color], i) => {
      const w = widths[i];
      const y = hud.chipsY;
      ctx.fillStyle = C.card;
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, 52, 26);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 25, y + 26, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.text;
      ctx.textBaseline = 'middle';
      ctx.fillText(`${label}  ${n}`, x + 41, y + 27);
      ctx.textBaseline = 'alphabetic';
      x += w + 12;
    });
  }

  // ---------- o Bit ----------

  private drawBubble(left: number, right: number, cy: number, n: Narration, size: number): void {
    const ctx = this.ctx;
    ctx.font = `600 ${size}px ${FONT}`;
    const pad = 28;
    const lines = this.wrap(n.text, right - left - pad * 2);
    const lineH = Math.round(size * 1.3);
    const h = Math.max(96, lines.length * lineH + 40);
    const top = cy - h / 2;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(left, top, right - left, h, 24);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(left + 2, cy - 14);
    ctx.lineTo(left - 20, cy + 6);
    ctx.lineTo(left + 2, cy + 16);
    ctx.closePath();
    ctx.fill();

    // Quebra o texto inteiro antes de cortar, para as linhas não pularem enquanto digita.
    let remaining = n.shown;
    let y = cy - ((lines.length - 1) * lineH) / 2;
    ctx.fillStyle = C.bg;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const line of lines) {
      ctx.fillText(line.slice(0, Math.max(0, remaining)), left + pad, y + 1);
      remaining -= line.length + 1;
      y += lineH;
    }
    ctx.textBaseline = 'alphabetic';
  }

  private wrap(text: string, maxW: number): string[] {
    const lines: string[] = [];
    let line = '';
    for (const w of text.split(' ')) {
      const test = line ? `${line} ${w}` : w;
      if (this.ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  private armPoses(gesture: Gesture, talking: boolean): [ArmPose, ArmPose] {
    const T = this.tick;
    const idle = (p: number): ArmPose => ({ sh: 0.3 + 0.06 * Math.sin(T * 0.08 + p), el: 0.25 });
    switch (gesture) {
      case 'wave':
        return [idle(0), { sh: 2.25, el: 0.1 + 0.5 * Math.sin(T * 0.45) }];
      case 'point':
        return [idle(0), { sh: 1.45 + 0.05 * Math.sin(T * 0.2), el: 0.1 }];
      case 'cheer':
        return [
          { sh: 2.65 + 0.2 * Math.sin(T * 0.4), el: 0.25 },
          { sh: 2.65 + 0.2 * Math.sin(T * 0.4 + 1.5), el: 0.25 },
        ];
      case 'shrug':
        return [{ sh: 0.85, el: 1.55 }, { sh: 0.85, el: 1.55 }];
      case 'think':
        return [idle(0), { sh: 0.35, el: 2.55 }];
      default:
        if (!talking) return [idle(0), idle(2)];
        return [
          { sh: 0.5 + 0.3 * Math.sin(T * 0.22), el: 1.0 + 0.35 * Math.sin(T * 0.22 + 1) },
          { sh: 0.6 + 0.3 * Math.sin(T * 0.22 + 2.4), el: 1.1 + 0.35 * Math.sin(T * 0.25) },
        ];
    }
  }

  private drawArm(side: number, p: ArmPose): void {
    const ctx = this.ctx;
    const x1 = side * 25;
    const y1 = 6;
    const x2 = x1 + side * Math.sin(p.sh) * 20;
    const y2 = y1 + Math.cos(p.sh) * 20;
    const a = p.sh + p.el;
    const x3 = x2 + side * Math.sin(a) * 18;
    const y3 = y2 + Math.cos(a) * 18;
    ctx.strokeStyle = C.robotShade;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = C.robot;
    ctx.beginPath();
    ctx.arc(x3, y3, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.robotShade;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawEyes(mood: Mood): void {
    const ctx = this.ctx;
    const blink = this.tick % 120 < 5 && (mood === 'neutral' || mood === 'thinking');
    ctx.fillStyle = C.orange;
    ctx.strokeStyle = C.orange;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    for (const ex of [-14, 14]) {
      ctx.beginPath();
      if (blink) {
        ctx.roundRect(ex - 7, -40, 14, 3.5, 2);
        ctx.fill();
      } else if (mood === 'happy') {
        ctx.arc(ex, -35, 7, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      } else if (mood === 'sad') {
        ctx.roundRect(ex - 6, -42, 12, 9, 4);
        ctx.fill();
        ctx.strokeStyle = '#15171c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ex - 8, ex < 0 ? -44 : -47);
        ctx.lineTo(ex + 8, ex < 0 ? -47 : -44);
        ctx.stroke();
        ctx.strokeStyle = C.orange;
        ctx.lineWidth = 4.5;
      } else if (mood === 'surprised') {
        ctx.arc(ex, -38, 8.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (mood === 'thinking') {
        ctx.roundRect(ex - 3, -50, 11, 14, 5);
        ctx.fill();
      } else {
        ctx.roundRect(ex - 6, -47, 12, 17, 6);
        ctx.fill();
      }
      if (!blink && mood !== 'happy') {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(ex + 2.5, mood === 'thinking' ? -46 : -42, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.orange;
      }
    }
    ctx.lineCap = 'butt';
  }

  private drawMouth(mood: Mood, talking: boolean): void {
    const ctx = this.ctx;
    ctx.fillStyle = C.robotDark;
    ctx.strokeStyle = C.robotDark;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (talking) {
      const open = 4 + Math.abs(Math.sin(this.tick * 0.55)) * 8;
      ctx.roundRect(-9, -15 - open / 2, 18, open, 4);
      ctx.fill();
    } else if (mood === 'happy') {
      ctx.arc(0, -19, 8, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    } else if (mood === 'sad') {
      ctx.arc(0, -8, 7, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    } else if (mood === 'surprised') {
      ctx.arc(0, -15, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.roundRect(-7, -16, 14, 3.5, 2);
      ctx.fill();
    }
    ctx.lineCap = 'butt';
  }

  // O Bit: robozinho que flutua com um propulsor e explica o treino.
  private drawBit(cx: number, cy: number, scale: number, n: Narration): void {
    const ctx = this.ctx;
    const T = this.tick;
    const talking = n.shown < n.text.length;
    const g = n.gesture;
    const jump = g === 'cheer' ? -Math.abs(Math.sin(T * 0.22)) * 16 : 0;
    const tilt = g === 'shrug' ? 0.14 : g === 'think' ? -0.12 : n.mood === 'surprised' ? -0.05 : Math.sin(T * 0.07) * 0.05;

    ctx.save();
    ctx.translate(cx, cy + Math.sin(T * 0.12) * 4 + jump);
    ctx.scale(scale, scale);
    ctx.rotate(tilt * 0.4);

    // propulsor
    const fl = 16 + Math.abs(Math.sin(T * 0.9)) * 9 + (g === 'cheer' ? 8 : 0);
    ctx.fillStyle = C.flame;
    ctx.beginPath();
    ctx.moveTo(-9, 46);
    ctx.lineTo(9, 46);
    ctx.lineTo(0, 46 + fl);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.flameCore;
    ctx.beginPath();
    ctx.moveTo(-4.5, 46);
    ctx.lineTo(4.5, 46);
    ctx.lineTo(0, 46 + fl * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#aab1bc';
    ctx.beginPath();
    ctx.roundRect(-12, 38, 24, 10, 4);
    ctx.fill();

    // pescoço e corpo
    ctx.fillStyle = C.robotShade;
    ctx.fillRect(-8, -14, 16, 12);
    ctx.fillStyle = C.robot;
    ctx.beginPath();
    ctx.roundRect(-26, -6, 52, 46, 18);
    ctx.fill();
    ctx.fillStyle = C.robotShade;
    ctx.beginPath();
    ctx.roundRect(-16, 4, 32, 24, 9);
    ctx.fill();
    ctx.fillStyle = talking ? C.orange : '#f0a58f';
    ctx.beginPath();
    ctx.arc(0, 16, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Braço levantado vai na frente da cabeça; os outros, atrás.
    const [left, right] = this.armPoses(g, talking);
    const raised = g === 'wave' || g === 'cheer';
    if (!raised) {
      this.drawArm(-1, left);
      this.drawArm(1, right);
    }

    // cabeça
    ctx.save();
    ctx.translate(0, -8);
    ctx.rotate(tilt);
    const sway = Math.sin(T * 0.2) * 3 + (g === 'cheer' ? Math.sin(T * 0.5) * 5 : 0);
    ctx.strokeStyle = '#aab1bc';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.lineTo(sway, -80);
    ctx.stroke();
    ctx.fillStyle = C.orange;
    ctx.beginPath();
    ctx.arc(sway, -86, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#aab1bc';
    ctx.beginPath();
    ctx.roundRect(-51, -46, 12, 26, 5);
    ctx.roundRect(39, -46, 12, 26, 5);
    ctx.fill();

    ctx.fillStyle = C.robot;
    ctx.beginPath();
    ctx.roundRect(-42, -66, 84, 62, 26);
    ctx.fill();
    ctx.fillStyle = C.bg;
    ctx.beginPath();
    ctx.roundRect(-31, -56, 62, 34, 13);
    ctx.fill();

    this.drawEyes(n.mood);
    this.drawMouth(n.mood, talking);

    ctx.fillStyle = 'rgba(228,87,46,0.28)';
    ctx.beginPath();
    ctx.arc(-27, -15, 6, 0, Math.PI * 2);
    ctx.arc(27, -15, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (raised) {
      this.drawArm(-1, left);
      this.drawArm(1, right);
    }
    ctx.restore();
  }

  // ---------- painel de baixo ----------

  private card(x: number, y: number, w: number, h: number, title?: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20);
    ctx.fill();
    ctx.stroke();
    if (!title) return;
    ctx.fillStyle = C.text;
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(title, x + 24, y + 40);
  }

  private drawChart(t: Trainer, timelapse: boolean): void {
    const ctx = this.ctx;
    const { x, y, w, h } = this.L.chart;
    this.card(x, y, w, h, 'Pousos por geração');

    const left = x + 54;
    const right = x + w - 24;
    const top = y + 70;
    const bottom = y + h - 44;
    const size = t.rockets.length;

    ctx.font = `500 16px ${FONT}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'right';
    for (const p of [0, 50, 100]) {
      const gy = bottom - ((bottom - top) * p) / 100;
      ctx.fillText(`${p}%`, left - 10, gy + 5);
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(left, gy);
      ctx.lineTo(right, gy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Gerações já fechadas, mais a atual ao vivo (barra mais clara) assim que ela tiver pouso ou terminar.
    const live = t.count('landed');
    const showLive = !timelapse && (!t.running || live > 0);
    const values = t.history.map((s) => s.landed);
    if (showLive) values.push(live);
    if (!values.some((v) => v > 0)) {
      ctx.textAlign = 'center';
      ctx.fillText('Aparece quando os primeiros pousarem', (left + right) / 2, (top + bottom) / 2);
      ctx.textAlign = 'left';
      return;
    }

    const n = Math.max(30, values.length);
    const bw = (right - left) / n;
    values.forEach((landed, i) => {
      const bh = ((bottom - top) * landed) / size;
      ctx.fillStyle = showLive && i === values.length - 1 ? '#f0a58f' : C.orange;
      ctx.fillRect(left + i * bw + bw * 0.15, bottom - bh, Math.max(1, bw * 0.7), bh);
    });

    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    ctx.fillText('ger. 1', left, bottom + 26);
    ctx.textAlign = 'right';
    ctx.fillText(`ger. ${values.length}`, right, bottom + 26);

    ctx.fillStyle = C.text;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(`${Math.round((values[values.length - 1] / size) * 100)}%`, x + w - 24, y + 40);
    ctx.textAlign = 'left';
  }

  private drawNetwork(r: Rocket): void {
    const ctx = this.ctx;
    const { x, y, w, h } = this.L.network;
    this.card(x, y, w, h, 'Cérebro do líder');

    const inX = x + 120;
    const outX = x + w - 100;
    const hidX = inX + (outX - inX) * 0.555;
    const top = y + 72;
    const bottom = y + h - 22;
    const inY = (i: number) => top + ((bottom - top) * i) / (INPUTS - 1);
    const hidY = (i: number) => top + 6 + ((bottom - top - 12) * i) / (HIDDEN - 1);
    const outY = (i: number) => (top + bottom) / 2 + (i === 0 ? -55 : 55);

    const line = (x1: number, y1: number, x2: number, y2: number, wgt: number) => {
      const a = Math.min(1, Math.abs(wgt) / 2.5);
      if (a < 0.08) return;
      ctx.strokeStyle = wgt > 0 ? C.orange : C.blue;
      ctx.globalAlpha = 0.15 + 0.55 * a;
      ctx.lineWidth = 0.6 + 2.2 * a;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    for (let h2 = 0; h2 < HIDDEN; h2++) {
      for (let i = 0; i < INPUTS; i++) line(inX, inY(i), hidX, hidY(h2), inputWeight(r.genome, i, h2));
      for (let o = 0; o < 2; o++) line(hidX, hidY(h2), outX, outY(o), outputWeight(r.genome, h2, o));
    }
    ctx.globalAlpha = 1;

    const node = (nx: number, ny: number, rad: number, v: number) => {
      ctx.fillStyle = C.bg;
      ctx.beginPath();
      ctx.arc(nx, ny, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.85 * Math.min(1, Math.abs(v))})`;
      ctx.beginPath();
      ctx.arc(nx, ny, rad - 2, 0, Math.PI * 2);
      ctx.fill();
    };

    ctx.font = `500 16px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < INPUTS; i++) {
      node(inX, inY(i), 8, r.input[i]);
      ctx.fillStyle = C.muted;
      ctx.textAlign = 'right';
      ctx.fillText(INPUT_LABELS[i], inX - 16, inY(i) + 1);
    }
    for (let i = 0; i < HIDDEN; i++) node(hidX, hidY(i), 8, r.hidden[i]);

    const values = [r.thrust, r.turn];
    for (let o = 0; o < 2; o++) {
      node(outX, outY(o), 11, values[o]);
      ctx.textAlign = 'left';
      ctx.fillStyle = C.text;
      ctx.font = `700 18px ${FONT}`;
      ctx.fillText(OUTPUT_LABELS[o], outX + 20, outY(o) - 10);
      ctx.fillStyle = C.muted;
      ctx.font = `500 16px ${FONT}`;
      const label = o === 0 ? `${Math.round(values[o] * 100)}%` : values[o] > 0.15 ? 'direita' : values[o] < -0.15 ? 'esquerda' : 'reto';
      ctx.fillText(label, outX + 20, outY(o) + 14);
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  // ---------- tela final ----------

  private drawEnding(e: Ending, say?: Narration): void {
    const ctx = this.ctx;
    const show = (delay: number) => easeOut(clamp01((e.k - delay) / 14));
    const fade = (delay: number, draw: () => void) => {
      const a = show(delay);
      if (a <= 0) return;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(0, (1 - a) * 26);
      draw();
      ctx.restore();
    };
    const count = (v: number) => Math.round(v * easeOut(clamp01((e.k - 30) / 40)));

    this.drawStars(0, 760, 0.22);

    // chão com a plataforma e os foguetes pousados
    ctx.fillStyle = '#232a38';
    ctx.fillRect(0, 1268, this.L.w, this.L.h - 1268);
    ctx.fillStyle = '#394052';
    ctx.fillRect(0, 1268, this.L.w, 3);
    this.drawPad(this.L.w / 2, 1268, 260);
    [-80, 0, 80].forEach((dx, i) => {
      fade(56 + i * 6, () => {
        this.rocketShape(this.L.w / 2 + dx, 1268, 0, 0, 1, i);
        this.badge(this.L.w / 2 + dx, 1190);
      });
    });

    if (say) {
      fade(0, () => {
        this.drawBit(170, 250, 1.5, say);
        this.drawBubble(330, this.L.w - 40, 205, say, 30);
      });
    }

    ctx.textAlign = 'center';
    fade(8, () => {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 104px ${FONT}`;
      ctx.fillText('Pouso Neural', this.L.w / 2, 500);
    });
    fade(14, () => {
      ctx.fillStyle = C.soft;
      ctx.font = `500 34px ${FONT}`;
      ctx.fillText(`${e.total} foguetes aprendendo a pousar sozinhos.`, this.L.w / 2, 560);
    });

    const stats: [string, string, string][] = [
      [`${e.firstLanded} → ${count(e.lastLanded)}`, 'pousos da geração 1', `até a geração ${e.generations}`],
      [String(count(e.generations)), 'gerações', 'de evolução'],
      ['0', 'linhas de código', 'dizendo como pousar'],
    ];
    stats.forEach(([big, l1, l2], i) => {
      fade(22 + i * 6, () => {
        const x = 40 + i * 340;
        this.card(x, 610, 320, 180);
        ctx.textAlign = 'center';
        ctx.fillStyle = C.orange;
        ctx.font = `800 62px ${FONT}`;
        ctx.fillText(big, x + 160, 690);
        ctx.fillStyle = C.soft;
        ctx.font = `500 23px ${FONT}`;
        ctx.fillText(l1, x + 160, 735);
        ctx.fillText(l2, x + 160, 765);
      });
    });

    fade(40, () => {
      const chips = ['TypeScript', 'Canvas', 'Rede neural', 'Algoritmo genético'];
      ctx.font = `700 24px ${FONT}`;
      const widths = chips.map((c) => ctx.measureText(c).width + 44);
      let x = (this.L.w - widths.reduce((a, b) => a + b, 0) - 14 * (chips.length - 1)) / 2;
      chips.forEach((c, i) => {
        ctx.fillStyle = C.card;
        ctx.strokeStyle = C.border;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, 818, widths[i], 50, 25);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = C.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c, x + widths[i] / 2, 844);
        ctx.textBaseline = 'alphabetic';
        x += widths[i] + 14;
      });
    });

    fade(48, () => {
      this.card(40, 900, 1000, 170);
      const px = 140;
      const py = 985;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 56, 0, Math.PI * 2);
      ctx.clip();
      if (e.photo) {
        ctx.drawImage(e.photo, px - 72, py - 66, 144, 144);
      } else {
        ctx.fillStyle = C.orange;
        ctx.fillRect(px - 56, py - 56, 112, 112);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 40px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('PH', px, py + 2);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px, py, 56, 0, Math.PI * 2);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 38px ${FONT}`;
      ctx.fillText('Pedro Henrique', 222, 975);
      ctx.fillStyle = C.muted;
      ctx.font = `500 26px ${FONT}`;
      ctx.fillText('Dev Full Stack', 222, 1015);

      ctx.textAlign = 'right';
      ctx.fillStyle = C.muted;
      ctx.font = `500 24px ${FONT}`;
      ctx.fillText('Teste ao vivo no navegador', 1004, 970);
      ctx.fillStyle = C.orange;
      ctx.font = `800 30px ${FONT}`;
      ctx.fillText('link no post', 1004, 1012);
    });
    ctx.textAlign = 'left';
  }
}
