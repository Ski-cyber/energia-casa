import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile, rename, writeFile, readdir, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { averages, period, shift } from './public/energy.mjs';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

// I due formati del portale usano il punto o la virgola. Si lavora in Wh interi.
function wh(raw) {
  check(/^\d+(?:[.,]\d{1,3})?$/.test(raw), 'Misura assente o non valida');
  return Math.round(Number(raw.replace(',', '.')) * 1000);
}

function iso(raw) {
  check(/^\d{2}\/\d{2}\/\d{4}$/.test(raw), 'Formato data non valido');
  const key = raw.split('/').reverse().join('-');
  check(new Date(key).toISOString().slice(0, 10) === key, 'Data impossibile');
  return key;
}

function table(csv) {
  // Nei tracciati supportati nessun campo contiene separatori interni.
  return csv.trim().split(/\r?\n/).map(line => line.split(';').map(s => s.replace(/^"|"$/g, '').trim()));
}

const endOfMonth = key => key + '-' + averages(key, 0).days;

export function importMeter(curve, monthly, end) {
  const keys = period(end);
  const start = endOfMonth(shift(keys[0], -1));
  const stop = endOfMonth(end);
  const registers = new Map();
  // Le tabelle del portale possono fermarsi prima dell'ultimo giorno del mese.
  for (const csv of monthly) {
    const rows = new Map(table(csv).map(([field, ...values]) => [field, values]));
    check(rows.has('Data lettura'), 'Usare la tabella Letture, non Consumi');
    rows.get('Data lettura').forEach((raw, i) => {
      const day = iso(raw);
      if (day < start || day > stop || day !== endOfMonth(day.slice(0, 7))) return;
      const total = ['Fascia unica', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6']
        .reduce((sum, field) => sum + wh(rows.get(field)?.[i]), 0);
      check(!registers.has(day) || registers.get(day) === total, 'Registri mensili discordanti');
      registers.set(day, total);
    });
  }

  const { days, audit, recent } = parseCurves(curve, start, stop, registers);
  const months = {};
  for (const key of keys) {
    const before = registers.get(endOfMonth(shift(key, -1)));
    const after = registers.get(endOfMonth(key));
    check(before != null && after >= before, 'Controllare le letture di fine mese per ' + key);
    months[key] = (after - before) / 1000;
  }
  return { months, days, audit, recent };
}

function parseCurves(curve, start, stop, registers) {
  const records = new Map();
  const audit = { duplicates: 0, corrections: 0, excluded: {} };
  const recent = { days: {}, audit: { duplicates: 0, corrections: 0, excluded: {} } };

  const [header, ...lines] = table(curve);
  const column = name => {
    const i = header.indexOf(name);
    check(i >= 0, 'Colonna mancante ' + name);
    return i;
  };
  const quarters = Array.from({ length: 96 }, (_, i) => column('ea' + (i + 1)));
  const bands = Array.from({ length: 6 }, (_, i) => column('lettura_f' + (i + 1)));
  const pod = column('pod');
  check(lines[0]?.[pod] && lines.every(row => row[pod] === lines[0][pod]), 'Attesa una sola fornitura');
  for (const row of lines) {
    check(row.length === header.length, 'Riga CSV incompleta');
    const day = iso(row[column('data_lettura')]);
    if (day < start) continue;
    const log = day > stop ? recent.audit : audit;
    const type = row[column('tipo_flusso')];
    check(['Lettura di Rettifica', 'Lettura Periodica'].includes(type), 'Tipo di lettura non gestito');
    const values = quarters.map(i => row[i] === '' ? null : wh(row[i]));
    const total = bands.reduce((sum, i) => sum + wh(row[i]), 0);
    const single = row[column('lettura_monoraria')];
    check(!single || wh(single) === 0, 'Attesa fornitura multioraria');
    const record = { total, values, corrected: type === 'Lettura di Rettifica' };
    const previous = records.get(day);
    if (previous) {
      if (previous.corrected === record.corrected) {
        check(JSON.stringify(previous) === JSON.stringify(record), 'Letture in conflitto il ' + day);
        log.duplicates++;
        continue;
      }
      log.corrections++;
      if (previous.corrected) continue;
    }
    records.set(day, record);
  }

  const days = {};
  for (const [day, { total, values }] of records) {
    const key = day.slice(0, 7);
    if (registers && day <= stop && day === endOfMonth(key)) {
      // La curva ha più decimali dei registri mensili. Verifica prima di sostituirli.
      check(!registers.has(day) || Math.abs(registers.get(day) - total) <= 30, 'Registri incompatibili il ' + day);
      registers.set(day, total);
    }
    if (day === start) continue;
    const target = day > stop ? recent : { days, audit };
    const next = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
    if (romeHour(day) !== romeHour(next)) target.audit.excluded[day] = 'Cambio d’ora';
    else if (values.includes(null)) target.audit.excluded[day] = 'Intervalli mancanti';
    else target.days[day] = values;
  }

  return { days, audit, recent };
}

// I 96 campi fissi non descrivono senza ambiguità i giorni di 23 o 25 ore.
const clock = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23' });
const romeHour = day => clock.format(new Date(day));

export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());

