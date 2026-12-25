import { averages, period, shift, sum } from './energy.mjs';

export const datesOf = (obj, month = '') => Object.keys(obj).filter(d => d.startsWith(month)).sort();
const avg = values => values.length ? sum(values) / values.length : null;
const quantile = (values, q) => values.length
  ? [...values].sort((a,b) => a-b)[Math.floor((values.length - 1) * q)] : null;
const before = (day, n) => new Date(Date.parse(day) - n * 86400000).toISOString().slice(0, 10);
const night = curve => sum(curve.slice(0, 24)) / 6;
export const hourly = curve => Array.from({length:24}, (_, h) => sum(curve.slice(h*4, h*4+4)));

// Mantiene serie separate. Una riga F1/F2/F3 non ha dettaglio orario.
export function model({meter, bills, octopus, year}) {
  const curves = {...meter.days, ...meter.recent?.days};
  const bands = octopus.days;
  const daily = Object.fromEntries([...new Set([...Object.keys(curves), ...Object.keys(bands)])]
    .map(d => [d, sum(bands[d] ?? curves[d]) / 1000]));
  const dates = datesOf(daily);
  const latest = dates.at(-1);
  const month = latest.slice(0,7);
  const months = [...new Set(dates.map(d => d.slice(0,7)))];
  const contract = octopus.contract;
  const reference = bills[contract.reference];
  const rate = contract.rate ?? reference.variable / reference.kwh;
  const calendar = datesOf(daily,month);
  const total = sum(calendar.map(d => daily[d]));
  const count = calendar.length;
  const length = averages(month, 0).days;
  const forecast = total / count * length;
  const amount = kwh => (contract.fixed + contract.power + (rate + contract.duty) * kwh) * (1 + contract.vat);
  const paired = calendar.filter(d => daily[shift(month,-1)+d.slice(7)] != null);
  const change = sum(paired.map(d => daily[d] - daily[shift(month,-1)+d.slice(7)]));
  return {curves,bands,daily,dates,month,months,latest,count,total,forecast,length,amount,rate,
    contract,bills,year,source:octopus.source,paired:paired.length,change,pun:octopus.pun};
}

// Per ogni giorno la base di confronto contiene solo i precedenti 28 giorni disponibili.
export function inspect({daily, curves}, month, threshold = 30) {
  const days = datesOf(daily, month);
  const detailed = datesOf(curves, month);
  const flags = [];
  for (const d of days) {
    const history = Array.from({length:28}, (_,i) => before(d,i+1));
    const check = (values, value, kind) => {
      if (values.length < 7) return;
      const base = quantile(values, .5);
      if (base > 0 && value > base * (1 + threshold/100)) flags.push({d, kind, value, base, pct:(value/base - 1)*100});
    };
    check(history.map(k=>daily[k]).filter(Number.isFinite),daily[d],'Giorno');
    if (curves[d]) check(history.filter(k=>curves[k]).map(k=>night(curves[k])),night(curves[d]),'Notte');
  }
  const minima = detailed.map(d => quantile(curves[d],.1)*4);
  const peaks = detailed.map(d => curves[d].indexOf(Math.max(...curves[d])));
  const frequency = Array.from({length:24}, (_,h) => peaks.filter(i=>Math.floor(i/4)===h).length);
  const max = Math.max(...frequency);
  const cold = ['11','12','01','02','03'].includes(month.slice(-2));
  const baseline = quantile(minima, .5);
  const summer = datesOf(curves).filter(d => d < days[0] && ['06','07','08'].includes(d.slice(5,7)));
  const summerBase = quantile(summer.map(d=>quantile(curves[d],.1)*4),.5);
  return {days,detailed,flags:flags.sort((a,b)=>b.pct-a.pct),baseline,
    night:avg(detailed.map(d=>night(curves[d]))), hour:frequency.indexOf(max), repeat:max,
    winterDelta:cold && summer.length>=14 && baseline!=null ? baseline-summerBase : null};
}

export function estimatePeriod(daily, start, end) {
  if (!start || !end || start>end) return null;
  const dates=datesOf(daily).filter(day=>day>=start && day<=end);
  if (!dates.length) return null;
  const kwh=sum(dates.map(d=>daily[d]));
  return {kwh, count:dates.length, expected:(Date.parse(end)-Date.parse(start))/86400000+1, watts:kwh*1000/(dates.length*24)};
}

// Il confronto si limita a materia prima e commercializzazione sullo stesso volume.
export function simulate({year, bands, pun, contract}, {fixed, prices, fee, spread, indexChange}) {
  const keys=period(year.end);
  let indexed=0, flat=0, multi=0;
  const totals=[0,0,0];
  for (const key of keys) {
    const dates=datesOf(bands,key);
    if (!pun[key] || dates.length!==averages(key,0).days) return null;
    for (const day of dates) bands[day].forEach((wh,i)=>{
      const volume=wh/1000;
      totals[i]+=volume;
      indexed+=volume*(pun[key][i]*(1+indexChange/100)+spread);
      flat+=volume*fixed;
      multi+=volume*prices[i];
    });
  }
  return {totals, indexed:indexed+12*contract.fee, flat:flat+12*fee, multi:multi+12*fee};
}

export function powerCheck({curves,year,contract}, kw) {
  const keys=period(year.end);
  const days=datesOf(curves).filter(d=>keys.includes(d.slice(0,7)));
  let over=0,peak=0,events=0;
  for (const d of days) {
    const watts=curves[d].map(v=>v*4);
    peak=Math.max(peak,...watts);
    const count=watts.filter(v=>v>kw*1000).length;
    if(count) over++;
    events+=count;
  }
  return {over,events,peak:peak/1000,count:days.length,delta:(kw-contract.kw)*contract.power/contract.kw*12};
}
