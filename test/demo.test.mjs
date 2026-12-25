import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../demo.mjs';
import { model } from '../public/analisi.mjs';
import { sum } from '../public/energy.mjs';

test('La demo produce un anno coerente senza archivio personale', () => {
  const data = demoData();
  const report = model(data);
  assert.equal(report.months.length, 12);
  assert.equal(report.latest, data.updated);
  assert.ok(Number.isFinite(report.amount(report.forecast)));
  for (const [date, curve] of Object.entries(report.curves)) {
    assert.equal(curve.length, 96);
    assert.equal(sum(curve), sum(report.bands[date]));
  }
  assert.equal(sum(Object.values(data.meter.months)), data.year.kwh);
});
