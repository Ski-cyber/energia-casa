import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { consumiUrl, leggiPagina } from '../chrome/estensione/lettura.mjs';
import { mergeTable } from '../chrome/import.mjs';
import { origin, name } from '../chrome/identity.mjs';
import { shift } from '../public/energy.mjs';
import { today } from '../import.mjs';

const pod='IT000E00000000';
const row='Mese F3 F1 F2 Totale\n1 gennaio 2026 1 kWh 2 kWh 3 kWh 6 kWh';
const current='2026-01-03';
const archive=()=>({octopus:{days:{'2025-11-30':[20,10,5]}}});

test('Il collegamento ammette solo Octopus Italia e scarta query, percorsi estranei e frammenti',()=>{
  const base='https://octopusenergy.it/area-personale/account/A-ABC123';
  assert.equal(consumiUrl(base+'/pagamenti-e-bollette?x=1#home'),base+'/consumi');
  assert.equal(consumiUrl(base.replace('.it/','.it.example/')),null);
  assert.equal(consumiUrl('https://octopusenergy.it/'),null);
  assert.equal(consumiUrl(undefined),null);
});

test('Il controllo giornaliero ignora la giornata aperta, rispetta il POD e non duplica i dati',()=>{
  const data=archive();
  const input={pod,text:row+'\n3 gennaio 2026 3 2 1 6'};
  assert.throws(()=>mergeTable(data,input,'OTHER',current),/Fornitura/);
  assert.equal(mergeTable(data,input,pod,current).count,1);
  assert.equal(mergeTable(data,input,pod,current).count,0);
  assert.deepEqual(data.octopus.days['2026-01-01'],[2000,3000,1000]);
  assert.ok(!data.octopus.days[current]);
  assert.throws(()=>mergeTable(data,{pod,text:row.replace('1 kWh','4 kWh').replace('6 kWh','9 kWh')},pod,current),/coincide/);
  assert.ok(!JSON.stringify(data).includes(pod));
});

test('Legge Mese ed Elenco in una pagina simulata e ricontrolla il mese precedente',async t=>{
  const label=key=>new Date(key+'-01T00:00Z').toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
  const month=today().slice(0,7);
  let page=month, list=false;
  const visible={getClientRects:()=>[1]};
  const make=(innerText,pressed,click)=>({...visible,innerText,hasAttribute:()=>pressed!=null,
    getAttribute:()=>String(pressed),click});
  const m=make('Mese',true);
  m.parentElement={innerText:'Sett\nMese\nAnno'};
  const groups=[[make('',true),make('',false,()=>{list=true;})],
    [make('',null,()=>{page=shift(month,-1);}),make('',null)]];
  for (const g of groups) {
    const parent={querySelectorAll:()=>g};
    for (const b of g) b.parentElement=parent;
  }
  const cells=items=>({cells:items.map(innerText=>({innerText}))});
  globalThis.document={
    body:{innerText:pod},querySelectorAll:()=>[m,...groups.flat()],
    querySelector:s=>s==='h1'?{innerText:'I tuoi consumi'}:list?{...visible,rows:[
      cells(['Mese','F3','F1','F2','Totale']),cells(['1 '+label(page),'1 kWh','2 kWh','3 kWh','6 kWh'])]}:null
  };
  t.after(()=>{delete globalThis.document;});
  const result=await leggiPagina();
  assert.equal(result.pod,pod);
  assert.ok(result.text.includes(label(month)));
  assert.ok(result.text.includes(label(shift(month,-1))));
});

test('Bridge Mac isolato, origine limitata, messaggi binari e salvataggio locale', { skip: process.platform !== 'darwin' }, async t=>{
  const root=await mkdtemp(join(tmpdir(),'energia-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const env={...process.env,HOME:root};
  await mkdir(join(root,'private/originali'),{recursive:true});
  for(const file of ['chrome','import.mjs','public/energy.mjs','public/fasce.mjs']){
    await cp(file,join(root,file),{recursive:true});
  }
  const install=mode=>execFileSync(process.execPath,['chrome/setup.mjs',mode],{cwd:root,env});
  install('install');
  const config=JSON.parse(await readFile(join(root,'Library/Application Support/Google/Chrome/NativeMessagingHosts',name+'.json')));
  assert.deepEqual(config.allowed_origins,[origin]);
  const dataPath=join(root,'private/bollette.json');
  await writeFile(dataPath,JSON.stringify(archive()));
  await writeFile(join(root,'private/originali/letture.csv'),'pod;data_lettura\n'+pod+';01/01/2026');
  const previous=shift(today().slice(0,7),-1);
  const title=new Date(previous+'-01T00:00Z').toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
  const input=Buffer.from(JSON.stringify({pod,text:row.replace('gennaio 2026',title)}));
  const header=Buffer.alloc(4);
  header.writeUInt32LE(input.length);
  const run=caller=>execFileSync(config.path,[caller],{cwd:root,env:{...env,HOME:process.env.HOME},input:Buffer.concat([header,input])});
  assert.throws(()=>run('chrome-extension://other/'));
  const output=run(origin);
  assert.equal(output.readUInt32LE(0),output.length-4);
  assert.match(JSON.parse(output.subarray(4)).message,/Giornate aggiornate sul Mac/);
  const data=await readFile(dataPath,'utf8');
  assert.deepEqual(JSON.parse(data).octopus.days[previous+'-01'],[2000,3000,1000]);
  assert.ok(!data.includes(pod));
  assert.match(JSON.parse(run(origin).subarray(4)).message,/invariati/);
  install('remove');
});