export async function save(data) {
  data.updated = today();
  const tmp = 'private/bollette.json.tmp';
  await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
  await rename(tmp, 'private/bollette.json');
}

export function supply(csv) {
  const [header, first] = table(csv.split(/\r?\n/, 2).join('\n'));
  return first?.[header.indexOf('pod')];
}

// Una nuova esportazione può coprire solo alcuni giorni. Conserva lo storico chiuso.
export function updateRecent(data, curve, original) {
  check(supply(original) && supply(original) === supply(curve), 'Fornitura diversa da quella iniziale');
  const stop = endOfMonth(data.year.end);
  const { recent } = parseCurves(curve, stop, stop);
  const dates = Object.keys(recent.days).sort();
  const old = data.meter.recent;
  const last = Object.keys(old?.days ?? {}).filter(d => !old.octopus?.[d]).sort().at(-1) ?? stop;
  check(dates.at(-1) >= last && dates.at(-1) <= today(), 'Nessuna lettura recente valida');
  const excluded = { ...old?.audit.excluded, ...recent.audit.excluded };
  const days = { ...old?.days, ...recent.days };
  for (const date of Object.keys(days)) delete excluded[date];
  data.meter.recent = { days, audit: { ...recent.audit, excluded } };
  if (old?.octopus) {
    const octopus = { ...old.octopus };
    for (const date of dates) delete octopus[date];
    if (Object.keys(octopus).length) data.meter.recent.octopus = octopus;
  }
  return dates.at(-1);
}

async function latestExport() {
  const folder = join(homedir(), 'Downloads');
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !/^letture(?: \(\d+\))?\.csv$/i.test(entry.name)) continue;
    const path = join(folder, entry.name);
    const info = await stat(path);
    if (info.size <= 20_000_000) files.push({ path, time: info.mtimeMs });
  }
  for (const file of files.sort((a, b) => b.time - a.time)) {
    const csv = await readFile(file.path, 'utf8');
    if (csv.startsWith('pod;data_lettura;')) return csv;
  }
  throw new Error('Scarica il file delle letture dal Portale Consumi in Download.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = JSON.parse(await readFile('private/bollette.json', 'utf8'));
  if (process.argv[2] === '--recent') {
    const original = await readFile('private/originali/letture.csv', 'utf8');
    const latest = updateRecent(data, await latestExport(), original);
    console.log('Ultimo giorno completo', latest);
    if (process.argv[3] !== '--check') await save(data);
  } else {
    const [curve, ...monthly] = await Promise.all(process.argv.slice(2).map(path => readFile(path, 'utf8')));
    check(curve, 'Uso: node import.mjs curva.csv [letture-mensili.csv ...]');
    const contract = data.octopus?.contract;
    const bill = data.bills?.[contract?.reference];
    check(bill?.kwh > 0 && Number.isFinite(bill.variable),
      'Controlla il mese di riferimento e la quota consumi in private/bollette.json');
    data.meter = importMeter(curve, monthly, data.year.end);
    check(Object.keys(data.meter.days).length || Object.keys(data.meter.recent.days).length,
      'Serve almeno un giorno completo con 96 intervalli nel periodo o dopo la sua fine.');
    await save(data);
    console.log(data.meter.months, data.meter.audit, Object.keys(data.meter.days).length, 'giorni validi');
  }
}
