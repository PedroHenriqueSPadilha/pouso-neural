import './style.css';
import { Renderer } from './render/draw.ts';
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

function newSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

// Modo de gravação: o script de vídeo pede um quadro de cada vez.
async function startVideo(seed: number): Promise<void> {
  document.body.classList.add('video');
  await document.fonts.load(`700 30px "Ubuntu Sans"`).catch(() => undefined);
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
  });

  const loop = () => {
    if (speed === 0) {
      trainer.finishGeneration();
      renderer.draw(trainer);
    } else if (trainer.running) {
      for (let i = 0; i < speed; i++) trainer.step();
      renderer.draw(trainer);
    } else {
      // Mostra o resultado por um instante antes da próxima geração.
      trainer.step();
      const n = trainer.count('landed');
      renderer.draw(trainer, { caption: `Geração ${trainer.generation}: ${n} de ${trainer.rockets.length} pousaram.` });
      if (++pause >= (speed >= 10 ? 12 : 50)) {
        pause = 0;
        trainer.finishGeneration();
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

const seed = Number(params.get('seed') ?? newSeed());
if (params.has('video')) void startVideo(seed);
else startApp(seed);
