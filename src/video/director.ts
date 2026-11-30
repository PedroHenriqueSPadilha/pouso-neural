import type { Frame, Renderer } from '../render/draw.ts';
import { Narrator } from '../render/narrator.ts';
import type { Trainer } from '../sim/trainer.ts';

// Roteiro do vídeo, quadro a quadro (30 por segundo).
// A simulação anda 1/60 s por passo, então 2 passos por quadro = tempo real.
const REALTIME = 2;

interface Scene {
  t: Trainer;
  r: Renderer;
  n: Narrator;
}

function* frame(c: Scene, f: Omit<Frame, 'say'> = {}, steps = 0): Generator<void> {
  for (let k = 0; k < steps; k++) c.t.step();
  c.r.draw(c.t, { ...f, say: c.n.frame() });
  c.n.tick();
  yield;
}

// O Bit fala uma frase e espera ela ser lida.
function* talk(c: Scene, text: string, readFrames: number, f: Omit<Frame, 'say'> = {}, steps = 0): Generator<void> {
  c.n.say(text);
  while (!c.n.read(readFrames)) yield* frame(c, f, steps);
}

// Mostra uma geração voando enquanto o Bit comenta.
function* play(c: Scene, steps: number, lines: string[], maxSeconds: number): Generator<void> {
  let next = 0;
  c.n.say(lines[next++]);
  const maxFrames = Math.round(maxSeconds * 30);
  for (let f = 0; c.t.running && f < maxFrames; f++) {
    if (next < lines.length && c.n.read(45)) c.n.say(lines[next++]);
    yield* frame(c, {}, steps);
  }
  c.t.runToEnd();
  while (!c.n.read(25)) yield* frame(c, {}, REALTIME);
}

// Avança gerações sem mostrar o voo (cada geração começa num lugar diferente,
// então mostrar os foguetes pareceria teletransporte). Para na primeira geração
// que atende à condição e a restaura do começo, para ela ser mostrada igual.
function* fastForward(c: Scene, text: string, wanted: (landed: number) => boolean, limit: number): Generator<void> {
  c.n.say(text);
  for (let skipped = 0; skipped < limit; skipped++) {
    const snap = c.t.snapshot();
    c.t.runToEnd();
    if (wanted(c.t.count('landed'))) {
      c.t.restore(snap);
      break;
    }
    c.t.finishGeneration();
    const frames = skipped < 30 ? 3 : 1;
    for (let i = 0; i < frames; i++) yield* frame(c, { timelapse: true });
  }
  while (!c.n.read(40)) yield* frame(c, { timelapse: true });
}

export function* videoScript(t: Trainer, r: Renderer): Generator<void> {
  const c: Scene = { t, r, n: new Narrator() };
  const total = t.rockets.length;
  const landed = () => t.count('landed');

  yield* talk(c, `Oi, eu sou o Bit! Aqui tem ${total} foguetes, e nenhum deles sabe pousar.`, 40);
  yield* talk(c, 'A missão é descer devagar, em pé, em cima da plataforma laranja.', 40);
  yield* talk(c, 'Cada foguete tem uma rede neural no lugar do cérebro, e ela começa com pesos aleatórios.', 45);

  yield* play(c, 4, ['Geração 1. Valendo!', 'Sem treino nenhum, cada um faz uma coisa diferente.'], 9);
  yield* talk(
    c,
    landed() === 0 ? 'Nenhum pousou. Normal: ninguém ensinou nada a eles.' : `Só ${landed()} pousou, e foi sorte. Ninguém ensinou nada a eles.`,
    50, {}, REALTIME,
  );
  t.finishGeneration();

  yield* talk(c, 'Agora entra a evolução: cada tentativa ganha uma nota, e os melhores viram pais da próxima geração.', 55, { timelapse: true });
  yield* fastForward(c, 'Vou acelerar. Cada barra no gráfico lá embaixo é uma geração inteira.', (n) => n >= 6, 400);

  yield* play(c, 4, [`Geração ${t.generation}. Olha aí os primeiros pousos chegando!`], 8);
  yield* talk(c, `${landed()} de ${total} pousaram. Pouco, mas eles descobriram sozinhos que precisam frear.`, 55, {}, REALTIME);
  t.finishGeneration();

  yield* fastForward(
    c,
    'Detalhe: a plataforma muda de lugar a cada geração. Não dá para decorar o caminho, tem que aprender a pousar.',
    (n) => n >= total * 0.7,
    600,
  );

  yield* play(c, REALTIME, [`Geração ${t.generation}. Agora repara como eles descem.`, 'Freiam lá no alto, se alinham com a plataforma e tocam devagar.'], 16);
  yield* talk(c, `${landed()} de ${total} na plataforma! E não existe nenhuma regra de pouso no código.`, 60, {}, REALTIME);

  yield* talk(c, 'Quer ver ao vivo? O link está no post. Até a próxima!', 75, {
    overlay: {
      title: 'Pouso Neural',
      lines: ['Rede neural + algoritmo genético', 'TypeScript e Canvas, sem biblioteca de IA'],
      small: 'Pedro Henrique',
    },
  });
}
