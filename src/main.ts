import './style.css';
import { Renderer } from './render/draw.ts';
import { type Gesture, type Mood, Narrator } from './render/narrator.ts';
import { Trainer, type TrainerState, type TurboProgress } from './sim/trainer.ts';
import { videoScript } from './video/director.ts';

declare global {
  interface Window {
    __video?: { frame(): string | null };
    __capa?: () => string;
  }
}

const params = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#tela')!;
const renderer = new Renderer(canvas);

// Dicas que o Bit fala durante o voo. Cada uma confere com o código (sim/ e render/).
const TIPS = [
  'A cada instante, cada foguete decide sozinho quanta força pôr no motor e para que lado girar.',
  'O "líder" é o melhor da geração passada, copiado sem nenhuma mudança.', // só vale da geração 2 em diante
  'No painel "Cérebro do líder" dá para ver a rede pensando. Laranja é peso positivo, azul é negativo.',
  'A plataforma e o ponto de largada mudam a cada geração, então ninguém consegue decorar o caminho.',
  'Bater devagar vale mais nota que bater rápido. É o primeiro passo para eles aprenderem a frear.',
  'A nota de cada foguete é a média de 3 voos em cenários diferentes, para não premiar quem só teve sorte.',
];
const DICA_DO_LIDER = 1;

// "1 de 120 pousou", "5 de 120 pousaram"
function pousaram(n: number, total: number): string {
  return `${n} de ${total} ${n === 1 ? 'pousou' : 'pousaram'}`;
}

function newSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

function resultLine(t: Trainer): [string, Mood, Gesture] {
  const n = t.count('landed');
  const total = t.rockets.length;
  const rate = n / total;
  if (n === 0) return [`Geração ${t.generation}: nenhum pousou. Mesmo assim, os de nota mais alta viram os pais da próxima.`, 'sad', 'shrug'];
  if (rate < 0.3) return [`${pousaram(n, total)}. Os de nota mais alta misturam os pesos e passam adiante, com pequenas mutações.`, 'happy', 'explain'];
  if (rate < 0.7) return [`${pousaram(n, total)}! A evolução está funcionando.`, 'happy', 'point'];
  return [`${pousaram(n, total)}! Ninguém programou como pousar: eles aprenderam.`, 'happy', 'cheer'];
}

// Modo de gravação: o script de vídeo pede um quadro de cada vez.
async function startVideo(seed: number): Promise<void> {
  document.body.classList.add('video');
  await document.fonts.load(`600 27px "Ubuntu Sans"`).catch(() => undefined);
  // A foto do autor só existe na máquina de quem grava (pasta video/, fora do git).
  const photo = new Image();
  photo.src = 'autor.jpg';
  const hasPhoto = await photo.decode().then(() => true, () => false);
  const trainer = new Trainer(seed);
  const script = videoScript(trainer, renderer, hasPhoto ? photo : undefined);

  // Capa do vídeo: a tela final completa, com uma fala que puxa o clique.
  window.__capa = () => {
    const text = 'Ninguém ensinou esses foguetes a pousar. Eles aprenderam sozinhos!';
    renderer.draw(trainer, {
      say: { text, shown: text.length, mood: 'happy', gesture: 'wave' },
      ending: {
        k: 400,
        generations: Number(params.get('ger') ?? 139),
        firstLanded: 0,
        lastLanded: Number(params.get('pousos') ?? 84),
        total: trainer.rockets.length,
        photo: hasPhoto ? photo : undefined,
      },
    });
    return canvas.toDataURL('image/png');
  };
  window.__video = {
    frame() {
      if (script.next().done) return null;
      return canvas.toDataURL('image/jpeg', 0.94);
    },
  };
}

// Tela larga (computador): layout deitado, ocupando a janela inteira.
// Tela estreita (celular): layout em pé, o mesmo do vídeo.
function fitLayout(): void {
  const wide = innerWidth >= 900 && innerWidth / innerHeight >= 1.15;
  document.body.classList.toggle('paisagem', wide);
  if (wide) renderer.setLayout('landscape', innerWidth, innerHeight, devicePixelRatio || 1);
  else if (renderer.mode !== 'portrait') renderer.setLayout('portrait');
}

function startApp(seed: number): void {
  fitLayout();
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(fitLayout, 120);
  });
  let trainer = new Trainer(seed);
  let speed = 1; // passos por quadro; 0 = turbo
  let pause = 0;
  let shownGen = 0;
  let tip = 0;
  let frameCount = 0;
  const bit = new Narrator();
  const seedLabel = document.querySelector<HTMLSpanElement>('#semente')!;
  seedLabel.textContent = String(seed);

  // Turbo: o treino roda num Web Worker e a tela só recebe o estado de tempos em tempos.
  let waitingWorker = false;
  const makeWorker = () => {
    const w = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ kind: 'progress'; progress: TurboProgress } | { kind: 'final'; state: TrainerState }>) => {
      if (e.data.kind === 'progress') {
        if (!waitingWorker) trainer.applyProgress(e.data.progress);
      } else {
        trainer.importState(e.data.state);
        waitingWorker = false;
      }
    };
    return w;
  };
  let worker = makeWorker();

  const setSpeed = (next: number) => {
    if (next === 0 && speed !== 0) {
      worker.postMessage({ type: 'start', state: trainer.exportState() });
    } else if (next !== 0 && speed === 0) {
      waitingWorker = true;
      worker.postMessage({ type: 'stop' });
    }
    speed = next;
    pause = 0;
  };

  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSpeed(Number(btn.dataset.speed));
      document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('ativo', b === btn));
    });
  });
  document.querySelector('#reiniciar')!.addEventListener('click', () => {
    const s = newSeed();
    worker.terminate();
    worker = makeWorker();
    waitingWorker = false;
    trainer = new Trainer(s);
    seedLabel.textContent = String(s);
    pause = 0;
    shownGen = 0;
    if (speed === 0) worker.postMessage({ type: 'start', state: trainer.exportState() });
  });

  const narrate = () => {
    if (speed === 0) {
      bit.say('Modo turbo: várias gerações por segundo, sem mostrar o voo. Acompanha o gráfico de pousos!', 'happy', 'point');
    } else if (!trainer.running) {
      bit.say(...resultLine(trainer));
    } else if (trainer.generation !== shownGen) {
      shownGen = trainer.generation;
      if (trainer.generation === 1) {
        bit.say(`Oi, eu sou o Bit! Estes ${trainer.rockets.length} foguetes vão aprender a pousar sozinhos. Geração 1, valendo!`, 'happy', 'wave');
      } else {
        bit.say(`Geração ${trainer.generation}. Valendo!`, 'surprised', 'point');
      }
    } else if (bit.read(90)) {
      // Na geração 1 ainda não existe "melhor da geração passada": o líder é só um foguete qualquer.
      if (tip % TIPS.length === DICA_DO_LIDER && trainer.generation === 1) tip++;
      bit.say(TIPS[tip++ % TIPS.length], 'neutral', 'explain');
    }
  };

  const loop = () => {
    narrate();
    if (speed === 0 || waitingWorker) {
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
    // O Bit foi calibrado para 30 quadros por segundo (o do vídeo); a tela roda a 60.
    if (++frameCount % 2 === 0) bit.tick();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

const seed = Number(params.get('seed') ?? newSeed());
if (params.has('video')) void startVideo(seed);
else startApp(seed);
