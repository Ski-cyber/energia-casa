import { model } from './analisi.mjs';
import { tools, projection } from './strumenti.mjs';
import { archive, localBills } from './archivio.mjs';
import { averages, compare, period, shift, sum, profile, seasonal, recentUsage } from './energy.mjs';

const el = id => document.getElementById(id);
const number = (value, digits = 0) => value.toLocaleString('it-IT', {
  useGrouping: "always", minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const euro = n => number(n, 2) + ' €';
const signed = n => (n > 0 ? '+' : '') + euro(n);
const unit = (value, suffix) => value + ' <small>' + suffix + '</small>';
const label = (key, month = 'long') =>
  new Date(key + '-01T12:00Z').toLocaleDateString('it-IT', { month, year: 'numeric', timeZone: 'UTC' });
const capital = s => s[0].toUpperCase() + s.slice(1);
const rows = items => '<dl>' + items.map(([name, value]) =>
  `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('') + '</dl>';

const time = i => [Math.floor(i / 4), (i % 4) * 15].map(n => String(n).padStart(2, '0')).join(':');
const dayLabel = date => new Date(date).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function showCurve(meter, key, expected = averages(key, 0).days) {
  const available = Object.keys(meter.days).filter(d => d.startsWith(key)).sort();
  const selector = el('date');
  const chart = el('intervals');
  const slider = el('cursor');
  const reason = Object.entries(meter.audit.excluded).filter(([day]) => day.startsWith(key))
    .map(([day, why]) => dayLabel(day) + ' · ' + why.toLowerCase());
  el('quality').textContent = [available.length + ' giorni su ' + expected + ' con 96 intervalli validi.', ...reason].join(' ');
  for (const element of [selector, chart, slider, el('daily'), el('slot'), document.querySelector('.scale')]) {
    element.hidden = !available.length;
  }
  if (!available.length) return;
  selector.replaceChildren(...available.map(date => new Option(dayLabel(date), date)));
  selector.value = available.at(-1);

  function draw() {
    const values = meter.days[selector.value];
    const max = Math.max(...values);
    el('daily').textContent = number(sum(values) / 1000, 3) + ' kWh nel giorno';
    chart.innerHTML = values.map(v => `<span style="height:${100 * v / (max || 1)}%"></span>`).join('');
    function show(i) {
      slider.value = i;
      chart.querySelector('.current')?.classList.remove('current');
      chart.children[i].classList.add('current');
      el('slot').textContent = time(i) + ' – ' + time(i + 1) + ' · ' + number(values[i] * 4) + ' W medi';
      slider.setAttribute('aria-valuetext', el('slot').textContent);
    }
    chart.onpointermove = chart.onclick = event => {
      const area = chart.getBoundingClientRect();
      show(Math.min(95, Math.max(0, Math.floor(96 * (event.clientX - area.left) / area.width))));
    };
    slider.oninput = () => show(slider.valueAsNumber);
    show(values.indexOf(max));
  }
  selector.onchange = draw;
  draw();
}

function insights({ months, days, audit }, expected) {
  const stats = profile(days);
  if (!stats) return;
  const { peak, night, weekend, weekdays } = stats;
  const daily = n => n == null ? '—' : number(n, 2) + ' kWh/giorno';
  const winter = seasonal(months, [12, 1, 2]);
  const summer = seasonal(months, [6, 7, 8]);
  const valid = Object.keys(days).length;
  el('insights').innerHTML = rows([
    ['Inverno · dic–feb', daily(winter)], ['Estate · giu–ago', daily(summer)],
    ['Media 00–06', number(night) + ' W'],
  ]) + rows([
    ['Lun–ven', daily(weekdays)], ['Sab–dom', daily(weekend)],
    ['Picco · ' + dayLabel(peak.date) + ' ore ' + time(peak.index), number(peak.watts / 1000, 3) + ' kW'],
  ]) + `<p>Le stagioni usano i registri mensili. Le altre statistiche usano ${valid} giorni su ${expected}.
    Mancano ${expected - valid - Object.keys(audit.excluded).length} giorni di letture. Giorni esclusi dal calcolo · ${Object.keys(audit.excluded).length}.
    Duplicati rimossi · ${audit.duplicates}. Rettifiche · ${audit.corrections}. Il picco è la media massima su 15 minuti del file letture.</p>`;
}

const bandNames = ['00–06', '06–12', '12–18', '18–24'];
const kwhLabel = n => number(n, 2) + ' kWh';
const deltaLabel = n => (n > 0 ? '+' : '') + kwhLabel(n);

function renderRecent(meter, usage, data) {
  const { latest, month, count, total, bands, top, price, priceMonth, peak, night, match } = usage;
  const last = Number(latest.slice(8));
  const estimate = value => price == null ? '—' : euro(value * price);
  const provider = data.bands[data.latest] ? 'Octopus Italia · fasce' :
    meter.recent?.octopus?.[data.latest] ? 'Octopus Italia · API' : 'Portale Consumi · CSV';
  el('range').textContent = 'Ultima lettura · ' + dayLabel(data.latest) + ' ' + data.latest.slice(0,4);
  el('summary').innerHTML = `
    <div class="eyebrow">${capital(label(data.month))} · ${data.count} giorni rilevati</div>
    <strong>${unit(number(data.total, 3), 'kWh')}</strong>
    <div class="metrics"><div>Media giornaliera<b>${kwhLabel(data.total / data.count)}</b></div>
      <div>Quota consumi stimata<b>${euro(data.total*data.rate)}</b></div></div>
    <p class="comparison">${provider} · ${data.paired ? deltaLabel(data.change)+' su '+data.paired+' giorni rispetto a '+label(shift(data.month,-1),'short') : 'Confronto assente'}</p>`;
  el('curve-period').textContent = 'Curve fino al ' + dayLabel(latest) + ' ' + latest.slice(0,4);
  el('sample').textContent = count + ' giorni su ' + last;
  el('breakdown').innerHTML = bands.map((v, i) => {
    const share = total ? v / total * 100 : 0;
    return `<div class="band ${i === top && total ? 'top-band' : ''}">
      <b>${bandNames[i]}</b><i style="--width:${bands[top] ? v / bands[top] * 100 : 0}%"></i>
      <span>${kwhLabel(v)}</span><span>${number(share, 1)}%</span><b>${estimate(v)}</b></div>`;
  }).join('');
  el('estimate').textContent = priceMonth
    ? `Stima della sola quota consumi al prezzo medio di ${label(priceMonth)} (${number(price, 3)} €/kWh), uguale per tutte le ore. Esclusi costi fissi, imposte e canone.`
    : 'Prezzo medio della quota consumi non disponibile.';
  el('comparison-title').textContent = 'Rispetto a ' + label(usage.previous);
  const increase = Math.max(...match.changes);
  const main = match.changes.indexOf(increase);
  const change = match.after - match.before;
  const reason = increase > 0.001 && change > 0
    ? `L’aumento maggiore è tra le ${main * 6} e le ${main * 6 + 6} (${deltaLabel(increase)}).`
    : '';
  el('comparison').innerHTML = (match.count
    ? `<strong>${deltaLabel(change)}</strong><p>Nei ${match.count} giorni confrontabili il consumo passa da ${kwhLabel(match.before)} a ${kwhLabel(match.after)}. ${reason}</p>`
    : '<p>Mancano giorni corrispondenti nel mese precedente.</p>') +
    rows([['Media 00–06', number(night) + ' W'],
      ['Picco su 15 minuti', number(peak.watts / 1000, 3) + ' kW'],
      ['Quando', dayLabel(peak.date) + ' · ' + time(peak.index)]]);
  const source = meter.recent?.days[latest] ? meter.recent : meter;
  showCurve(source, month, last);
}

function dashboard(payload) {
  const { year, bills, updated, meter, equipment, octopus } = payload;
  const data = model(payload);
  const views = tools(el('tools'), data);
  projection(el('projection'), data);
  if (!payload.demo) archive(el('archive'), payload);
  const measured = meter ? sum(Object.values(meter.months)) : null;
  if (equipment?.length) {
    el('equipment').hidden = false;
    for (const [name, description] of equipment) {
      const paragraph = document.createElement('p');
      const heading = document.createElement('b');
      heading.textContent = name;
      paragraph.append(heading, description);
      el('equipment').append(paragraph);
    }
  }
  const keys = period(year.end);
  const average = averages(keys[0], measured ?? year.kwh, keys.length);
  const usage = meter && recentUsage({ ...meter.days, ...meter.recent?.days }, bills);
  document.querySelector('[data-view="recent"]').hidden = !usage;
  let mode = usage ? 'recent' : 'kwh';
  let index = keys.length - 1;

  const range = capital(label(keys[0], 'short')) + ' – ' + label(year.end, 'short');
  if (meter) insights(meter, average.days);
  el('source').textContent = payload.demo ? 'Dati simulati' : 'Fonti · Portale Consumi e bollette';
  if (!payload.demo) {
    if (Object.keys(octopus.days).length || meter.recent?.octopus) el('source').textContent += ' e Octopus Italia';
    const link=document.createElement('a');
    link.href='/importa';
    link.textContent='Importa tabella Octopus';
    el('source').after(link);
  }
  el('updated').textContent = 'Importazione del ' + new Date(updated + 'T12:00Z').toLocaleDateString('it-IT');

  function render() {
    const recent = mode === 'recent';
    tabs.forEach(b => b.setAttribute('aria-pressed', b.dataset.view === mode));
    el('page-title').textContent = recent ? 'Consumi recenti' : 'Panoramica';
    el('range').classList.toggle('freshness', recent);
    el('recent').hidden = !recent;
    const custom = mode === 'insights' || mode === 'sim';
    el('archive').hidden = mode !== 'amount';
    el('tools').hidden = !custom;
    el('range').hidden = custom;
    document.querySelector('.hero').hidden = custom;
    el('history').hidden = recent || custom;
    el('analysis').hidden = true;
    document.querySelector('.insights').hidden = recent;
    if (custom) {
      el('measurements').hidden = true;
      el('page-title').textContent = mode === 'insights' ? 'Analisi dei consumi' : 'Simula il risparmio';
      views(mode);
      return;
    }
    if (recent) {
      el('measurements').hidden = false;
      renderRecent(meter, usage, data);
      return;
    }
    el('range').textContent = range;
    const energy = mode === 'kwh';
    const value = n => energy ? number(n, 2) + ' kWh' : euro(n);
    const fromMeter = energy && !!meter;
    el('measurements').hidden = !fromMeter;
    el('legend').hidden = fromMeter;
    const total = unit(number(fromMeter ? measured : year[mode], fromMeter || !energy ? 2 : 0), energy ? 'kWh' : '€');
    const daily = energy ? number(average.daily, 2) + ' kWh' : euro(year.amount / average.days);
    const secondary = energy ? euro(year.amount) : value(year.amount / keys.length);
    const difference = measured - year.kwh;
    el('summary').innerHTML = `
      <div class="eyebrow">${energy ? 'Consumo' : 'Spesa'} in 12 mesi</div>
      <strong>${total}</strong>
      <div class="metrics"><div>Media giornaliera<b>${daily}</b></div>
      <div>${energy ? 'Spesa totale' : 'Media mensile'}<b>${secondary}</b></div></div>`;
    if (fromMeter) {
      const comparison = document.createElement('p');
      comparison.className = 'comparison';
      comparison.textContent = (difference > 0 ? '+' : '') + number(difference, 2) + ' kWh rispetto alle bollette';
      el('summary').append(comparison);
    }
    el('title').textContent = energy ? 'Consumi mensili · kWh' : 'Spesa mensile · €';
    const values = keys.map(k => fromMeter ? meter.months[k] : bills[k]?.[mode]);
    const known = values.filter(Number.isFinite);
    el('coverage').textContent = known.length + ' mesi su 12';
    const step = Math.ceil(Math.max(1, ...known) / 30) * 10;
    el('plot').innerHTML = [3, 2, 1, 0].map(i =>
      `<div class="tick" style="bottom:${100 * i / 3}%">${step * i}</div>`).join('') +
      keys.map((k, i) => {
        const n = values[i];
        const present = Number.isFinite(n);
        const description = label(k) + ', ' + (present ? value(n) : 'dato assente');
        return `<button class="column" aria-label="${description}" title="${description}">
          <span class="${present ? 'bar' : 'missing'}" style="height:${present ? 100 * n / (3 * step) : 0}%">
          ${present ? '<b>' + number(n, energy ? 0 : 2) + '</b>' : ''}</span>
          <span class="short">${label(k, 'short').slice(0, 3)}</span>
        </button>`;
      }).join('');
    el('plot').querySelectorAll('button').forEach((button, i) => button.onclick = () => select(i));
    select(index);
  }

  function select(i) {
    index = i;
    const key = keys[i];
    const bill = bills[key];
    el('month').textContent = capital(label(key));
    el('prev').disabled = i === 0;
    el('next').disabled = i === keys.length - 1;
    el('plot').querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', j === i));
    el('analysis').hidden = true;
    const kwh = meter?.months[key] ?? bill?.kwh;
    if (!Number.isFinite(mode === 'kwh' ? kwh : bill?.amount)) {
      el('readout').innerHTML = '<p class="empty">Dato mensile assente nelle note. Il totale annuale comprende anche questo mese.</p>';
      return;
    }
    if (mode === 'kwh') {
      const avg = averages(key, kwh);
      if (meter) showCurve(meter, key);
      const delta = kwh - bill?.kwh;
      const trend = meter && Number.isFinite(delta)
        ? `<p class="trend">${delta > 0 ? '+' : ''}${number(delta, 2)} kWh rispetto ai ${number(bill.kwh)} in bolletta</p>`
        : '';
      el('readout').innerHTML = `<strong>${unit(number(kwh, meter ? 2 : 0), 'kWh')}</strong>${trend}` +
        rows([['Media giornaliera', number(avg.daily, 2) + ' kWh'], ['Potenza media', number(avg.watts) + ' W'],
          ['Bolletta', Number.isFinite(bill?.amount) ? euro(bill.amount) : '—']]);
    } else {
      const hasPrice = !bill.quantityMismatch && Number.isFinite(bill.variable) && bill.kwh > 0;
      const other = bill.amount - bill.variable - (bill.tv ?? 0);
      el('readout').innerHTML = `<strong>${unit(number(bill.amount, 2), '€')}</strong>` +
        rows([['Quota consumi', Number.isFinite(bill.variable) ? euro(bill.variable) : '—'],
          ['Prezzo medio della quota', hasPrice ? number(bill.variable / bill.kwh, 3) + ' €/kWh' : '—'],
          ['Canone TV', bill.tv == null ? 'Non indicato' : euro(bill.tv)],
          ['Altre voci incluse', Number.isFinite(other) ? euro(other) : '—']]);
      if (bill.quantityMismatch) el('readout').insertAdjacentHTML('beforeend','<p class="note">I kWh della quota consumi differiscono dal riepilogo. Prezzo medio da verificare.</p>');
      const change = bill.quantityMismatch || bills[shift(key,-1)]?.quantityMismatch ? null : compare(bills[shift(key, -1)], bill);
      if (change) {
        el('analysis').innerHTML = `<h2>Quota consumi rispetto a ${label(shift(key, -1))}</h2>` +
          rows([['Effetto dei kWh consumati', signed(change.quantity)], ['Effetto del prezzo medio', signed(change.price)],
            ['Variazione complessiva', signed(change.total)]]) +
          '<p>La stima applica il prezzo medio del mese precedente ai kWh in più o in meno. Le altre voci della bolletta restano escluse.</p>';
        el('analysis').hidden = false;
      }
    }
  }

  el('prev').onclick = () => select(index - 1);
  el('next').onclick = () => select(index + 1);
  const tabs = document.querySelectorAll('nav button');
  for (const tab of tabs) tab.onclick = () => {
    mode = tab.dataset.view;
    render();
  };
  render();
  el('dashboard').hidden = false;
}

try {
  const response = await fetch('/dati');
  if (!response.ok) throw new Error('Dati assenti');
  const payload = await response.json();
  el('demo').hidden = !payload.demo;
  const { contract } = payload.octopus;
  const reference = payload.bills[contract.reference];
  contract.rate = reference.variable / reference.kwh;
  if (!payload.demo) Object.assign(payload.bills, localBills());
  dashboard(payload);
} catch {
  el('error').hidden = false;
}
