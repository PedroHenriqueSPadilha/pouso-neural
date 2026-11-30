import { HIDDEN, INPUT_LABELS, INPUTS, inputWeight, OUTPUT_LABELS, outputWeight } from '../sim/nn.ts';
import { Rng } from '../sim/rng.ts';
import type { Rocket } from '../sim/rocket.ts';
import type { Trainer } from '../sim/trainer.ts';
import { PAD_W } from '../sim/world.ts';
import type { Narration } from './narrator.ts';

export const CANVAS_W = 1080;
export const CANVAS_H = 1350;

const FONT = '"Ubuntu Sans", "Inter", "Segoe UI", system-ui, sans-serif';
const SCALE = 5; // pixels por metro
const WORLD_X = 40; // margem: o mundo tem 200 m = 1000 px
const TALK_TOP = 116;
const TALK_H = 126;
const WORLD_TOP = 252;
const GROUND_Y = 960;
const PANEL_Y = 1000;

const C = {
  bg: '#15171c',
  card: '#1e2128',
  border: '#2d313a',
  text: '#eef0f3',
  muted: '#8a919c',
  orange: '#e4572e',
  green: '#61c554',
  red: '#ed6a5e',
  blue: '#6c9bd2',
  flame: '#f4a259',
  flameCore: '#ffd166',
};

export interface Overlay {
  title: string;
  lines: string[];
  small?: string;
}

export interface Frame {
  say?: Narration;
  overlay?: Overlay;
  timelapse?: boolean; // gerações passando rápido: mostra só o contador
}

