import type { Frame, Renderer } from '../render/draw.ts';
import type { Trainer } from '../sim/trainer.ts';

// Roteiro do vídeo, quadro a quadro (30 por segundo).
// A simulação anda 1/60 s por passo, então 2 passos por quadro = tempo real.
const REALTIME = 2;

function result(t: Trainer): string {
  const n = t.count('landed');
  const total = t.rockets.length;
  if (n === 0) return 'Resultado: nenhum pousou.';
  if (n === 1) return `Resultado: 1 de ${total} pousou.`;
  return `Resultado: ${n} de ${total} pousaram.`;
}

function* hold(t: Trainer, r: Renderer, frames: number, f: Frame, animate = false): Generator<void> {
  for (let i = 0; i < frames; i++) {
    if (animate) for (let k = 0; k < REALTIME; k++) t.step();
    r.draw(t, f);
    yield;
  }
}

function* play(t: Trainer, r: Renderer, stepsPerFrame: number, caption: string, maxSeconds: number, resultFrames: number): Generator<void> {
  const maxFrames = Math.round(maxSeconds * 30);
  for (let f = 0; t.running && f < maxFrames; f++) {
    for (let k = 0; k < stepsPerFrame && t.running; k++) t.step();
    r.draw(t, { caption });
    yield;
  }
  t.runToEnd();
  yield* hold(t, r, resultFrames, { caption: result(t) }, true);
  t.finishGeneration();
}

// Avança gerações sem mostrar o voo, até achar uma que atenda à condição.
// A geração escolhida é restaurada do começo para ser mostrada igual ao que aconteceu.
function* fastForward(t: Trainer, r: Renderer, wanted: (landed: number) => boolean, limit: number): Generator<void> {
  for (let skipped = 0; skipped < limit; skipped++) {
    const snap = t.snapshot();
    t.runToEnd();
    if (wanted(t.count('landed'))) {
      t.restore(snap);
      return;
    }
    t.finishGeneration();
    const frames = skipped < 30 ? 2 : 1;
    yield* hold(t, r, frames, { caption: `Evoluindo sem parar... geração ${t.generation}` });
  }
}

export function* videoScript(t: Trainer, r: Renderer): Generator<void> {
  const total = t.rockets.length;

  yield* hold(t, r, 96, {
    overlay: {
      title: `${total} foguetes.`,
      lines: ['Nenhum sabe pousar.', 'Cada um tem uma rede neural com pesos aleatórios.'],
      small: 'Será que aprendem sozinhos?',
    },
  });

  yield* play(t, r, 3, 'Geração 1: comandos aleatórios.', 9, 40);

  yield* fastForward(t, r, (n) => n >= 6, 400);
  yield* play(t, r, 4, `Geração ${t.generation}: os primeiros pousos.`, 8, 40);

  yield* fastForward(t, r, (n) => n >= total * 0.7, 600);
  yield* play(t, r, REALTIME, `Geração ${t.generation}: a maioria já acerta.`, 16, 66);

  yield* hold(t, r, 120, {
    overlay: {
      title: 'Ninguém ensinou.',
      lines: ['Não existe nenhuma regra de pouso no código.', 'Cada tentativa só recebe uma nota,', 'e os melhores viram pais da próxima geração.'],
    },
  });

  yield* hold(t, r, 105, {
    overlay: {
      title: 'Pouso Neural',
      lines: ['Rede neural + algoritmo genético', 'TypeScript e Canvas, sem biblioteca de IA'],
      small: 'Pedro Henrique',
    },
  });
}
