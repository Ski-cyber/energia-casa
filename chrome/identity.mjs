import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./estensione/manifest.json',import.meta.url)));
const digest = createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex');
export const id = [...digest.slice(0,32)].map(c=>String.fromCharCode(97+parseInt(c,16))).join('');
export const origin = 'chrome-extension://'+id+'/';
export const name = 'it.energiacasa.fasce';
