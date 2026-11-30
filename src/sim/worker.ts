// Treino do modo Turbo, fora da linha de execução da tela.
// Cada geração leva cerca de 180 ms; aqui ela pode demorar sem travar o desenho.
// Durante o Turbo só vai para a tela o que ela mostra; o estado completo volta no fim.
import { Trainer, type TrainerState } from './trainer.ts';

type Message = { type: 'start'; state: TrainerState } | { type: 'stop' };

let trainer: Trainer | null = null;
let running = false;
let sent = 0;

function loop(): void {
  if (!running || !trainer) return;
  trainer.finishGeneration();
  postMessage({
    kind: 'progress',
    progress: {
      generation: trainer.generation,
      history: trainer.history.slice(sent),
      leader: trainer.population[0],
    },
  });
  sent = trainer.history.length;
  setTimeout(loop, 0);
}

onmessage = (e: MessageEvent<Message>) => {
  if (e.data.type === 'start') {
    trainer = Trainer.fromState(e.data.state);
    sent = trainer.history.length;
    running = true;
    loop();
  } else {
    running = false;
    if (trainer) postMessage({ kind: 'final', state: trainer.exportState() });
  }
};
