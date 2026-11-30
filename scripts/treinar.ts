// Treino sem tela, para medir em quantas gerações os foguetes aprendem.
// Uso: node scripts/treinar.ts [semente] [gerações]
import { Trainer } from '../src/sim/trainer.ts';

const seed = Number(process.argv[2] ?? 7);
const total = Number(process.argv[3] ?? 120);
const t = new Trainer(seed);
const start = performance.now();
let firstLanding = 0;
let firstHalf = 0;

for (let i = 0; i < total; i++) {
  const s = t.finishGeneration();
  if (!firstLanding && s.landed > 0) firstLanding = s.generation;
  if (!firstHalf && s.landed >= t.size / 2) firstHalf = s.generation;
  if (s.generation % 10 === 0 || s.generation <= 3) {
    const bar = '#'.repeat(Math.round((s.landed / t.size) * 40));
    console.log(`ger ${String(s.generation).padStart(3)}  pousaram ${String(s.landed).padStart(3)}  melhor ${s.best.toFixed(0).padStart(4)}  ${bar}`);
  }
}

const last = t.history.slice(-20);
const avg = last.reduce((n, s) => n + s.landed, 0) / last.length;
console.log(`semente ${seed}: 1º pouso na ger ${firstLanding || '-'}, metade pousando na ger ${firstHalf || '-'}, média das últimas 20: ${avg.toFixed(1)} de ${t.size}`);
console.log(`tempo: ${((performance.now() - start) / 1000).toFixed(1)} s`);
