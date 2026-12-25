const date = key => new Date(key + '-01T00:00:00Z');

export function shift(key, months) {
  const start = date(key);
  start.setUTCMonth(start.getUTCMonth() + months);
  return start.toISOString().slice(0, 7);
}

export function period(end) {
  return Array.from({ length: 12 }, (_, i) => shift(end, i - 11));
}

// Il calendario è italiano anche se il browser si trova in un altro fuso.
const rome = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23' });
export function averages(key, kwh, length = 1) {
  const start = date(key);
  const end = date(shift(key, length));
  const days = (end - start) / 86400000;
  const hours = days * 24 + Number(rome.format(start)) - Number(rome.format(end));
  return { daily: kwh / days, watts: kwh * 1000 / hours, days, hours };
}

// Valuta prima la variazione dei kWh al vecchio prezzo, poi quella del prezzo sui nuovi kWh.
export function compare(previous, current) {
  if (!(previous?.kwh > 0 && current?.kwh > 0) ||
      ![previous.variable, current.variable].every(Number.isFinite)) return null;
  const quantity = (current.kwh - previous.kwh) * previous.variable / previous.kwh;
  const total = current.variable - previous.variable;
  return { quantity, price: total - quantity, total };
}

export const sum = values => values.reduce((a, b) => a + b, 0);

export function profile(days) {
  const entries = Object.entries(days);
  if (!entries.length) return null;
  let peak = { watts: -1 };
  let night = 0;
  let weekend = 0, weekdays = 0, count = 0;
  for (const [date, intervals] of entries) {
    night += sum(intervals.slice(0, 24));
    if ([0, 6].includes(new Date(date).getUTCDay())) {
      weekend += sum(intervals);
      count++;
    } else weekdays += sum(intervals);
    intervals.forEach((wh, i) => {
      if (wh * 4 > peak.watts) peak = { date, index: i, watts: wh * 4 };
    });
  }
  return {
    peak, night: night / (entries.length * 6),
    weekend: count ? weekend / count / 1000 : null,
    weekdays: entries.length > count ? weekdays / (entries.length - count) / 1000 : null,
  };
}

export function seasonal(months, numbers) {
  const entries = Object.entries(months).filter(([key]) => numbers.includes(Number(key.slice(-2))));
  if (entries.length !== numbers.length) return null;
  return sum(entries.map(([, kwh]) => kwh)) / sum(entries.map(([key]) => averages(key, 0).days));
}

// Finestre di sei ore di uguale durata, indipendenti dalle fasce tariffarie.
function timeBands(days, dates) {
  return Array.from({ length: 4 }, (_, i) =>
    sum(dates.map(date => sum(days[date].slice(i * 24, (i + 1) * 24)))) / 1000);
}

export function recentUsage(days, bills) {
  const latest = Object.keys(days).sort().at(-1);
  if (!latest) return null;
  const month = latest.slice(0, 7);
  const previous = shift(month, -1);
  const dates = Object.keys(days).filter(d => d.startsWith(month)).sort();
  const bands = timeBands(days, dates);
  const top = bands.indexOf(Math.max(...bands));
  const stats = profile(Object.fromEntries(dates.map(day => [day, days[day]])));

  // Il confronto considera solo le coppie di giorni presenti in entrambi i mesi.
  const paired = dates.filter(day => days[previous + day.slice(7)]);
  const before = timeBands(days, paired.map(day => previous + day.slice(7)));
  const after = timeBands(days, paired);
  const changes = after.map((v, i) => v - before[i]);
  const priceMonth = Object.keys(bills).filter(key => key <= month &&
    bills[key].kwh > 0 && Number.isFinite(bills[key].variable)).sort().at(-1);
  const price = priceMonth ? bills[priceMonth].variable / bills[priceMonth].kwh : null;
  return { latest, month, previous, count: dates.length, total: sum(bands), bands, top,
    peak: stats.peak, night: stats.night, price, priceMonth,
    match: { count: paired.length, before: sum(before), after: sum(after), changes } };
}
