import { datesOf, inspect, estimatePeriod, hourly, simulate, powerCheck } from './analisi.mjs';
import { sum, averages } from './energy.mjs';

const n = (value,digits=2) => value.toLocaleString('it-IT',{minimumFractionDigits:digits,maximumFractionDigits:digits,useGrouping:'always'});
const money = v => n(v)+' €';
const energy = v => n(v)+' kWh';
const signed = v => (v>0?'+':'')+money(v);
const dateLabel = d => new Date(d).toLocaleDateString('it-IT',{day:'numeric',month:'long',timeZone:'UTC'});
const monthLabel = m => new Date(m+'-01').toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
const time = h => String(h).padStart(2,'0')+':00';
const pad = i => String(i).padStart(2,'0');
const field = (id,label,value,max=10000,min=0) =>
  `<label>${label}<input type="number" step="any" min="${min}" max="${max}" inputmode="decimal" id="${id}" value="${value}" required></label>`;
const note = text => `<p class="note">${text}</p>`;
const row = (label,value) => `<div class="line"><span>${label}</span><b>${value}</b></div>`;
const metric = (label,value) => `<div class="metric"><span>${label}</span><b>${value}</b></div>`;
const shareBar = values => `<div class="split" aria-hidden="true">${values.map(v=>`<i style="flex:${v}"></i>`).join('')}</div>`;
function get(key,fallback) {
  try { return localStorage.getItem('energia.'+key) ?? fallback; } catch { return fallback; }
}
function remember(key,value) {
  try { localStorage.setItem('energia.'+key,value); return true; } catch { return false; }
}

export function projection(root,data) {
  const {bands,month,amount,forecast,rate,contract} = data;
  const dates = datesOf(bands, month);
  const totals = [0,1,2].map(i=>sum(dates.map(d=>bands[d][i]))/1000);
  root.innerHTML=`<div class="pair">
    <section class="panel"><div class="heading"><h2>Previsione a fine mese</h2><span class="badge">Stima</span></div>
      <div class="stats">${metric('Bolletta senza canone',money(amount(forecast)))}${metric('Consumo',energy(forecast))}</div>
      <div class="budget"><label>Budget mensile (€)<input id="limit" type="number" min="1" max="99999" step="any" inputmode="decimal" placeholder="Imposta"></label><output id="balance"></output></div>
      <div class="track" hidden><i></i></div>
      ${note('Proiezione sulla media di '+data.count+' giorni. Quota consumi a '+n(rate,4)+' €/kWh. Quote fisse, potenza, accisa e IVA come a '+monthLabel(contract.reference)+'. Il prezzo effettivo può variare.')}
    </section>
    <section class="panel"><div class="heading"><h2>Fasce Octopus</h2><span class="badge">${dates.length} giorni</span></div>
      ${dates.length?shareBar(totals)+totals.map((v,i)=>row('F'+(i+1)+' · '+n(100*v/sum(totals),1)+'%',n(v,3)+' kWh')).join(''):'Fasce non disponibili.'}
      ${note('Octopus Flex · PUN + '+n(contract.spread,4)+' €/kWh · '+money(contract.fee)+'/mese. '+(dates.length?'Dati per fascia fino al '+dateLabel(dates.at(-1))+'. ':'')+(data.source==='chrome'?'Lettura da Chrome.':'Importazione manuale.'))}
    </section></div>`;
  const limit=root.querySelector('#limit');
  const track=root.querySelector('.track');
  const balance=root.querySelector('#balance');
  limit.value=get('budget','');
  function update() {
    const valid=limit.value && limit.validity.valid;
    const saved=remember('budget',valid?limit.value:'');
    track.hidden=!valid;
    const diff=limit.valueAsNumber-amount(forecast);
    balance.textContent=valid ? money(Math.abs(diff))+(diff<0?' oltre il budget':' di margine') : 'Facoltativo · su questo dispositivo';
    if (!saved) balance.textContent+=' · non salvato';
    balance.classList.toggle('warn',!!valid && diff<0);
    if(valid) track.firstElementChild.style.width=Math.min(100,amount(forecast)/limit.valueAsNumber*100)+'%';
  }
  limit.oninput=update;
  update();
}

