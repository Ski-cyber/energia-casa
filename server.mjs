import { save, today } from './import.mjs';
import { parseTable } from './public/fasce.mjs';
import { sum } from './public/energy.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { demoData } from './demo.mjs';

const demo = process.argv.includes('--demo');
const port = Number(process.env.PORT ?? (demo ? 8788 : 8787));
const origin = `http://127.0.0.1:${port}`;
const files = new Map([
  ...['pdf.min.mjs','pdf.worker.min.mjs'].map(name=>['/'+name,['node_modules/pdfjs-dist/legacy/build/'+name,'text/javascript']]),
  ['/importa', ['public/importa.html', 'text/html']],
  ...['fasce','importa','analisi','strumenti','archivio'].map(name => ['/'+name+'.mjs', ['public/'+name+'.mjs','text/javascript']]),
  ['/', ['public/index.html', 'text/html']],
  ['/style.css', ['public/style.css', 'text/css']],
  ['/app.mjs', ['public/app.mjs', 'text/javascript']],
  ['/energy.mjs', ['public/energy.mjs', 'text/javascript']],
  ['/valle.svg', ['public/valle.svg', 'image/svg+xml']],
  ['/energia.svg', ['public/energia.svg', 'image/svg+xml']],
  ['/manifest.webmanifest', ['public/manifest.webmanifest', 'application/manifest+json']],
  ...[180, 192, 512].map(size => [`/energia-${size}.png`, [`public/energia-${size}.png`, 'image/png']]),
  ['/dati', ['private/bollette.json', 'application/json']],
]);

// Espone solo le risorse dell'app e il riepilogo, mai la cartella degli originali.
createServer(async (req, res) => {
  const file = files.get(req.url);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) {
    return res.writeHead(403).end();
  }
  // La demo non accede mai all'archivio personale.
  if (demo && req.url === '/dati' && req.method === 'GET') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(demoData()));
  }
  if (demo && (req.method !== 'GET' || req.url === '/importa')) return res.writeHead(404).end();
  if (req.url === '/fasce' && req.method === 'POST' && req.headers.origin === origin &&
      req.headers['content-type'] === 'text/plain' && Number(req.headers['content-length']) <= 250000) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    try {
      let text = '';
      for await (const chunk of req.setEncoding('utf8')) text += chunk;
      const rows = parseTable(text);
      const data = JSON.parse(await readFile('private/bollette.json','utf8'));
      const dates = Object.keys(rows);
      const curves = { ...data.meter.days, ...data.meter.recent?.days };
      const previous = data.octopus?.days ?? {};
      const overlaps = dates.filter(d => curves[d] || previous[d]);
      const matching = overlaps.filter(d => Math.abs(sum(rows[d]) - sum(curves[d] ?? previous[d])) <= 30);
      if (matching.length < 3 || matching.length < 0.9 * overlaps.length || dates.some(d => d >= today())) {
        return res.writeHead(400).end('Verifica la fornitura e includi almeno tre giorni conclusi già presenti.');
      }
      data.octopus = { ...data.octopus, days: { ...previous, ...rows }, imported: today(), source: 'manual' };
      await save(data);
      return res.end('Salvati ' + dates.length + ' giorni. Ricarica la dashboard.');
    } catch { return res.writeHead(400).end('Controlla la tabella e riprova.'); }
  }
  if (!file || req.method !== 'GET') return res.writeHead(404).end();
  try {
    const bytes = await readFile(new URL(file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Energia Casa · ' + origin));
