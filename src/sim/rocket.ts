import { forward, HIDDEN, INPUTS, OUTPUTS } from './nn.ts';
import {
  ANGULAR_DAMPING, FUEL_BURN, GRAVITY, MAX_THRUST, MAX_TIME, MAX_TURN, PAD_W,
  SAFE_ANGLE, SAFE_VX, SAFE_VY, WORLD_W, type Scenario,
} from './world.ts';

export type Status = 'flying' | 'landed' | 'missed' | 'crashed' | 'lost';

export class Rocket {
  readonly genome: Float64Array;
  readonly input = new Float64Array(INPUTS);
  readonly hidden = new Float64Array(HIDDEN);
  readonly output = new Float64Array(OUTPUTS);

  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // 0 = em pé; positivo = inclinado para a direita
  omega = 0;
  fuel = 1;
  time = 0;
  thrust = 0;
  turn = 0;
  status: Status = 'flying';
  endedAt = 0; // tempo em que pousou, explodiu ou se perdeu
  impact = 0; // velocidade no toque com o chão
  fitness = 0;

  constructor(genome: Float64Array, sc: Scenario) {
    this.genome = genome;
    this.x = sc.startX;
    this.y = sc.startY;
    this.vx = sc.startVx;
    this.vy = sc.startVy;
    this.angle = sc.startAngle;
  }

  step(sc: Scenario, dt: number): void {
    if (this.status !== 'flying') return;

    // O que o foguete "sente".
    const inp = this.input;
    inp[0] = (sc.padX - this.x) / 100;
    inp[1] = this.y / 150;
    inp[2] = this.vx / 20;
    inp[3] = this.vy / 20;
    inp[4] = Math.sin(this.angle);
    inp[5] = Math.cos(this.angle);
    inp[6] = this.omega / 3;
    inp[7] = this.fuel;

    // O que a rede decide.
    forward(this.genome, inp, this.hidden, this.output);
    this.thrust = this.fuel > 0 ? 1 / (1 + Math.exp(-this.output[0])) : 0;
    this.turn = Math.tanh(this.output[1]);

    // Física.
    const a = this.thrust * MAX_THRUST;
    this.vx += Math.sin(this.angle) * a * dt;
    this.vy += (Math.cos(this.angle) * a - GRAVITY) * dt;
    this.omega += (this.turn * MAX_TURN - ANGULAR_DAMPING * this.omega) * dt;
    this.angle += this.omega * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.fuel = Math.max(0, this.fuel - this.thrust * FUEL_BURN * dt);
    this.time += dt;

    if (this.y <= 0) {
      this.y = 0;
      this.touchGround(sc);
    } else if (this.x < -15 || this.x > WORLD_W + 15 || this.y > 200 || Math.abs(this.angle) > Math.PI * 1.5) {
      this.end('lost');
    } else if (this.time >= MAX_TIME) {
      this.end('lost');
    }
  }

  private touchGround(sc: Scenario): void {
    this.impact = Math.hypot(this.vx, this.vy);
    const onPad = Math.abs(this.x - sc.padX) <= PAD_W / 2;
    const safe = Math.abs(this.vy) <= SAFE_VY && Math.abs(this.vx) <= SAFE_VX && Math.abs(this.angle) <= SAFE_ANGLE;
    if (safe) {
      this.angle = 0;
      this.end(onPad ? 'landed' : 'missed');
    } else {
      this.end('crashed');
    }
    this.vx = 0;
    this.vy = 0;
    this.omega = 0;
  }

  private end(status: Status): void {
    this.status = status;
    this.endedAt = this.time;
    this.thrust = 0;
  }

  // Nota da tentativa: é a única coisa que o algoritmo genético enxerga.
  score(sc: Scenario): number {
    const dx = Math.abs(this.x - sc.padX);
    const near = 1 - Math.min(1, dx / 100);
    if (this.status === 'landed') return 700 + 200 * this.fuel + 100 * near;
    // Pousou inteiro, mas fora da plataforma: já aprendeu a frear.
    if (this.status === 'missed') return 300 + 300 * near;
    if (this.status === 'crashed') {
      // Bater devagar vale mais que bater rápido: é o primeiro degrau para aprender a frear.
      const soft = Math.exp(-this.impact / 15);
      const upright = Math.exp(-Math.abs(this.angle) / 0.4);
      return 120 * near + 180 * soft + 40 * upright * soft;
    }
    // Perdido: saiu da tela ou ficou pairando até o tempo acabar.
    const low = 1 - Math.min(1, Math.max(0, this.y) / 150);
    return 60 * near + 60 * low;
  }
}
