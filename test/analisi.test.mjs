import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averages, period } from '../public/energy.mjs';
import { model, inspect, simulate, powerCheck, estimatePeriod, hourly } from '../public/analisi.mjs';
import { parseTable } from '../public/fasce.mjs';
import { parseBill } from '../public/archivio.mjs';

const day = '2026-01-01';
const curve = Array(96).fill(100);
const contract={reference:'2025-12',fee:7,spread:.01,kw:4.5,power:9,fixed:8,duty:.02,vat:.1};
function dataset(){
  return model({
    bills:{'2025-12':{kwh:100,variable:20}},
    meter:{days:{'2025-12-01':curve},recent:{days:{[day]:curve}}},
    year:{end:'2025-12'},
    octopus:{contract,days:{[day]:[5000,2000,2600],'2026-01-03':[4000,2000,3000]}},
  });
}

test('I totali giornalieri hanno precedenza senza creare intervalli o giorni assenti',()=>{
  const a=dataset();
  assert.equal(a.total,18.6);
  assert.equal(a.count,2);
  assert.equal(a.paired,1);
  assert.equal(a.change,0);
  assert.ok(Math.abs(a.forecast-288.3)<1e-8);
  assert.ok(Math.abs(a.amount(100)-42.9)<1e-8);
  assert.equal(a.curves['2026-01-03'],undefined);
  assert.equal(estimatePeriod(a.daily,day,'2026-01-03').expected,3);
  assert.equal(estimatePeriod(a.daily,day,'2026-01-03').count,2);
  assert.equal(estimatePeriod(a.daily,'2026-02-01',day),null);
  assert.deepEqual(hourly(curve),Array(24).fill(400));
});

test('Il calendario accetta colonne ruotate e ignora gli zeri provvisori del portale',()=>{
  const t='Mese F3 F1 F2 Totale\n1 gennaio 2026 1,201 kWh 2 kWh 0,8 kWh 4,001 kWh';
  assert.deepEqual(parseTable(t+'\n2 gennaio 2026 0 0 0 0'),{[day]:[2000,800,1201]});
  assert.throws(()=>parseTable(t.replace('4,001','3,9')));
  assert.throws(()=>parseTable(t.replace('1 gennaio','31 febbraio')));
  assert.throws(()=>parseTable(t+'\n'+t));
});

test('Le allerte usano solo dati precedenti e distinguono i consumi notturni',()=>{
  const a=dataset();
  for(let d=1;d<=9;d++){
    const k='2026-01-0'+d;
    a.daily[k]=d===9?14:10;
    a.curves[k]=curve.slice();
    if(d===8) a.curves[k].fill(200,0,24);
  }
  const r=inspect(a,'2026-01');
  assert.deepEqual(r.flags.map(f=>[f.d,f.kind]),[['2026-01-08','Notte'],['2026-01-09','Giorno']]);
  assert.equal(r.baseline,400);
  assert.equal(inspect(a,'2026-01',50).flags.length,1);
});

test('Le tariffe usano un intero anno di dati effettivi per fascia, anche bisestile',()=>{
  const a=dataset();
  const offer={fixed:.2,prices:[.1,.2,.3],fee:5,spread:.01,indexChange:0};
  a.pun={};
  a.year.end='2024-12';
  assert.equal(simulate(a,offer),null);
  for(const key of period(a.year.end)){
    a.pun[key]=[.1,.1,.1];
    for(let i=1;i<=averages(key,0).days;i++) a.bands[key+'-'+String(i).padStart(2,'0')]=[1000,2000,0];
  }
  const result=simulate(a,offer);
  assert.deepEqual(result.totals,[366,732,0]);
  assert.ok(Math.abs(result.indexed-(1098*.11+84))<1e-8);
  assert.ok(Math.abs(result.flat-(1098*.2+60))<1e-8);
  assert.ok(Math.abs(result.multi-243)<1e-8);
});

test('Le medie al quarto d’ora distinguono giorni e intervalli sopra soglia',()=>{
  const a=dataset();
  a.curves['2025-12-01']=curve.slice();
  a.curves['2025-12-01'].fill(1050,0,2);
  assert.deepEqual(powerCheck(a,4),{peak:4.2,events:2,count:1,over:1,delta:-12});
  assert.equal(powerCheck(a,4.5).events,0);
});

test('Il PDF restituisce solo il riepilogo numerico e lascia vuoti gli importi assenti',()=>{
  const text='Periodo di riferimento: dal 01/05/2026 al 31/05/2026 CONSUMO FATTURATO: 145 kWh 145 kWh x 0,20 €/kWh 29,00 € Totale da pagare 53,12 €';
  assert.deepEqual(parseBill(text),{month:'2026-05',kwh:145,variable:29,amount:53.12,tv:0});
  assert.equal(parseBill('dato assente').amount,'');
});
