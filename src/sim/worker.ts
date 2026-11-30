// Treino do modo Turbo, fora da linha de execução da tela.
// Cada geração leva cerca de 180 ms; aqui ela pode demorar sem travar o desenho.
import { Trainer, type TrainerState } from './trainer.ts';

type Message = { type: 'start'; state: TrainerState } | { type: 'stop' };

let trainer: Trainer | null = null;
let running = false;

function loop(): void {
  if (!running || !trainer) return;
  const until = performance.now() + 120;
  do trainer.finishGeneration();
  while (performance.now() < until);
  postMessage({ state: trainer.exportState(), final: false });
  setTimeout(loop, 0);
}

onmessage = (e: MessageEvent<Message>) => {
  if (e.data.type === 'start') {
    trainer = Trainer.fromState(e.data.state);
    running = true;
    loop();
  } else {
    running = false;
    if (trainer) postMessage({ state: trainer.exportState(), final: true });
  }
};
