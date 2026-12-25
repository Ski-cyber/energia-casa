import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importMeter, updateRecent } from '../import.mjs';
import { profile, seasonal } from '../public/energy.mjs';

const fields = (name, n) => Array.from({ length: n }, (_, i) => name + (i + 1));
const header = ['pod', 'data_lettura', 'tipo_flusso', 'lettura_monoraria', ...fields('lettura_f', 6),
  ...fields('ea', 96), 'er1'].join(';');
const reading = (date, value = '0.025', type = 'Lettura Periodica') =>
  ['TEST', date, type, '', '12', 0, 0, 0, 0, 0, ...Array(96).fill(value), 999].join(';');
const dates = Array.from({ length: 13 }, (_, i) =>
  new Date(Date.UTC(2024, i, 0)).toISOString().slice(0, 10).split('-').reverse().join('/'));
const monthly = ['Data lettura', 'Fascia unica', ...fields('F', 6)].map((name, i) =>
  [name, ...dates.map((d, j) => i === 0 ? d : i === 2 ? j + ',00' : '0')]
    .map(x => '"' + x + ' "').join(';')).join('\r\n');
const load = (...rows) => importMeter([header, ...rows].join('\n'), [monthly], '2024-12');

test('Differenze di fine mese, virgole decimali e rettifiche indipendenti dall’ordine', () => {
  const row = reading('20/12/2024');
  const fix = reading('20/12/2024', '0,030', 'Lettura di Rettifica');
  const data = load(row, row, fix);
  assert.equal(data.audit.duplicates, 1);
  assert.equal(data.audit.corrections, 1);
  assert.deepEqual(data.days, load(fix, row).days);
  assert.equal(data.months['2024-02'], 1);
  assert.equal(profile(data.days).peak.watts, 120);
  assert.equal(seasonal(data.months, [1, 2]), 2 / 60);
  assert.equal(profile(data.days).night, 120);
  assert.equal(JSON.stringify(data).includes('TEST'), false);
});

test('Il cambio di ora e gli intervalli vuoti non introducono zeri', () => {
  const data = load(reading('31/03/2024').replace(';12;', ';3;'),
    reading('27/10/2024'), reading('02/01/2024', ''), reading('03/01/2024', '0'));
  assert.deepEqual(Object.keys(data.days), ['2024-01-03']);
  assert.equal(Object.keys(data.audit.excluded).length, 3);
  assert.equal(profile(data.days).night, 0);
});

test('Blocca POD misti, dati discordanti, righe tronche e registri incompleti', () => {
  const row = reading('15/02/2024');
  assert.throws(() => load(row, row.replace('TEST', 'OTHER')), /fornitura/);
  assert.throws(() => load(row, row.replace('0.025', '1')), /conflitto/);
  assert.throws(() => load(row.slice(0, -6)), /incompleta/);
  assert.throws(() => importMeter(header + '\n' + row, [], '2024-12'), /fine mese/);
});

test('Le letture successive al periodo chiuso restano separate e vincolate alla fornitura', () => {
  const meter = load(reading('20/12/2024'), reading('01/01/2025'));
  const original = header + '\n' + reading('20/12/2024');
  const data = { meter, year: { end: '2024-12' } };
  const newer = header + '\n' + reading('02/01/2025');
  assert.equal(updateRecent(data, newer, original), '2025-01-02');
  assert.deepEqual(Object.keys(meter.days), ['2024-12-20']);
  assert.deepEqual(Object.keys(meter.recent.days), ['2025-01-01', '2025-01-02']);
  assert.throws(() => updateRecent(data, newer.replace('TEST', 'OTHER'), original), /Fornitura/);
  assert.throws(() => updateRecent(data, original, original), /recente/);
});

test('Un CSV del portale sostituisce solo i giorni corrispondenti di Octopus', () => {
  const meter = load(reading('20/12/2024'), reading('01/01/2025'));
  meter.recent.days['2025-01-02'] = Array(96).fill(10);
  meter.recent.days['2025-01-03'] = Array(96).fill(11);
  meter.recent.octopus = { '2025-01-02': true, '2025-01-03': true };
  const data = { meter, year: { end: '2024-12' } };
  const csv = header + '\n' + reading('02/01/2025');
  updateRecent(data, csv, csv);
  assert.deepEqual(meter.recent.octopus, { '2025-01-03': true });
  assert.equal(meter.recent.days['2025-01-02'][0], 25);
  assert.equal(meter.recent.days['2025-01-03'][0], 11);
});
