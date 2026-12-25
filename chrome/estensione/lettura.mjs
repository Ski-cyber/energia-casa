// La scheda dedicata usa il profilo attivo. Non conserviamo l'URL personale.
export function consumiUrl(url) {
  if (!url) return null;
  const {origin, pathname} = new URL(url);
  const account = pathname.match(/^\/area-personale\/account\/(A-[a-zA-Z0-9]+)(?:\/|$)/);
  if (origin !== 'https://octopusenergy.it' || !account) return null;
  return origin + '/area-personale/account/' + account[1] + '/consumi';
}

// Questa funzione viene eseguita nel contesto isolato dell'estensione.
// Si ferma se cambiano i gruppi di pulsanti o il formato della tabella.
export async function leggiPagina() {
  const wait = async fn => {
    const end = Date.now() + 15000;
    do {
      const result = fn();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve,300));
    } while (Date.now() < end);
    throw Error('Vista non disponibile');
  };
  const visible = node => node.getClientRects().length > 0;
  const buttons = () => [...document.querySelectorAll('button')].filter(visible);
  const pair = pressed => {
    const groups = new Set(buttons().filter(b => !b.innerText.trim() &&
      b.hasAttribute('aria-pressed') === pressed).map(b => b.parentElement));
    const pairs = [...groups].map(g => [...g.querySelectorAll('button')])
      .filter(group => group.length === 2 && group.every(b => visible(b) && !b.innerText.trim()
        && b.hasAttribute('aria-pressed') === pressed));
    return pairs.length === 1 ? pairs[0] : null;
  };
  const month = () => buttons().find(b => b.innerText.trim() === 'Mese' &&
    b.parentElement.innerText.includes('Anno') && b.parentElement.innerText.includes('Sett'));
  const pod = () => {
    const ids = new Set(document.body.innerText.match(/\bIT\d{3}E\d+\b/g));
    return ids.size === 1 ? [...ids][0] : null;
  };
  const table = () => {
    const t = document.querySelector('table[aria-label="Consumption table"]');
    if (!t || !visible(t) || !t.rows.length) return null;
    const rows = [...t.rows].map(r => [...r.cells].map(c => c.innerText.trim()));
    if (rows[0][0] !== 'Mese' || !rows.every(r => r.length === 5)) return null;
    return rows;
  };
  const period = offset => {
    const now = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
    const date = new Date(now.slice(0,7) + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+offset);
    return date.toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
  };
  const read = offset => wait(() => {
    const rows = table();
    const label = period(offset);
    if (!rows || rows.length < 2 || !rows.slice(1).every(r => r[0].endsWith(' '+label))) return null;
    return rows.map(r => r.join('\t')).join('\n');
  });
  const button = await wait(() => document.querySelector('h1')?.innerText.trim() === 'I tuoi consumi' && month());
  if (button.getAttribute('aria-pressed') !== 'true') button.click();
  await wait(() => month()?.getAttribute('aria-pressed') === 'true');
  if (!table()) {
    const list = await wait(() => pair(true)?.[1]);
    if (list.getAttribute('aria-pressed') !== 'true') list.click();
  }
  const current = await read(0);
  const supply = await wait(pod);
  // Rileggere il mese precedente copre i ritardi a cavallo di due mesi.
  const prev = await wait(() => pair(false)?.[0]);
  if (prev.disabled) throw Error('Storico non disponibile');
  prev.click();
  const previous = await read(-1);
  if (pod() !== supply) throw Error('Fornitura cambiata');
  return {pod:supply, text:previous+'\n'+current};
}
