import './style.css';
import { Renderer } from './render/draw.ts';
import { Narrator } from './render/narrator.ts';
import { Trainer } from './sim/trainer.ts';
import { videoScript } from './video/director.ts';

declare global {
  interface Window {
    __video?: { frame(): string | null };
  }
}

const params = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#tela')!;
const renderer = new Renderer(canvas);

const TIPS = [
  'Cada foguete decide sozinho, a cada instante: força do motor e para que lado girar.',
  'O "líder" é o melhor da geração passada, copiado sem nenhuma mudança.',
  'Lá embaixo dá para ver o cérebro do líder trabalhando. Laranja é peso positivo, azul é negativo.',
  'A plataforma muda de lugar a cada geração, então ninguém consegue decorar o caminho.',
  'Bater devagar vale mais nota que bater rápido. É assim que eles aprendem a frear.',
];

function newSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

function resultLine(t: Trainer): string {
  const n = t.count('landed');
  const total = t.rockets.length;
  const rate = n / total;
  if (n === 0) return `Geração ${t.generation}: nenhum pousou. Os menos piores vão ter filhos mesmo assim.`;
  if (rate < 0.3) return `${n} de ${total} pousaram. Os melhores passam os pesos adiante, com pequenas mutações.`;
  if (rate < 0.7) return `${n} de ${total} pousaram! A evolução está funcionando.`;
  return `${n} de ${total} pousaram! Ninguém programou isso: eles aprenderam.`;
}

// Modo de gravação: o script de vídeo pede um quadro de cada vez.
async function startVideo(seed: number): Promise<void> {
  document.body.classList.add('video');
  await document.fonts.load(`600 27px "Ubuntu Sans"`).catch(() => undefined);
  const trainer = new Trainer(seed);
  const script = videoScript(trainer, renderer);
  window.__video = {
    frame() {
      if (script.next().done) return null;
      return canvas.toDataURL('image/jpeg', 0.94);
    },
  };
}

function startApp(seed: number): void {
  let trainer = new Trainer(seed);
  let speed = 1; // passos por quadro; 0 = turbo
  let pause = 0;
  let shownGen = 0;
  let tip = 0;
  const bit = new Narrator();
  const seedLabel = document.querySelector<HTMLSpanElement>('#semente')!;
  seedLabel.textContent = String(seed);

  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      speed = Number(btn.dataset.speed);
      document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('ativo', b === btn));
    });
  });
  document.querySelector('#reiniciar')!.addEventListener('click', () => {
    const s = newSeed();
    trainer = new Trainer(s);
    seedLabel.textContent = String(s);
    pause = 0;
    shownGen = 0;
  });

  const narrate = () => {
    if (speed === 0) {
      bit.say('Modo turbo: uma geração inteira a cada quadro. Acompanha o gráfico lá embaixo!');
    } else if (!trainer.running) {
      bit.say(resultLine(trainer));
    } else if (trainer.generation !== shownGen) {
      shownGen = trainer.generation;
      bit.say(
        trainer.generation === 1
          ? `Oi, eu sou o Bit! Estes ${trainer.rockets.length} foguetes vão aprender a pousar sozinhos. Geração 1, valendo!`
          : `Geração ${trainer.generation}. Valendo!`,
      );
    } else if (bit.read(90)) {
      bit.say(TIPS[tip++ % TIPS.length]);
    }
  };

  const loop = () => {
    narrate();
    if (speed === 0) {
      trainer.finishGeneration();
      renderer.draw(trainer, { timelapse: true, say: bit.frame() });
    } else if (trainer.running) {
      for (let i = 0; i < speed; i++) trainer.step();
      renderer.draw(trainer, { say: bit.frame() });
    } else {
      // Mostra o resultado até o Bit terminar de falar, antes da próxima geração.
      trainer.step();
      renderer.draw(trainer, { say: bit.frame() });
      pause++;
      if ((speed >= 10 && pause >= 12) || (speed < 10 && pause >= 40 && bit.read(40))) {
        pause = 0;
        trainer.finishGeneration();
      }
    }
    bit.tick();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

const seed = Number(params.get('seed') ?? newSeed());
if (params.has('video')) void startVideo(seed);
else startApp(seed);
