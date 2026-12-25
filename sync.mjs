import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { text } from 'node:stream/consumers';
import { save, supply } from './import.mjs';
import { download, merge } from './octopus.mjs';

const keychain = (action, value) => execFileSync('./private/portachiavi', [action], {
  input: JSON.stringify(value), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
});
const file = 'private/bollette.json';

// Solo client OAuth pubblici autorizzati da Octopus Italia con concessione dispositivo.
async function oauth(path, fields) {
  const response = await fetch('https://auth.oeit-kraken.energy/' + path + '/', {
    method: 'POST', redirect: 'error', body: new URLSearchParams(fields), signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok && !['authorization_pending', 'slow_down'].includes(result.error)) {
    throw Error('Octopus ha rifiutato la richiesta OAuth. Verifica le autorizzazioni e ripeti il collegamento.');
  }
  return result;
}

async function authorize(client_id) {
  const device = await oauth('device-authorization', { client_id });
  const url = new URL(device.verification_uri);
  if (url.origin !== 'https://auth.oeit-kraken.energy' || !device.device_code ||
      !/^[a-zA-Z0-9-]+$/.test(device.user_code)) throw Error('Risposta OAuth inattesa.');
  console.log('Apri', url.href, 'e autorizza il dispositivo con il codice', device.user_code);
  const end = Date.now() + Math.min(device.expires_in, 900) * 1000;
  let delay = Math.max(5, device.interval ?? 5);
  while (Date.now() < end) {
    await sleep(delay * 1000);
    const result = await oauth('token', { client_id, device_code: device.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    if (result.access_token) return result;
    if (result.error === 'slow_down') delay += 5;
  }
  throw Error('Autorizzazione scaduta.');
}

async function sync(mode) {
  const setup = mode === '--key' || mode === '--device';
  if (!setup && mode !== '--sync') throw Error('Usa Collega Octopus.command.');
  const raw = await readFile(file, 'utf8');
  const data = JSON.parse(raw);
  const pod = supply(await readFile('private/originali/letture.csv', 'utf8'));
  const last = Object.keys(data.meter.recent.days).sort().at(-1) ?? data.year.end + '-01';
  let credentials;
  if (setup) {
    const value = (await text(process.stdin)).trim();
    if (!value || /\s/.test(value)) throw Error('Credenziale mancante o non valida.');
    credentials = mode === '--key' ? { key: value } : { client_id: value };
  } else credentials = JSON.parse(keychain('read'));

  let accessToken;
  if (credentials.client_id) {
    const session = setup ? await authorize(credentials.client_id)
      : await oauth('token', { ...credentials, grant_type: 'refresh_token' });
    accessToken = session.access_token;
    credentials.refresh_token = session.refresh_token ?? credentials.refresh_token;
    if (!accessToken || !credentials.refresh_token) throw Error('Accesso rinnovabile non concesso da Octopus.');
    // Un refresh token ruotato sostituisce immediatamente il precedente.
    if (!setup && session.refresh_token) keychain('save', credentials);
  }
  const days = await download(pod, { key: credentials.key, accessToken }, last);
  const latest = Object.keys(days).sort().at(-1);
  if (!latest) throw Error('Octopus non ha restituito giorni completi a 15 minuti per questo periodo.');
  if (setup) keychain('save', credentials);
  console.log('Ultimo giorno completo da Octopus', latest);
  if (merge(data, days)) {
    if (await readFile(file, 'utf8') !== raw) throw Error('Archivio modificato durante la lettura. Riprova.');
    await save(data);
    console.log('Energia Casa aggiornata.');
  } else console.log('Nessuna variazione.');
}

try {
  await sync(process.argv[2]);
} catch (error) {
  // Non stampare risposte HTTP, variabili o output dei processi con credenziali.
  console.error(error.constructor === Error && !error.code && !error.cmd
    ? error.message : 'Sincronizzazione non completata. Verifica rete, permessi e Portachiavi.');
  process.exitCode = 1;
}
