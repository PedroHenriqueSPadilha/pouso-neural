import type { Frame, Renderer } from '../render/draw.ts';
import { type Gesture, type Mood, Narrator } from '../render/narrator.ts';
import type { Trainer } from '../sim/trainer.ts';

// Roteiro do vídeo, quadro a quadro (30 por segundo).
// A simulação anda 1/60 s por passo, então 2 passos por quadro = tempo real.
const REALTIME = 2;

interface Scene {
  t: Trainer;
  r: Renderer;
  n: Narrator;
}

type Line = [text: string, mood?: Mood, gesture?: Gesture];

interface TalkOptions {
  read?: number; // quadros de leitura depois de terminar de digitar
  frame?: Omit<Frame, 'say'>;
  steps?: number; // passos de simulação por quadro enquanto fala
}

function* frame(c: Scene, f: Omit<Frame, 'say'> = {}, steps = 0): Generator<void> {
  for (let k = 0; k < steps; k++) c.t.step();
  c.r.draw(c.t, { ...f, say: c.n.frame() });
  c.n.tick();
  yield;
}

// O Bit fala uma frase e espera ela ser lida.
function* talk(c: Scene, [text, mood, gesture]: Line, o: TalkOptions = {}): Generator<void> {
  c.n.say(text, mood, gesture);
  while (!c.n.read(o.read ?? 45)) yield* frame(c, o.frame, o.steps ?? 0);
}

// Mostra uma geração voando enquanto o Bit comenta.
function* play(c: Scene, steps: number, lines: Line[], maxSeconds: number): Generator<void> {
  let next = 0;
  const sayNext = () => {
    const [text, mood, gesture] = lines[next++];
    c.n.say(text, mood, gesture);
  };
  sayNext();
  const maxFrames = Math.round(maxSeconds * 30);
  for (let f = 0; c.t.running && f < maxFrames; f++) {
    if (next < lines.length && c.n.read(45)) sayNext();
    yield* frame(c, {}, steps);
  }
  c.t.runToEnd();
  while (!c.n.read(25)) yield* frame(c, {}, REALTIME);
}

// Avança gerações sem mostrar o voo (cada geração começa num lugar diferente,
// então mostrar os foguetes pareceria teletransporte). Para na primeira geração
// que atende à condição e a restaura do começo, para ela ser mostrada igual.
function* fastForward(c: Scene, line: Line, wanted: (landed: number) => boolean, limit: number): Generator<void> {
  c.n.say(...line);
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

export function* videoScript(t: Trainer, r: Renderer, photo?: CanvasImageSource): Generator<void> {
  const c: Scene = { t, r, n: new Narrator() };
  const total = t.rockets.length;
  const landed = () => t.count('landed');

  yield* talk(c, [`Oi, eu sou o Bit! Aqui tem ${total} foguetes, e nenhum deles sabe pousar.`, 'happy', 'wave'], { read: 40 });
  yield* talk(c, ['A missão é descer devagar, em pé, em cima da plataforma laranja.', 'neutral', 'point'], { read: 40 });
  yield* talk(c, ['Cada foguete tem uma rede neural no lugar do cérebro, e ela começa com pesos aleatórios.', 'thinking', 'explain']);

  yield* play(c, 4, [
    ['Geração 1. Valendo!', 'surprised', 'cheer'],
    ['Sem treino nenhum, cada um faz uma coisa diferente.', 'thinking', 'think'],
  ], 9);
  const first = landed();
  yield* talk(
    c,
    [
      first === 0
        ? 'Nenhum pousou. Normal: ninguém ensinou nada a eles.'
        : `Só ${first} ${first === 1 ? 'pousou' : 'pousaram'}, e foi sorte. Ninguém ensinou nada a eles.`,
      'sad',
      'shrug',
    ],
    { read: 50, steps: REALTIME },
  );
  t.finishGeneration();

  yield* talk(c, ['Agora entra a evolução: cada tentativa ganha uma nota, e os melhores viram pais da próxima geração.', 'neutral', 'explain'], {
    read: 55,
    frame: { timelapse: true },
  });
  yield* fastForward(c, ['Vou acelerar. Cada barra no gráfico lá embaixo é uma geração inteira.', 'happy', 'point'], (n) => n >= 6, 400);

  yield* play(c, 4, [[`Geração ${t.generation}. Olha aí os primeiros pousos chegando!`, 'surprised', 'point']], 8);
  yield* talk(c, [`${landed()} de ${total} pousaram. Pouco, mas eles descobriram sozinhos que precisam frear.`, 'happy', 'explain'], {
    read: 55,
    steps: REALTIME,
  });
  t.finishGeneration();

  yield* fastForward(
    c,
    ['Detalhe: a plataforma muda de lugar a cada geração. Não dá para decorar o caminho, tem que aprender a pousar.', 'thinking', 'explain'],
    (n) => n >= total * 0.7,
    600,
  );

  yield* play(c, REALTIME, [
    [`Geração ${t.generation}. Agora repara como eles descem.`, 'neutral', 'point'],
    ['Eles freiam, se alinham com a plataforma e tocam devagar.', 'happy', 'explain'],
  ], 16);
  const last = landed();
  yield* talk(c, [`${last} de ${total} na plataforma! E ninguém escreveu no código como pousar: eles só recebem uma nota.`, 'happy', 'cheer'], {
    read: 60,
    steps: REALTIME,
  });

  // Tela final.
  c.n.say('Gostou? Testa ao vivo, o link está no post. Até a próxima!', 'happy', 'wave');
  const generations = t.generation;
  for (let k = 0; k < 170; k++) {
    yield* frame(c, { ending: { k, generations, firstLanded: first, lastLanded: last, total, photo } });
  }
}
