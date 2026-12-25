import { parseTable } from '../public/fasce.mjs';
import { shift, sum } from '../public/energy.mjs';

export class InvalidReading extends Error {}

// Lo storico del Portale Consumi rimane separato. Non creiamo curve dai totali.
export function mergeTable(data, input, pod, today) {
  if (!pod || input.pod!==pod) throw new InvalidReading('Fornitura diversa. Nessun aggiornamento.');
  const rows=parseTable(input.text);
  const old=data.octopus.days;
  const start=shift(today.slice(0,7),-1)+'-01';
  const recent=Object.keys(rows).filter(day=>day>=start && day<today);
  const overlap=recent.filter(d=>old[d]);
  if (overlap.length && !overlap.some(d=>Math.abs(sum(old[d])-sum(rows[d]))<=30))
    throw new InvalidReading('Lo storico non coincide con Octopus. Controlla la fornitura.');
  if (!recent.length) throw new InvalidReading('Nessun giorno concluso con dati disponibili.');
  const changes=recent.filter(d=>!old[d] || rows[d].some((wh,i)=>wh!==old[d][i]));
  for (const day of changes) old[day]=rows[day];
  if (changes.length) {
    data.octopus.imported=today;
    data.octopus.source='chrome';
  }
  return {count:changes.length,latest:Object.keys(old).sort().at(-1)};
}
