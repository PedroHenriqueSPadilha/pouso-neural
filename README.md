# Pouso Neural

Foguetes que aprendem a pousar sozinhos, direto no navegador.

Cada foguete é controlado por uma rede neural pequena. Na primeira geração os pesos são aleatórios e quase todos explodem. A cada geração, os que chegaram mais perto de um pouso bom viram pais da próxima. Depois de algumas dezenas de gerações, a maioria acerta a plataforma.

Não existe nenhuma regra de pouso no código: os foguetes só recebem uma nota no fim de cada tentativa.

Feito em **TypeScript e Canvas**, sem biblioteca de IA nem de física.

## Rodar

```bash
npm install
npm run dev          # abre a simulação em http://localhost:5173
```

Na tela dá para mudar a velocidade (1x, 3x, 10x e Turbo) e recomeçar do zero com outra semente. A semente vai na URL (`?seed=7`) e repete o treino igual.

O **Bit**, o robozinho no topo, vai explicando o que está acontecendo. No modo Turbo as gerações passam rápido demais para mostrar o voo, então a tela mostra só o contador e o gráfico.

## Como funciona

**O foguete.** Física simples em 2D: gravidade, motor principal (empuxo na direção do foguete), propulsores laterais (giro) e combustível limitado. Pousar exige tocar o chão em cima da plataforma, em pé e devagar (até 4 m/s na vertical, 2,5 m/s na horizontal e 17° de inclinação).

**A rede neural** (`src/sim/nn.ts`). Escrita à mão, sem backpropagation:

| Entradas (8) | Oculta | Saídas (2) |
|---|---|---|
| distância horizontal até a plataforma, altura, velocidade X, velocidade Y, seno e cosseno da inclinação, velocidade de giro, combustível | 10 neurônios, `tanh` | força do motor (`sigmoid`), giro para a esquerda ou para a direita (`tanh`) |

São 112 pesos por foguete.

**A evolução** (`src/sim/trainer.ts`). Algoritmo genético com 120 foguetes por geração:

1. Todos voam no mesmo cenário, sorteado a cada geração (a plataforma e a largada mudam de lugar).
2. Cada foguete também é testado, sem tela, em mais dois cenários. A nota final é a média dos três, para não premiar quem só teve sorte.
3. Os 6 melhores passam para a próxima geração sem mudança (o "líder" na tela é o melhor da geração anterior).
4. O resto nasce de dois pais escolhidos por torneio, com cruzamento uniforme e mutações pequenas nos pesos.

**O modo Turbo** (`src/sim/worker.ts`) roda o treino num Web Worker. Cada geração leva cerca de 180 ms de cálculo, e na mesma linha de execução da tela isso travava o desenho; no Worker a tela segue a 60 quadros por segundo e só recebe o estado de tempos em tempos.

**A nota** (`Rocket.score`). Pousar na plataforma vale mais que tudo (e sobra de combustível ainda soma). Abaixo disso, em ordem: pousar inteiro fora da plataforma, bater devagar perto dela, bater rápido, sair voando ou ficar pairando até o tempo acabar. Bater devagar valer mais que bater rápido é o que ensina a frear nas primeiras gerações.

## Treino sem tela

Mede em quantas gerações uma semente aprende:

```bash
npm run treinar -- 7 150    # semente 7, 150 gerações
```

## Gravar o vídeo

```bash
npm run video               # gera video/pouso-neural.webm
npm run capa                # gera video/capa.png (a tela final, para usar de capa)
SEED=11 npm run video       # outra semente (o padrão é 3)
```

O script abre o build no Chromium sem janela, calcula um quadro de cada vez e manda para o ffmpeg (usa o do sistema ou o que vem com o Playwright). O roteiro do vídeo está em `src/video/director.ts`.

## Publicar

O build é estático (`npm run build` gera a pasta `dist`), então funciona no GitHub Pages, na Vercel ou na Netlify.

Para o GitHub Pages já existe o workflow `.github/workflows/deploy.yml`: no repositório, abra **Settings > Pages**, escolha **GitHub Actions** em *Source*, e cada push na `main` publica o site.

## Estrutura

```
src/sim/       física, rede neural e algoritmo genético (sem nada de tela)
src/render/    desenho no Canvas
src/video/     roteiro do vídeo
scripts/       treino sem tela e gravação do vídeo
```
