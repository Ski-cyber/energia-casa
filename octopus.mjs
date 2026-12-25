import { today } from './import.mjs';

const endpoint = 'https://api.oeit-kraken.energy/v1/graphql/';
const login = `mutation Session($input: ObtainJSONWebTokenInput!) {
  obtainKrakenToken(input: $input) { token }
}`;
export const household = `query Household {
  viewer { accounts { ... on AccountType { properties { id electricitySupplyPoints { pod } } } } }
}`;
export const readings = `query Readings($id: ID!, $from: Date!, $to: Date!, $cursor: String, $filters: [UtilityFiltersInput]!) {
  property(id: $id) {
    measurements(startOn: $from, endOn: $to, timezone: "Europe/Rome",
                 utilityFilters: $filters, first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges { node {
        value unit
        metaData { utilityFilters { ... on ElectricityFiltersOutput { readingQuality readingDirection } } }
        ... on IntervalMeasurementType { startAt endAt }
      } }
    }
  }
}`;

// Nessun reindirizzamento delle credenziali o messaggio grezzo del fornitore nei log.
export async function graphql(query, variables, token) {
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: token }) },
    body: JSON.stringify({ query, variables }),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length || !result.data) {
    const code = result.errors?.[0]?.extensions?.errorCode;
    throw Error('Richiesta Octopus rifiutata · ' + (/^KT-[A-Z]+-\d+$/.test(code) ? code : response.status));
  }
  return result.data;
}

const rome = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const offset = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const clock = day => rome.format(Date.parse(day)).slice(-8);

// Solo giorni conclusi e intervalli effettivi. Nessun riempimento di letture mancanti.
export function normalize(nodes, from, to) {
  const groups = new Map();
  for (const node of nodes) {
    const { startAt, endAt, unit, value } = node;
    const filter = node.metaData?.utilityFilters;
    if ((filter?.readingQuality && filter.readingQuality !== 'ACTUAL') ||
        (filter?.readingDirection && filter.readingDirection !== 'CONSUMPTION')) continue;
    if (![startAt, endAt].every(v => /(?:Z|[+-]\d\d:\d\d)$/.test(v))) continue;
    const start = Date.parse(startAt);
    if (!Number.isFinite(start) || start % 900000 || Date.parse(endAt) - start !== 900000) continue;
    const [day, time] = rome.format(start).split(' ');
    // I giorni da 23 o 25 ore non entrano nella griglia da 96 punti.
    if (day < from || day > to || clock(day) !== clock(offset(day, 1))) continue;
    const slot = Number(time.slice(0, 2)) * 4 + Number(time.slice(3, 5)) / 15;
    const wh = Number(value) * ({ kWh: 1000, Wh: 1 }[unit] ?? NaN);
    if (!/^\d+(\.\d+)?$/.test(value) || !Number.isSafeInteger(Math.round(wh)) ||
        Math.abs(wh - Math.round(wh)) > 1e-6) throw Error('Unità o precisione Octopus non supportata.');
    if (!groups.has(day)) groups.set(day, new Map());
    const slots = groups.get(day);
    if (slots.has(slot)) throw Error('Intervalli Octopus duplicati.');
    slots.set(slot, Math.round(wh));
  }
  const days = {};
  for (const [day, slots] of groups) {
    if (slots.size === 96) days[day] = Array.from({ length: 96 }, (_, i) => slots.get(i));
  }
  return days;
}

export async function download(pod, credentials, last, request = graphql, now = today()) {
  if (!pod) throw Error('Manca la fornitura di riferimento.');
  const token = credentials.accessToken ?? (await request(login, { input: { APIKey: credentials.key } })).obtainKrakenToken?.token;
  if (!token) throw Error('Accesso Octopus non riuscito.');
  const { viewer } = await request(household, {}, token);
  const properties = viewer.accounts.flatMap(a => a.properties ?? []);
  const ids = new Set(properties.filter(p => p.electricitySupplyPoints?.length === 1 &&
    p.electricitySupplyPoints[0].pod === pod).map(p => p.id));
  const [id] = ids;
  if (ids.size !== 1 || !id) throw Error('Nessuna proprietà Octopus con la sola fornitura attesa.');
  const from = [offset(now, -30), offset(last, -2)].sort().at(-1);
  const to = offset(now, -1);
  const filters = [{ electricityFilters: {
    readingQuality: 'ACTUAL', readingDirection: 'CONSUMPTION', readingFrequencyType: 'FIFTEEN_MIN_INTERVAL',
  } }];
  const nodes = [];
  let cursor = null;
  for (let page = 0; page < 35; page++) {
    const { property } = await request(readings, { id, from, to, cursor, filters }, token);
    const { edges, pageInfo } = property.measurements;
    nodes.push(...edges.map(e => e.node));
    if (!pageInfo.hasNextPage) return normalize(nodes, from, to);
    if (!pageInfo.endCursor || cursor === pageInfo.endCursor) break;
    cursor = pageInfo.endCursor;
  }
  throw Error('Paginazione Octopus incompleta.');
}

// Mantiene lo storico chiuso e dà la precedenza ai successivi CSV del Portale Consumi.
export function merge(data, days) {
  const recent = data.meter.recent;
  let changed = false;
  for (const [day, values] of Object.entries(days)) {
    if (day.slice(0, 7) <= data.year.end || recent.days[day] && !recent.octopus?.[day]) continue;
    if (recent.days[day]?.every((v, i) => v === values[i])) continue;
    recent.days[day] = values;
    (recent.octopus ??= {})[day] = true;
    delete recent.audit.excluded[day];
    changed = true;
  }
  return changed;
}
