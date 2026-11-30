// Grava o vídeo do treino: abre o build no Chromium sem janela, pede um quadro
// de cada vez e manda para o ffmpeg. Como cada quadro é calculado (e não filmado),
// o vídeo sai liso mesmo que o computador seja lento.
//
// Uso: npm run video            (semente padrão)
//      SEED=42 npm run video    (outra semente)
//      FFMPEG=/caminho/ffmpeg   (se o ffmpeg não estiver no PATH)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright';

const SEED = Number(process.env.SEED ?? 3);
const OUT = process.env.OUT ?? 'video/pouso-neural.webm';
const DIST = new URL('../dist/', import.meta.url).pathname;
const VIDEO_DIR = new URL('../video/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };

function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  if (spawnSync('ffmpeg', ['-version']).status === 0) return 'ffmpeg';
  // O Playwright traz um ffmpeg próprio com VP9.
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('ffmpeg-')).sort().reverse() : [];
  for (const d of dirs) {
    const bin = join(cache, d, 'ffmpeg-linux');
    if (existsSync(bin)) return bin;
  }
  throw new Error('ffmpeg não encontrado. Instale o ffmpeg ou defina FFMPEG=/caminho.');
}

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    let file = join(DIST, path === '/' ? 'index.html' : path);
    // Arquivos só da gravação (como a foto do autor) ficam em video/, fora do git.
    if (!existsSync(file)) file = join(VIDEO_DIR, path);
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const { port } = server.address();

mkdirSync('video', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });

if (process.env.CAPA) {
  // Só a capa (npm run capa). Não abre o ffmpeg, para não mexer no vídeo.
  await page.goto(`http://127.0.0.1:${port}/?video=1&seed=${SEED}&ger=${process.env.GER ?? 139}&pousos=${process.env.POUSOS ?? 84}`);
  await page.waitForFunction(() => window.__capa !== undefined);
  const png = await page.evaluate(() => window.__capa());
  await writeFile('video/capa.png', Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'));
  console.log('Pronto: video/capa.png');
  await browser.close();
  server.close();
  process.exit(0);
}

const ffmpeg = spawn(
  findFfmpeg(),
  [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', 'pipe:0',
    '-c:v', 'libvpx-vp9', '-b:v', '6M', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1',
    '-pix_fmt', 'yuv420p', OUT,
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);

await page.goto(`http://127.0.0.1:${port}/?video=1&seed=${SEED}`);
await page.waitForFunction(() => window.__video !== undefined);

const started = Date.now();
let frames = 0;
for (;;) {
  const data = await page.evaluate(() => window.__video.frame());
  if (!data) break;
  if (!ffmpeg.stdin.write(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))) await once(ffmpeg.stdin, 'drain');
  frames++;
  if (frames % 150 === 0) console.log(`${frames} quadros (${(frames / 30).toFixed(0)} s de vídeo)`);
}

ffmpeg.stdin.end();
const [code] = await once(ffmpeg, 'close');
await browser.close();
server.close();
if (code !== 0) throw new Error(`ffmpeg saiu com código ${code}`);
console.log(`Pronto: ${OUT}, ${frames} quadros (${(frames / 30).toFixed(1)} s), em ${((Date.now() - started) / 1000).toFixed(0)} s.`);
