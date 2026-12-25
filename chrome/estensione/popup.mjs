const store=chrome.storage.local;
const button=document.querySelector('button');
const status=document.querySelector('output');
async function render(){
  const {checked,message}=await store.get(['checked','message']);
  if (checked) status.textContent=new Date(checked).toLocaleString('it-IT')+' · '+message;
}
for (const input of document.querySelectorAll('input')){
  input.checked=!!(await store.get(input.id))[input.id];
  input.onchange=async()=>{
    await store.set({[input.id]:input.checked});
    await chrome.runtime.sendMessage('setup');
  };
}
button.onclick=async()=>{
  button.disabled=true;
  status.textContent='Verifico i consumi…';
  try { status.textContent=await chrome.runtime.sendMessage('sync'); }
  catch { status.textContent='Controllo interrotto. Verifica la sessione.'; }
  finally {button.disabled=false;}
};
store.onChanged.addListener(render);
await render();