export function tools(root,data) {
  let month=data.month, selected=data.latest, threshold=Number(get('threshold',30));
  if (![20,30,50,75].includes(threshold)) threshold=30;
  const $ = id => root.querySelector('#'+id);
  function analytics() {
    root.oninput=null;
    const {daily,curves,bands}=data;
    const report=inspect(data,month,threshold);
    const {days,detailed,flags,baseline,night,repeat,hour,winterDelta}=report;
    if(!days.includes(selected)) selected=days.at(-1);
    const first=(new Date(month+'-01').getUTCDay()+6)%7;
    const count=averages(month,0).days;
    const peak=Math.max(...days.map(d=>daily[d]));
    const cells=Array.from({length:count},(_,i)=>{
      const d=month+'-'+pad(i+1);
      const value=daily[d];
      const color=peak>0?Math.ceil(value/peak*5):0;
      const flag=flags.some(f=>f.d===d);
      return value==null ? `<div class="absent">${i+1}</div>` :
        `<button data-day="${d}" class="c${color}" aria-pressed="${selected===d}" aria-label="${dateLabel(d)}, ${energy(value)}${flag?', segnalazione':''}">${i+1}${flag?'<i></i>':''}<small>${n(value,1)}</small></button>`;
    });
    const combos=data.months.slice().reverse().map(m=>`<option value="${m}" ${m===month?'selected':''}>${monthLabel(m)}</option>`).join('');
    root.innerHTML=`<div class="heading subhead"><select aria-label="Mese analisi" id="period">${combos}</select>
      <span>${days.length} giorni · ${energy(sum(days.map(d=>daily[d])))}</span></div>
      <div class="grid"><section class="panel"><div class="heading"><h2>Calendario</h2><span class="badge">kWh / giorno</span></div>
      <div class="calendar">${['Lun','Mar','Mer','Gio','Ven','Sab','Dom'].map(s=>'<span>'+s+'</span>').join('')}${'<span></span>'.repeat(first)}${cells.join('')}</div>
      ${note('Più scuro = più consumo nel mese. Il punto arancio indica una segnalazione. Le date grigie sono senza dati.')}</section>
      <section class="panel" id="selected-day" aria-live="polite"></section></div>
      <section class="panel stack"><div class="heading"><h2>Consumo per ora</h2><span class="badge">${detailed.length} giorni</span></div>
      <p class="note">Ogni riga è un giorno. Seleziona un’ora per leggere i Wh. Gli spazi vuoti indicano che manca la curva.</p>
      <output id="hour-read"></output><div class="map-scroll"><div class="map" id="map"></div></div></section>
      <div class="pair stack"><section class="panel"><div class="heading"><h2>Consumi insoliti</h2>
      <select aria-label="Soglia di anomalia" id="threshold">${[20,30,50,75].map(v=>`<option ${v===threshold?'selected':''} value="${v}">+${v}%</option>`).join('')}</select></div>
      ${note('Giorni e notti (00–06) sopra la mediana dei 28 giorni precedenti, con almeno 7 campioni. Seleziona una voce per vedere il giorno.')}
      <div class="flags">${flags.map(f=>`<button data-day="${f.d}">${dateLabel(f.d)} · ${f.kind}<b>+${n(f.pct,0)}%</b></button>`).join('') || note('Nessuna segnalazione sui giorni confrontabili.')}</div></section>
      <section class="panel"><h2>Carichi ricorrenti</h2>
      ${baseline==null?note('Curve orarie mancanti.'):row('Fondo stimato',n(baseline,0)+' W')+row('Media notturna',n(night,0)+' W')+
        row('Picco più frequente',time(hour)+' · '+repeat+' gg')+
        (winterDelta!=null?row('Fondo rispetto all’estate',(winterDelta>0?'+':'')+n(winterDelta,0)+' W'):'')+
        note('Fondo = mediana dei valori al 10° percentile di ogni giorno. Comprende anche carichi necessari. Il confronto con giugno–agosto può risentire di assenze e riscaldamento. Non identifica gli apparecchi.')}
      </section></div>
      <section class="panel stack"><h2>Consumi durante un’assenza</h2><div class="inputs">
        <label>Dal<input id="start" type="date" value="${days[0]}" min="${data.dates[0]}" max="${data.latest}"></label>
        <label>Al<input id="end" type="date" value="${days.at(-1)}" min="${data.dates[0]}" max="${data.latest}"></label></div>
        <output id="away"></output>${note('Seleziona le date in cui la casa era vuota. La potenza è indicativa, su giornate da 24 ore. Il costo riguarda la sola quota consumi.')}</section>`;
    $('period').onchange=e=>{month=e.target.value;analytics();};
    $('threshold').onchange=e=>{threshold=Number(e.target.value);remember('threshold',threshold);analytics();};
    const showDay=d=>{
      selected=d;
      root.querySelectorAll('.calendar button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.day===d));
      const values=bands[d]?.map(v=>v/1000);
      const curve=curves[d];
      const price=data.bills[month];
      const exact=price?.kwh>0 && Number.isFinite(price.variable) && !price.quantityMismatch;
      const cost=exact?price.variable/price.kwh:data.rate;
      $('selected-day').innerHTML=`<h2>${dateLabel(d)}</h2>
        <strong>${n(daily[d],3)} <small>kWh</small></strong>
        ${row('Quota stimata',money(daily[d]*cost))}
        ${values?shareBar(values)+values.map((v,i)=>row('F'+(i+1),n(v,3)+' kWh')).join(''):''}
        ${curve?row('Picco medio 15 min',n(Math.max(...curve)*.004,3)+' kW'):note('Curva a 15 minuti non disponibile.')}
        ${note((values?'Fasce Octopus':'Curva del contatore')+' · prezzo di '+monthLabel(exact?month:data.contract.reference)+'.')}
        ${flags.filter(f=>f.d===d).map(f=>note(f.kind+' +'+n(f.pct,0)+'% · '+n(f.value,2)+' rispetto a '+n(f.base,2)+(f.kind==='Notte'?' W':' kWh'))).join('')}`;
    };
    root.querySelectorAll('button[data-day]').forEach(b=>b.onclick=()=>{
      showDay(b.dataset.day);
      if(b.closest('.flags') || matchMedia('(max-width:930px)').matches) $('selected-day').scrollIntoView({block:'nearest'});
    });
    showDay(selected);
    const matrix=detailed.map(d=>hourly(curves[d]));
    const max=Math.max(1,...matrix.flat());
    const grid=['<span></span>',...Array.from({length:24},(_,i)=>'<span>'+pad(i)+'</span>')];
    for(let i=1;i<=count;i++) {
      const d=month+'-'+pad(i);
      grid.push('<span>'+pad(i)+'</span>');
      const values=matrix[detailed.indexOf(d)];
      if(!values) grid.push('<div class="gap"></div>');
      else values.forEach((v,h)=>{
        const desc=dateLabel(d)+' · '+time(h)+'–'+time(h+1)+' · '+v+' Wh';
        grid.push(`<button class="c${Math.ceil(5*Math.sqrt(v/max))}" data-info="${desc}" aria-label="${desc}"></button>`);
      });
    }
    $('map').innerHTML=grid.join('');
    $('map').onclick=$('map').onpointerover=$('map').onfocusin=e=>{
      if(e.target.dataset.info) $('hour-read').textContent=e.target.dataset.info;
    };
    $('hour-read').textContent='Scala da 0 a '+max+' Wh';
    function away(){
      const result=estimatePeriod(daily,$('start').value,$('end').value);
      $('away').textContent=result ? result.count+' giorni su '+result.expected+' · '+energy(result.kwh)+' · '+n(result.watts,0)+' W medi · '+money(result.kwh*data.rate) : 'Seleziona un intervallo valido con letture.';
    }
    $('start').onchange=$('end').onchange=away;
    away();
  }
  return mode=>mode==='insights'?analytics():simulator(root,data);
}

function simulator(root,data) {
  const {contract,rate,forecast,year}=data;
  const last=monthLabel(year.end);
  root.innerHTML=`
    <p class="note">Prove sui tuoi consumi. I prezzi iniziali delle alternative sono esempi modificabili. Nessuna modifica al contratto.</p>
    <div class="pair stack"><section class="panel"><h2>Ridurre i consumi</h2>
      <div class="inputs">${field('reduce','Riduzione (%)',10,100)}${field('base','Fondo evitabile (W)',10,5000)}</div>
      <div id="saving" aria-live="polite"></div>
      ${note('Due scenari separati. La riduzione percentuale usa la proiezione mensile e i 12 mesi fatturati. Il fondo evitabile è una tua ipotesi sulle 24 ore.')}</section>
    <section class="panel"><h2>Elettrodomestico</h2><div class="inputs">
      ${field('watts','Potenza media (W)',1000,100000)}${field('hours','Ore al giorno',1,24)}
      ${field('uses','Giorni al mese',20,31)}${field('price','Prezzo (€/kWh)',n(rate,4).replace(',','.'),10)}</div>
      <div id="appliance" aria-live="polite"></div>${note('Usa la potenza media effettiva. Il prezzo iniziale è la quota consumi media di '+monthLabel(contract.reference)+', al netto di imposte.')}</section></div>
    <section class="panel stack"><div class="heading"><h2>Confronto tariffe</h2><span class="badge">12 mesi fino a ${last}</span></div>
    ${note('Stessi prelievi per fascia, con il PUN multiorario storico della bolletta di '+last+'. Confronto della sola materia prima e commercializzazione. Esclusi perdite, altre componenti, imposte e canone.')}
    <div class="inputs four">${field('fixed','Monoraria (€/kWh)',0.18,10)}${field('f1','F1 (€/kWh)',0.20,10)}
      ${field('f2','F2 (€/kWh)',0.18,10)}${field('f3','F3 (€/kWh)',0.16,10)}
      ${field('fee','Fisso alternative (€/mese)',7,1000)}${field('spread','Spread Flex (€/kWh)',contract.spread,10)}
      <label>Variazione PUN (%)<input type="range" min="-100" max="100" step="5" id="index" value="0"><output id="variation">0%</output></label></div>
    <div id="rates" aria-live="polite"></div>
    ${note('Flex include '+money(contract.fee)+'/mese. La variazione percentuale modifica tutti gli indici storici allo stesso modo. Differenze rispetto a Flex, a parità di consumi.')}</section>
    <section class="panel stack"><h2>Potenza impegnata</h2>
    <div class="inputs"><label>Potenza da simulare<select id="power">${[3,3.5,4,4.5,5,5.5,6].map(v=>`<option value="${v}" ${v===4?'selected':''}>${n(v,1)} kW</option>`).join('')}</select></label>
    ${metric('Da bolletta',n(contract.kw,1)+' kW')}</div><div id="capacity"></div>
    ${note('Variazione annua della sola quota potenza a costo unitario costante, senza IVA, altri oneri o costi di variazione. Le medie di 15 minuti non rilevano picchi brevi e non prevedono i distacchi.')}</section>`;
  const $=id=>root.querySelector('#'+id);
  const val=id=>Number($(id).value);
  for(const input of root.querySelectorAll('input,select')){
    const prior=get(input.id,null);
    if(prior!=null && (input.tagName==='SELECT' ? [...input.options].some(o=>o.value===prior)
      : Number.isFinite(Number(prior)) && Number(prior)>=Number(input.min) && Number(prior)<=Number(input.max))) input.value=prior;
  }
  const render=(id,fn)=>{
    const dest=$(id);
    dest.innerHTML=dest.closest('section').querySelector(':invalid') ? note('Completa i valori rispettando i limiti indicati.') : fn();
  };
  const costs=(title,monthly,annual)=>row(title,money(monthly)+' / mese · '+money(annual)+' / anno');
  function update(e){
    if(e?.target.validity.valid) remember(e.target.id,e.target.value);
    render('saving',()=>costs('Taglio '+n(val('reduce'),1)+'%',forecast*rate*val('reduce')/100,year.kwh*rate*val('reduce')/100)+
      costs('Fondo',val('base')*.024*rate*data.length,val('base')*.024*rate*365)+note('Quota consumi al prezzo di '+monthLabel(contract.reference)+'.'));
    render('appliance',()=>{
      const kwh=val('watts')*val('hours')*val('uses')/1000;
      return row('Consumo mensile',energy(kwh))+costs('Costo',kwh*val('price'),kwh*val('price')*12);
    });
    $('variation').textContent=val('index')+'%';
    render('rates',()=>{
      const result=simulate(data,{fixed:val('fixed'),prices:['f1','f2','f3'].map(val),fee:val('fee'),spread:val('spread'),indexChange:val('index')});
      if(!result) return note('Per il confronto servono 12 mesi completi di fasce e indici.');
      const {totals,indexed,flat,multi}=result;
      return shareBar(totals)+note(totals.map((v,i)=>'F'+(i+1)+' · '+energy(v)).join('  /  '))+
        row('Octopus Flex simulata',money(indexed))+
        row('Fissa monoraria',money(flat)+' · '+signed(flat-indexed))+
        row('Fissa multioraria',money(multi)+' · '+signed(multi-indexed));
    });
    render('capacity',()=>{
      const {over,events,peak,count,delta}=powerCheck(data,val('power'));
      return row('Picco medio massimo',n(peak,3)+' kW')+row('Sopra la soglia',events+(events===1?' intervallo in ':' intervalli in ')+over+(over===1?' giorno su ':' giorni su ')+count)+
        row('Differenza annua stimata',signed(delta));
    });
  }
  root.oninput=update;
  update();
}
