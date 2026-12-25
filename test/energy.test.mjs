import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averages, period, compare, recentUsage } from '../public/energy.mjs';

test('La finestra di 12 mesi attraversa il cambio di anno', () => {
  const keys = period('2024-02');
  assert.equal(keys.length, 12);
  assert.equal(keys[0], '2023-03');
  assert.equal(keys.at(-1), '2024-02');
  assert.equal(averages(keys[0], 366, 12).daily, 1);
});

test('Le medie distinguono giorni di calendario e ore effettive a Roma', () => {
  assert.deepEqual(averages('2024-03', 743), { days: 31, daily: 743/31, hours: 743, watts: 1000 });
  assert.equal(averages('2024-10', 745).watts, 1000);
  assert.equal(averages('2024-02', 29).hours, 696);
});

test('Prezzo e quantità spiegano la variazione della sola quota consumi', () => {
  assert.deepEqual(compare({ kwh: 100, variable: 20 }, { kwh: 120, variable: 36 }),
    { quantity: 4, price: 12, total: 16 });
});

test('Con mesi mancanti o a consumo zero il confronto non è disponibile', () => {
  const bill = { kwh: 10, variable: 2 };
  assert.equal(compare(undefined, bill), null);
  assert.equal(compare(bill, { kwh: 10 }), null);
  assert.equal(compare({ kwh: 0, variable: 0 }, bill), null);
});

test('Confronta solo gli stessi giorni e usa l’ultima quota disponibile senza guardare al futuro', () => {
  const evening = Array(72).fill(0).concat(Array(24).fill(100));
  const result = recentUsage({
    '2024-12-01': Array(96).fill(25),
    '2024-12-02': Array(96).fill(50),
    '2025-01-01': evening,
    '2025-01-03': evening,
  }, { '2024-12': { kwh: 100, variable: 30 }, '2025-02': { kwh: 50, variable: 20 } });
  assert.equal(result.latest, '2025-01-03');
  assert.equal(result.count, 2);
  assert.equal(result.price, 0.3);
  assert.equal(result.top, 3);
  assert.equal(result.total, 4.8);
  assert.equal(result.match.count, 1);
  assert.equal(result.match.before, 2.4);
  assert.equal(result.match.after, 2.4);
});

test('Il costo rimane assente senza prezzi anche con consumo nullo', () => {
  assert.equal(recentUsage({}, {}), null);
  const result = recentUsage({ '2024-04-30': Array(96).fill(0) }, {});
  assert.equal(result.total, 0);
  assert.equal(result.match.count, 0);
  assert.equal(result.price, null);
});
