const key='energia.bollette.v1';
const months=/^20\d\d-(0[1-9]|1[0-2])$/;
const valid = b => b && ['kwh','amount','variable','tv'].every(k=>Number.isFinite(b[k]) && b[k]>=0 && b[k]<=100000);
export function localBills(){
  try {
    const saved=JSON.parse(localStorage.getItem(key) || '{}');
    return Object.fromEntries(Object.entries(saved).filter(([m,b])=>months.test(m) && valid(b)));
  } catch { return {}; }
}

// Precompila solo valori riconoscibili. L'originale e il testo estratto restano in memoria.
export function parseBill(text){
  const flat=text.replace(/\s+/g,' ');
  const number=match=>match?Number(match[1].replace(/\s/g,'').replace(',','.')):'';
  const date=flat.match(/periodo di riferimento\s*:?\s*dal\s*\d\d\/(\d\d)\/(20\d\d)/i);
  return {
    month:date?date[2]+'-'+date[1]:'',
    kwh:number(flat.match(/consumo fatturato\s*:?\s*([\d.,]+)\s*kWh/i)),
    amount:number(flat.match(/totale da pagare\s*([\d]+,\d\d)\s*€/i)),
    variable:number(flat.match(/kWh\s*[x×]\s*[\d.,]+\s*€\s*\/\s*kWh\s*([\d]+,\d\d)\s*€/i)),
    tv:number(flat.match(/canone di abbonamento alla televisione per uso privato\s*([\d]+,\d\d)\s*€/i)) || 0,
  };
}

async function extract(file){
  if (file.size>15000000) throw Error();
  const pdf=await import('./pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const task=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWorkerFetch:false,disableFontFace:true});
  try {
    const doc=await task.promise;
    let text='';
    for(let i=1;i<=Math.min(3,doc.numPages);i++){
      const page=await doc.getPage(i);
      const content=await page.getTextContent();
      text+=' '+content.items.map(t=>t.str).join(' ');
    }
    return parseBill(text);
  } finally { await task.destroy(); }
}

export function archive(root,{bills}){
  const local=localBills();
  const currency=v=>v.toLocaleString('it-IT',{style:'currency',currency:'EUR'});
  const dates=Object.keys(bills).filter(k=>months.test(k)&&Number.isFinite(bills[k].amount)).sort().reverse();
  root.innerHTML=`<section class="panel stack"><div class="heading"><h2>Archivio bollette</h2><span class="badge">${dates.length} riepiloghi</span></div>
    ${dates.map(k=>`<div class="line"><span>${k.split('-').reverse().join('/')} · ${bills[k].kwh} kWh</span><b>${currency(bills[k].amount)}</b>${local[k]?`<button data-remove="${k}">Rimuovi locale</button>`:''}</div>`).join('')}
    <details><summary>Importa PDF o aggiungi a mano</summary>
      <p>Il PDF viene letto su questo dispositivo. Controlla mese e importi prima di salvare. Solo il riepilogo numerico rimane in questo browser, anche dopo la chiusura della pagina. Usalo su un dispositivo personale.</p>
      <input type="file" id="bill-file" accept="application/pdf,.pdf" aria-label="Bolletta PDF">
      <p role="status"></p><form><div class="inputs">
      <label>Mese di consumo<input name="month" type="month" required pattern="20[0-9]{2}-(0[1-9]|1[0-2])" placeholder="AAAA-MM"></label>
      ${[['kwh','Consumo (kWh)'],['amount','Totale da pagare (€)'],['variable','Quota consumi (€)'],['tv','Canone TV incluso (€)']].map(([id,label])=>
        `<label>${label}<input type="number" inputmode="decimal" min="0" max="100000" required step="any" name="${id}" value="${id==='tv'?0:''}"></label>`).join('')}</div>
      <button class="primary">Salva il riepilogo locale</button></form>
      <p>I nuovi mesi compaiono qui. Il grafico annuale rimane ancorato al periodo chiuso. I dati locali prevalgono su quelli importati per lo stesso mese finché non li rimuovi.</p>
    </details></section>`;
  const form=root.querySelector('form');
  const status=root.querySelector('[role=status]');
  function persist(){
    try { localStorage.setItem(key,JSON.stringify(local)); location.reload(); }
    catch { alert('Memoria locale non disponibile.'); }
  }
  root.querySelectorAll('[data-remove]').forEach(button=>button.onclick=()=>{
    if(!confirm('Rimuovere il riepilogo locale? Gli eventuali dati originali torneranno visibili.')) return;
    delete local[button.dataset.remove];
    persist();
  });
  root.querySelector('#bill-file').onchange=async e=>{
    const file=e.target.files[0];
    if(!file) return;
    form.reset();
    form.hidden=true;
    e.target.disabled=true;
    status.textContent='Lettura in corso…';
    try {
      const result=await extract(file);
      for(const [name,value] of Object.entries(result)) form.elements[name].value=value;
      status.textContent='Controlla i valori proposti e completa le voci mancanti. Verifica anche il canone.';
    } catch { status.textContent='PDF non leggibile. Puoi inserire il riepilogo a mano.'; }
    finally { e.target.disabled=false; form.hidden=false; }
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const {month,...parts}=Object.fromEntries(new FormData(form));
    const bill=Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,Number(v)]));
    if(!months.test(month)||!valid(bill)) { status.textContent='Controlla i dati inseriti.'; return; }
    if(bills[month] && !confirm('Usare questo riepilogo al posto dei valori esistenti su questo dispositivo?')) return;
    local[month]=bill;
    persist();
  };
}