function sx(x: number): number {
  return WORLD_X + x * SCALE;
}
function sy(y: number): number {
  return GROUND_Y - y * SCALE;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly stars: [number, number, number][] = [];
  private readonly hills: [number, number][][] = [];
  private tick = 0;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    this.ctx = canvas.getContext('2d')!;
    const rng = new Rng(2026);
    for (let i = 0; i < 90; i++) {
      this.stars.push([rng.range(0, CANVAS_W), rng.range(WORLD_TOP, GROUND_Y - 160), rng.range(0.8, 2.2)]);
    }
    for (const [base, amp] of [[150, 90], [70, 55]] as const) {
      const pts: [number, number][] = [];
      let h = rng.range(0.3, 0.7);
      for (let x = 0; x <= CANVAS_W + 40; x += 40) {
        h = Math.min(1, Math.max(0, h + rng.range(-0.25, 0.25)));
        pts.push([x, GROUND_Y - base * 0.4 - h * amp]);
      }
      this.hills.push(pts);
    }
  }

  draw(t: Trainer, f: Frame = {}): void {
    this.tick++;
    const ctx = this.ctx;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    this.drawWorld(t, f.timelapse === true);
    this.drawHud(t, f.timelapse === true);
    this.drawChart(t, f.timelapse === true);
    this.drawNetwork(t.leader);
    if (f.overlay) this.drawOverlay(f.overlay);
    if (f.say) this.drawTalk(f.say);
  }

  // ---------- mundo ----------

  private drawSky(): void {
    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, WORLD_TOP, 0, GROUND_Y);
    sky.addColorStop(0, '#10141c');
    sky.addColorStop(1, '#1b2130');
    ctx.fillStyle = sky;
    ctx.fillRect(0, WORLD_TOP, CANVAS_W, GROUND_Y - WORLD_TOP);

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (const [x, y, r] of this.stars) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ['#1d2330', '#232a38'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      for (const [x, y] of this.hills[i]) ctx.lineTo(x, y);
      ctx.lineTo(CANVAS_W, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    });

    ctx.fillStyle = '#2b3140';
    ctx.fillRect(0, GROUND_Y, CANVAS_W, PANEL_Y - GROUND_Y);
    ctx.fillStyle = '#394052';
    ctx.fillRect(0, GROUND_Y, CANVAS_W, 3);
  }

  private drawWorld(t: Trainer, timelapse: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, WORLD_TOP, CANVAS_W, PANEL_Y - WORLD_TOP);
    ctx.clip();
    this.drawSky();

    if (timelapse) {
      this.drawTimelapse(t);
      ctx.restore();
      return;
    }

    this.drawPad(t.scenario.padX);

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
    const cx = CANVAS_W / 2;
    const cy = (WORLD_TOP + GROUND_Y) / 2;
    ctx.fillStyle = 'rgba(21,23,28,0.55)';
    ctx.fillRect(0, WORLD_TOP, CANVAS_W, PANEL_Y - WORLD_TOP);

    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 300, cy - 170, 600, 320, 28);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = C.orange;
    ctx.font = `800 22px ${FONT}`;
    ctx.fillText('A C E L E R A N D O', cx, cy - 105);

    // ícone de avanço rápido
    for (const dx of [-26, 4]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx, cy - 85);
      ctx.lineTo(cx + dx + 26, cy - 68);
      ctx.lineTo(cx + dx, cy - 51);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 92px ${FONT}`;
    ctx.fillText(`Geração ${t.generation}`, cx, cy + 50);
    const last = t.history[t.history.length - 1];
    ctx.fillStyle = '#c9ced6';
    ctx.font = `500 28px ${FONT}`;
    const msg = last ? `Na geração anterior, ${last.landed} de ${t.rockets.length} pousaram.` : '';
    ctx.fillText(msg, cx, cy + 108);
    ctx.textAlign = 'left';
  }

  private drawPad(padX: number): void {
    const ctx = this.ctx;
    const x = sx(padX - PAD_W / 2);
    const w = PAD_W * SCALE;
    ctx.fillStyle = '#3a4152';
    ctx.fillRect(x - 6, GROUND_Y - 2, w + 12, 16);
    ctx.fillStyle = C.orange;
    ctx.fillRect(x, GROUND_Y - 6, w, 10);
    ctx.fillStyle = '#ffffff';
    for (let i = 1; i < 6; i++) ctx.fillRect(x + (w * i) / 6 - 6, GROUND_Y - 4, 12, 3);
    ctx.fillStyle = C.green;
    ctx.fillRect(x - 4, GROUND_Y - 14, 6, 8);
    ctx.fillRect(x + w - 2, GROUND_Y - 14, 6, 8);
  }

  private drawRocket(r: Rocket, alpha: number, leader: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx(r.x), sy(r.y));
    ctx.rotate(r.angle);

    if (r.thrust > 0.05 && r.status === 'flying') {
      const flicker = 0.85 + 0.15 * Math.sin(this.tick * 1.7 + r.x);
      const len = (12 + r.thrust * 36) * flicker;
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

    const tagY = sy(r.y) - 78;
    if (r.status === 'landed') this.badge(sx(r.x), tagY + (leader ? -34 : 0), C.green, '✓');
    if (leader) this.leaderTag(sx(r.x), tagY);
  }

  private badge(x: number, y: number, color: string, mark: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mark, x, y + 1);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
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
    const x = sx(r.x);
    const y = Math.min(GROUND_Y, sy(r.y));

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
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.muted;
    ctx.font = `700 19px ${FONT}`;
    ctx.fillText('GERAÇÃO', 40, 38);
    ctx.fillStyle = C.text;
    ctx.font = `800 56px ${FONT}`;
    ctx.fillText(String(t.generation), 40, 94);

    const flying = t.count('flying');
    const landed = t.count('landed');
    const failed = t.rockets.length - flying - landed;
    const show = (n: number) => (timelapse ? '–' : String(n));
    const chips: [string, string, string][] = [
      ['No ar', show(flying), '#ffffff'],
      ['Pousaram', show(landed), C.green],
      ['Falharam', show(failed), C.red],
    ];
    let x = CANVAS_W - 40;
    ctx.font = `700 23px ${FONT}`;
    for (let i = chips.length - 1; i >= 0; i--) {
      const [label, n, color] = chips[i];
      const text = `${label}  ${n}`;
      const w = ctx.measureText(text).width + 56;
      x -= w;
      ctx.fillStyle = C.card;
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, 36, w, 54, 27);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 25, 63, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.text;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 41, 64);
      ctx.textBaseline = 'alphabetic';
      x -= 12;
    }
  }

  // ---------- o Bit, mascote que explica ----------

  private drawTalk(n: Narration): void {
    const ctx = this.ctx;
    const talking = n.shown < n.text.length;
    this.drawMascot(96, TALK_TOP + TALK_H / 2 + 2, talking);

    const bx = 176;
    const by = TALK_TOP + 6;
    const bw = CANVAS_W - 40 - bx;
    const bh = TALK_H - 12;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 22);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bx + 2, by + bh / 2 - 14);
    ctx.lineTo(bx - 18, by + bh / 2 + 4);
    ctx.lineTo(bx + 2, by + bh / 2 + 14);
    ctx.closePath();
    ctx.fill();

    // Quebra o texto inteiro antes de cortar, para as linhas não pularem enquanto digita.
    ctx.font = `600 27px ${FONT}`;
    const lines = this.wrap(n.text, bw - 56);
    const lineH = 35;
    let remaining = n.shown;
    let y = by + bh / 2 - ((lines.length - 1) * lineH) / 2;
    ctx.fillStyle = C.bg;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const line of lines) {
      ctx.fillText(line.slice(0, Math.max(0, remaining)), bx + 28, y + 1);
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

  private drawMascot(cx: number, cy: number, talking: boolean): void {
    const ctx = this.ctx;
    const y = cy + Math.sin(this.tick * 0.12) * 3;
    const sway = Math.sin(this.tick * 0.2) * 3;

    // antena
    ctx.strokeStyle = '#aab1bc';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, y - 42);
    ctx.lineTo(cx + sway, y - 56);
    ctx.stroke();
    ctx.fillStyle = C.orange;
    ctx.beginPath();
    ctx.arc(cx + sway, y - 60, 7, 0, Math.PI * 2);
    ctx.fill();

    // orelhas
    ctx.fillStyle = '#aab1bc';
    ctx.beginPath();
    ctx.roundRect(cx - 52, y - 12, 12, 26, 5);
    ctx.roundRect(cx + 40, y - 12, 12, 26, 5);
    ctx.fill();

    // cabeça
    ctx.fillStyle = '#eef0f3';
    ctx.beginPath();
    ctx.roundRect(cx - 44, y - 42, 88, 82, 28);
    ctx.fill();

    // visor
    ctx.fillStyle = C.bg;
    ctx.beginPath();
    ctx.roundRect(cx - 32, y - 28, 64, 36, 14);
    ctx.fill();

    // olhos (piscam de vez em quando)
    const blink = this.tick % 110 < 5;
    ctx.fillStyle = C.orange;
    for (const ex of [-14, 14]) {
      ctx.beginPath();
      if (blink) ctx.roundRect(cx + ex - 7, y - 11, 14, 3, 2);
      else ctx.roundRect(cx + ex - 6, y - 19, 12, 17, 6);
      ctx.fill();
    }

    // boca: mexe enquanto fala
    const open = talking ? 3 + Math.abs(Math.sin(this.tick * 0.55)) * 8 : 3;
    ctx.fillStyle = '#2d313a';
    ctx.beginPath();
    ctx.roundRect(cx - 10, y + 22 - open / 2, 20, open, 3);
    ctx.fill();

    // bochechas
    ctx.fillStyle = 'rgba(228,87,46,0.25)';
    ctx.beginPath();
    ctx.arc(cx - 27, y + 21, 6, 0, Math.PI * 2);
    ctx.arc(cx + 27, y + 21, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------- painel de baixo ----------

  private card(x: number, y: number, w: number, h: number, title: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(title, x + 24, y + 40);
  }

  private drawChart(t: Trainer, timelapse: boolean): void {
    const ctx = this.ctx;
    const x = 40;
    const y = PANEL_Y + 20;
    const w = 490;
    const h = 310;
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
    const x = 550;
    const y = PANEL_Y + 20;
    const w = 490;
    const h = 310;
    this.card(x, y, w, h, 'Cérebro do líder');

    const inX = x + 120;
    const hidX = x + 270;
    const outX = x + 390;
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

  // ---------- tela de fechamento ----------

  private drawOverlay(o: Overlay): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(21,23,28,0.94)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const cy = CANVAS_H / 2 - 20 - o.lines.length * 22;
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 84px ${FONT}`;
    ctx.fillText(o.title, CANVAS_W / 2, cy);
    ctx.fillStyle = '#c9ced6';
    ctx.font = `500 36px ${FONT}`;
    o.lines.forEach((l, i) => ctx.fillText(l, CANVAS_W / 2, cy + 80 + i * 52));
    if (o.small) {
      ctx.fillStyle = C.orange;
      ctx.font = `700 30px ${FONT}`;
      ctx.fillText(o.small, CANVAS_W / 2, cy + 116 + o.lines.length * 52);
    }
    ctx.textAlign = 'left';
  }
}
