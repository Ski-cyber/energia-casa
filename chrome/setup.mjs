import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { id, name, origin } from './identity.mjs';

const dir=join(homedir(),'Library/Application Support/Google/Chrome/NativeMessagingHosts');
const file=join(dir,name+'.json');
const host={
  name, description:'Importazione locale fasce Octopus per Energia Casa',
  path:fileURLToPath(new URL('./host',import.meta.url)),type:'stdio',allowed_origins:[origin],
};
const existing=await readFile(file,'utf8').catch(e=>{ if(e.code!=='ENOENT') throw e; });
const config=JSON.stringify(host,null,2)+'\n';
if (existing!=null && existing!==config) throw Error('Configurazione diversa già presente. Nessun file modificato.');
if (process.argv[2]==='install') {
  await mkdir(dir,{recursive:true});
  if (!existing) await writeFile(file,config,{flag:'wx',mode:0o600});
  console.log('Collegamento locale pronto. In Chrome apri chrome://extensions e carica la cartella');
  console.log(fileURLToPath(new URL('./estensione',import.meta.url)));
  console.log('ID previsto',id);
} else if(process.argv[2]==='remove') {
  if(existing) await unlink(file);
  console.log('Collegamento rimosso. Rimuovi anche l’estensione in Chrome.');
}
