import { test } from 'node:test';
import assert from 'node:assert/strict';
import { download, household, readings, normalize, merge } from '../octopus.mjs';

const day = '2025-01-03';
const iso = ms => new Date(ms).toISOString();
function intervals(start = day + 'T00:00:00+01:00') {
  const ms = Date.parse(start);
  return Array.from({ length: 96 }, (_, i) => ({
    startAt: iso(ms + i * 900000), endAt: iso(ms + (i + 1) * 900000),
    value: '0.125', unit: 'kWh',
  }));
}

test('Ricostruisce 96 quarti locali, anche in ordine inverso e con unità miste', () => {
  const nodes = intervals();
  Object.assign(nodes[0], { unit: 'Wh', value: '80' });
  assert.deepEqual(normalize(nodes.reverse(), day, day)[day], [80, ...Array(95).fill(125)]);
  assert.deepEqual(normalize(nodes, '2025-01-04', '2025-01-06'), {});
});

test('Scarta giorni incompleti, stime, immissioni, cambi d’ora e durata diversa', () => {
  for (const change of [{ endAt: day + 'T10:00:00Z' },
    { metaData: { utilityFilters: { readingQuality: 'ESTIMATE' } } },
    { metaData: { utilityFilters: { readingDirection: 'GENERATION' } } }]) {
    const nodes = intervals();
    Object.assign(nodes[25], change);
    assert.deepEqual(normalize(nodes, day, day), {});
  }
  for (const start of ['2025-03-30T00:00:00+01:00', '2025-10-26T00:00:00+02:00']) {
    assert.deepEqual(normalize(intervals(start), '2025-01-01', '2025-12-31'), {});
  }
});

test('Rifiuta doppioni, energia negativa e unità inattese', () => {
  const nodes = intervals();
  assert.throws(() => normalize([...nodes, nodes[0]], day, day), /duplicati/);
  nodes[0].value = '-0.005';
  assert.throws(() => normalize(nodes, day, day), /precisione/);
  Object.assign(nodes[0], { unit: 'kW', value: '1' });
  assert.throws(() => normalize(nodes, day, day), /precisione/);
});

const account = { viewer: { accounts: [{ properties: [{ id: 'one', electricitySupplyPoints: [{ pod: 'TEST' }] }] }] } };
test('Accesso con chiave e paginazione su una sola proprietà', async () => {
  const calls = [];
  const request = async (q, vars, token) => {
    calls.push(q);
    if (q.includes('obtainKrakenToken')) {
      assert.deepEqual(vars.input, { APIKey: 'example' });
      return { obtainKrakenToken: { token: 'session' } };
    }
    assert.equal(token, 'session');
    if (q === household) return account;
    assert.equal(q, readings);
    assert.equal(vars.id, 'one');
    assert.equal(vars.to, day);
    assert.equal(vars.filters[0].electricityFilters.readingQuality, 'ACTUAL');
    const pageInfo = { hasNextPage: !vars.cursor, endCursor: 'next' };
    const batch = vars.cursor ? intervals().slice(50) : intervals().slice(0, 50);
    return { property: { measurements: { pageInfo, edges: batch.map(node => ({ node })) } } };
  };
  const days = await download('TEST', { key: 'example' }, day, request, '2025-01-04');
  assert.equal(calls.length, 4);
  assert.deepEqual(days[day], Array(96).fill(125));
});

test('Prima di leggere le misure verifica il POD e rifiuta proprietà ambigue', async () => {
  for (const pods of [['OTHER'], ['TEST', 'OTHER']]) {
    const request = async q => {
      assert.equal(q, household);
      return { viewer: { accounts: [{ properties: [{ id: 'x', electricitySupplyPoints: pods.map(pod => ({ pod })) }] }] } };
    };
    await assert.rejects(download('TEST', { accessToken: 'example' }, day, request), /fornitura/);
  }
});

test('Rispetta l’archivio ARERA, applica rettifiche Octopus senza duplicati', () => {
  const recent = { days: { '2025-01-02': [3] }, audit: { excluded: {} } };
  const data = { year: { end: '2024-12' }, meter: { recent } };
  const batch = { '2024-12-31': [1], '2025-01-02': [2], [day]: [4] };
  assert.ok(merge(data, batch));
  assert.deepEqual(recent.days, { '2025-01-02': [3], [day]: [4] });
  assert.deepEqual(recent.octopus, { [day]: true });
  assert.equal(merge(data, batch), false);
  assert.ok(merge(data, { [day]: [5] }));
  assert.deepEqual(recent.days[day], [5]);
});
