import './style.css';
import { Renderer } from './render/draw.ts';
import { type Gesture, type Mood, Narrator } from './render/narrator.ts';
import { Trainer } from './sim/trainer.ts';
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

function resultLine(t: Trainer): [string, Mood, Gesture] {
  const n = t.count('landed');
  const total = t.rockets.length;
  const rate = n / total;
  if (n === 0) return [`Geração ${t.generation}: nenhum pousou. Os menos piores vão ter filhos mesmo assim.`, 'sad', 'shrug'];
  if (rate < 0.3) return [`${n} de ${total} pousaram. Os melhores passam os pesos adiante, com pequenas mutações.`, 'happy', 'explain'];
  if (rate < 0.7) return [`${n} de ${total} pousaram! A evolução está funcionando.`, 'happy', 'point'];
  return [`${n} de ${total} pousaram! Ninguém programou isso: eles aprenderam.`, 'happy', 'cheer'];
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
      bit.say('Modo turbo: uma geração inteira a cada quadro. Acompanha o gráfico lá embaixo!', 'happy', 'point');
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
      bit.say(TIPS[tip++ % TIPS.length], 'neutral', 'explain');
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
    // O Bit foi calibrado para 30 quadros por segundo (o do vídeo); a tela roda a 60.
    if (++frameCount % 2 === 0) bit.tick();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

const seed = Number(params.get('seed') ?? newSeed());
if (params.has('video')) void startVideo(seed);
else startApp(seed);
