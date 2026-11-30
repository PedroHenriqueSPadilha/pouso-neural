import { GENOME_SIZE } from './nn.ts';
import { Rng } from './rng.ts';
import { Rocket } from './rocket.ts';
import { DT, makeScenario, type Scenario } from './world.ts';

export interface GenerationStats {
  generation: number;
  landed: number;
  missed: number;
  crashed: number;
  lost: number;
  best: number;
  average: number;
}

// Estado completo, para mandar ao Web Worker do modo Turbo e trazer de volta.
export interface TrainerState {
  rngState: number;
  population: Float64Array[];
  generation: number;
  history: GenerationStats[];
  scenario: Scenario;
}

export interface TurboProgress {
  generation: number;
  history: GenerationStats[]; // só as gerações novas desde a última mensagem
  leader: Float64Array;
}

export interface Snapshot {
  rngState: number;
  population: Float64Array[];
  generation: number;
  historyLength: number;
  scenario: Scenario;
}

const ELITE = 6;
const TOURNAMENT = 5;
const MUTATION_RATE = 0.03;
const MUTATION_SIZE = 0.4;
const RESET_RATE = 0.01;
// Cada foguete também é testado, sem tela, em outros cenários. A nota é a média.
// Isso evita premiar quem só teve sorte com o cenário da geração.
const EXTRA_TRIALS = 2;

// Algoritmo genético: os melhores de cada geração viram os pais da próxima.
export class Trainer {
  readonly size: number;
  readonly rng: Rng;
  population: Float64Array[];
  generation = 1;
  history: GenerationStats[] = [];
  scenario!: Scenario;
  rockets: Rocket[] = [];
  elapsed = 0;

  constructor(seed: number, size = 120) {
    this.size = size;
    this.rng = new Rng(seed);
    this.population = Array.from({ length: size }, () => {
      const g = new Float64Array(GENOME_SIZE);
      for (let i = 0; i < GENOME_SIZE; i++) g[i] = this.rng.gauss();
      return g;
    });
    this.startGeneration();
  }

  // O líder é o foguete 0: o melhor da geração anterior, copiado sem mudança.
  get leader(): Rocket {
    return this.rockets[0];
  }

  get running(): boolean {
    return this.rockets.some((r) => r.status === 'flying');
  }

  count(status: Rocket['status']): number {
    return this.rockets.reduce((n, r) => n + (r.status === status ? 1 : 0), 0);
  }

  startGeneration(): void {
    this.scenario = makeScenario(this.rng);
    this.spawn();
  }

  private spawn(): void {
    this.rockets = this.population.map((g) => new Rocket(g, this.scenario));
    this.elapsed = 0;
  }

  step(): void {
    for (const r of this.rockets) r.step(this.scenario, DT);
    this.elapsed += DT;
  }

  runToEnd(): void {
    while (this.running) this.step();
  }

  // Fecha a geração: dá nota, guarda a estatística e cria a próxima.
  finishGeneration(): GenerationStats {
    this.runToEnd();
    const extra = Array.from({ length: EXTRA_TRIALS }, () => makeScenario(this.rng));
    let best = 0;
    let sum = 0;
    for (const r of this.rockets) {
      let total = r.score(this.scenario);
      for (const sc of extra) {
        const twin = new Rocket(r.genome, sc);
        while (twin.status === 'flying') twin.step(sc, DT);
        total += twin.score(sc);
      }
      r.fitness = total / (EXTRA_TRIALS + 1);
      best = Math.max(best, r.fitness);
      sum += r.fitness;
    }
    const stats: GenerationStats = {
      generation: this.generation,
      landed: this.count('landed'),
      missed: this.count('missed'),
      crashed: this.count('crashed'),
      lost: this.count('lost'),
      best,
      average: sum / this.rockets.length,
    };
    this.history.push(stats);
    this.population = this.evolve();
    this.generation++;
    this.startGeneration();
    return stats;
  }

  private evolve(): Float64Array[] {
    const ranked = [...this.rockets].sort((a, b) => b.fitness - a.fitness);
    const next: Float64Array[] = ranked.slice(0, ELITE).map((r) => r.genome.slice());
    while (next.length < this.size) {
      const a = this.tournament();
      const b = this.tournament();
      const child = new Float64Array(GENOME_SIZE);
      for (let i = 0; i < GENOME_SIZE; i++) {
        child[i] = this.rng.next() < 0.5 ? a.genome[i] : b.genome[i];
        if (this.rng.next() < MUTATION_RATE) child[i] += this.rng.gauss() * MUTATION_SIZE;
        if (this.rng.next() < RESET_RATE) child[i] = this.rng.gauss();
      }
      next.push(child);
    }
    return next;
  }

  private tournament(): Rocket {
    let best = this.rockets[this.rng.int(this.rockets.length)];
    for (let i = 1; i < TOURNAMENT; i++) {
      const c = this.rockets[this.rng.int(this.rockets.length)];
      if (c.fitness > best.fitness) best = c;
    }
    return best;
  }

  // Foto do estado no começo de uma geração. Restaurar repete a geração igual.
  snapshot(): Snapshot {
    return {
      rngState: this.rng.state,
      population: this.population.map((g) => g.slice()),
      generation: this.generation,
      historyLength: this.history.length,
      scenario: { ...this.scenario },
    };
  }

  exportState(): TrainerState {
    return {
      rngState: this.rng.state,
      population: this.population.map((g) => g.slice()),
      generation: this.generation,
      history: this.history.map((h) => ({ ...h })),
      scenario: { ...this.scenario },
    };
  }

  importState(s: TrainerState): void {
    this.rng.state = s.rngState;
    this.population = s.population.map((g) => g.slice());
    this.generation = s.generation;
    this.history = s.history.map((h) => ({ ...h }));
    this.scenario = { ...s.scenario };
    this.spawn();
  }

  // Atualização leve do modo Turbo: só o que a tela mostra (geração, gráfico e cérebro do líder).
  applyProgress(p: TurboProgress): void {
    this.generation = p.generation;
    this.history.push(...p.history);
    this.population[0] = p.leader;
    this.rockets[0] = new Rocket(p.leader, this.scenario);
  }

  static fromState(s: TrainerState): Trainer {
    const t = new Trainer(0, s.population.length);
    t.importState(s);
    return t;
  }

  restore(s: Snapshot): void {
    this.rng.state = s.rngState;
    this.population = s.population.map((g) => g.slice());
    this.generation = s.generation;
    this.history.length = s.historyLength;
    this.scenario = { ...s.scenario };
    this.spawn();
  }
}
