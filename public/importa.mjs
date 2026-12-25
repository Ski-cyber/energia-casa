import {parseTable} from './fasce.mjs';
import {sum} from './energy.mjs';
const input = document.querySelector('textarea');
const status = document.querySelector('[role=status]');
const save = document.querySelector('#save');
input.oninput = () => { save.hidden = true; status.textContent = ''; };
document.querySelector('#preview').onclick = () => {
  try {
    const data = parseTable(input.value);
    const dates = Object.keys(data).sort();
    status.textContent = dates.length + ' giorni · ' + dates[0] + ' – ' + dates.at(-1) + ' · ' +
      (sum(Object.values(data).map(sum)) / 1000).toLocaleString('it-IT') + ' kWh';
    save.hidden = false;
  } catch (e) { status.textContent = e.message; }
};
save.onclick = async () => {
  save.hidden = true;
  try {
    const r = await fetch('/fasce', {method:'POST', headers:{'Content-Type':'text/plain'}, body:input.value});
    status.textContent = await r.text();
  } catch { status.textContent = 'Salvataggio non riuscito.'; }
};
