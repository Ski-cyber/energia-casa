import { sum } from './energy.mjs';

const months = 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre'.split(' ');

// La tabella mensile del portale cambia l'ordine delle tre colonne tra un mese e l'altro.
export function parseTable(text) {
  const values = {};
  let columns;
  const tokens = text.replace(/\s*kWh/gi, '').trim().split(/\s+/);
  const number = value => {
    if (!/^\d{1,4}([.,]\d{1,3})?$/.test(value)) throw Error('Valore in kWh non valido.');
    return Math.round(Number(value.replace(',', '.')) * 1000);
  };
  for (let i = 0; i < tokens.length;) {
    if (/^(Mese|Giorno|Data)$/i.test(tokens[i])) {
      columns = tokens.slice(i + 1, i + 4);
      if (columns.slice().sort().join() !== 'F1,F2,F3' || !/^totale$/i.test(tokens[i+4])) throw Error('Controlla le intestazioni.');
      i += 5;
      continue;
    }
    const [day, name, year] = tokens.slice(i, i + 3);
    const month = months.indexOf(name?.toLowerCase()) + 1;
    const date = [year, String(month).padStart(2, '0'), day.padStart(2, '0')].join('-');
    if (!columns || !/^20\d\d-\d\d-\d\d$/.test(date) || !month || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date || date in values) throw Error('Data mancante, doppia o non valida.');
    const bands = ['F1', 'F2', 'F3'].map(key => number(tokens[i + 3 + columns.indexOf(key)]));
    if (sum(bands) !== number(tokens[i + 6])) throw Error('Somma delle fasce errata il ' + date);
    if (sum(bands)) values[date] = bands;
    i += 7;
  }
  if (!Object.keys(values).length) throw Error('Nessun consumo disponibile.');
  return values;
}
