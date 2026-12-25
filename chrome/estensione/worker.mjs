import { consumiUrl, leggiPagina } from './lettura.mjs';

const host = 'it.energiacasa.fasce';
const storage = chrome.storage.local;
const alarm = 'controllo';
const site = 'https://octopusenergy.it/*';
let running = false;

async function sync() {
  if (running) return 'Controllo già in corso.';
  running = true;
  let id;
  let message = 'Apri Consumi in Octopus Italia, verifica l’accesso e riprova.';
  try {
    const pages = await chrome.tabs.query({url:site});
    const urls = new Set(pages.filter(t=>!t.incognito).map(t=>consumiUrl(t.url)).filter(Boolean));
    if (urls.size > 1) message = 'Lascia aperto un solo account Octopus Italia.';
    if (urls.size !== 1) throw Error();
    const [url] = urls;
    const source = pages.find(t=>consumiUrl(t.url)===url && !t.incognito);
    const tab = await chrome.tabs.create({url, active:false, windowId:source.windowId});
    id = tab.id;
    for (let i=0;i<40;i++) {
      const page = await chrome.tabs.get(id);
      if (page.status === 'complete' && page.url && new URL(page.url).pathname.replace(/\/$/,'') === new URL(url).pathname) break;
      if (i===39 || page.status === 'complete' && page.url && !consumiUrl(page.url)) throw Error();
      await new Promise(resolve=>setTimeout(resolve,400));
    }
    const [frame] = await chrome.scripting.executeScript({target:{tabId:id},func:leggiPagina});
    if (!frame?.result?.text) throw Error();
    message = 'Verifica il collegamento al Mac e i permessi della cartella Energia Casa.';
    const result = await chrome.runtime.sendNativeMessage(host,frame.result);
    message = result.message;
    return message;
  } catch { return message; }
  finally {
    if (id!=null) {
      const page=await chrome.tabs.get(id).catch(()=>null);
      if (page && !page.active && page.url?.startsWith('https://octopusenergy.it/')) {
        await chrome.tabs.remove(id).catch(()=>{});
      }
    }
    running=false;
    await storage.set({message,checked:Date.now()});
  }
}

async function setup() {
  const {daily=false} = await storage.get('daily');
  if (!daily) return chrome.alarms.clear(alarm);
  if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm,{periodInMinutes:30});
}
async function tick() {
  const {daily,lastDay} = await storage.get(['daily','lastDay']);
  const now=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'}).format(new Date());
  const day=now.slice(0,10);
  if (!daily || running || lastDay === day || Number(now.slice(-5,-3)) < 13) return;
  await storage.set({lastDay:day});
  await sync();
}
chrome.alarms.onAlarm.addListener(a=>{ if(a.name===alarm) return tick(); });
chrome.runtime.onStartup.addListener(async()=>{ await setup(); await tick(); });
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onMessage.addListener((action,sender,reply)=>{
  if (sender.url!==chrome.runtime.getURL('popup.html')) return;
  if (action==='sync') sync().then(reply);
  else if (action==='setup') setup().then(()=>reply(true));
  else return;
  return true;
});
