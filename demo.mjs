import example from './bollette.example.json' with { type: 'json' };
import { averages, period, sum } from './public/energy.mjs';

// Le curve sono sintetiche. Totali mensili e bollette si ricavano dalle stesse misure.
export function demoData() {
  const { year, bills, octopus } = structuredClone(example);
  const months = {}, days = {};
  const audit = { duplicates: 0, corrections: 0, excluded: {} };
  const curve = Array.from({ length: 96 }, (_, i) =>
    i < 24 ? 25 : i >= 72 && i < 84 ? 160 : 50);

  for (const month of period(year.end)) {
    let wh = 0;
    const length = averages(month, 0).days;
    for (let d = 1; d <= length; d++) {
      const day = month + '-' + String(d).padStart(2, '0');
      const readings = curve.map(value => value + d % 7);
      const total = sum(readings);
      wh += total;
      days[day] = readings;
      octopus.days[day] = [2000, 1500, total - 3500];
    }
    const kwh = wh / 1000;
    months[month] = kwh;
    octopus.pun[month] = [0.12, 0.11, 0.09];
    bills[month] = { kwh, amount: 20 + kwh * 0.2, variable: kwh * 0.2, tv: 0 };
  }
  year.kwh = sum(Object.values(months));
  year.amount = sum(Object.values(bills).map(bill => bill.amount));
  return { demo: true, updated: Object.keys(days).at(-1), year, bills, octopus, meter: { months, days, audit } };
}
