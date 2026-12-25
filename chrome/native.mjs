import { readFile } from 'node:fs/promises';
import { origin } from './identity.mjs';
import { mergeTable, InvalidReading } from './import.mjs';
import { save, supply, today } from '../import.mjs';

const archive='private/bollette.json';

// Native Messaging su macOS usa un prefisso di quattro byte little-endian.
async function receive() {
  let bytes=Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    bytes=Buffer.concat([bytes,chunk]);
    if (bytes.length<4) continue;
    const length=bytes.readUInt32LE(0);
    if (!length || length>65536 || bytes.length>length+4) break;
    if (bytes.length===length+4) return JSON.parse(bytes.subarray(4).toString('utf8'));
  }
  throw Error('Messaggio incompleto');
}

function reply(message) {
  const body=Buffer.from(JSON.stringify({message}));
  const prefix=Buffer.alloc(4);
  prefix.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([prefix,body]));
}

async function update(input) {
  if (typeof input.text!=='string') throw Error();
  const pod=supply(await readFile('private/originali/letture.csv','utf8'));
  const original=await readFile(archive,'utf8');
  const data=JSON.parse(original);
  const {count,latest}=mergeTable(data,input,pod,today());
  if (count) {
    if (original!==await readFile(archive,'utf8')) throw Error();
    await save(data);
  }
  const last=latest.split('-').reverse().join('/');
  return (count?'Giornate aggiornate sul Mac · '+count:'Dati invariati')+'. Ultima lettura '+last+'.';
}

if (process.argv[2]!==origin) process.exit(1);
try {
  reply(await update(await receive()));
} catch(e) {
  reply(e instanceof InvalidReading ? e.message : 'Lettura non riuscita. Controlla la tabella e i permessi del Mac.');
}
