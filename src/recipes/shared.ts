// Stable, readable source is included in each downloaded HTML, even after minifying the host.
export const runtime = `
const $ = selector => document.querySelector(selector);
const app = $('#app'), actions = $('#actions'), dialog = $('dialog'), form = $('form');
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const day = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
function shift(offset, date = new Date()) {
  const next = new Date(date);
  next.setDate(next.getDate()+offset);
  return next;
}
const uid = () => Math.random().toString(36).slice(2);
const field = (label,name,value,attrs='') => \`<label>\${label}<input name="\${name}" required value="\${escape(value)}" \${attrs}></label>\`;
const text = (label,value='') => field(label,'title',value,'type="text" maxlength="80"');
const select = (label,name,items,value) => \`<label>\${label}<select name="\${name}">\${items.map((item,i)=>\`<option value="\${i}" \${i===value?'selected':''}>\${item}</option>\`).join('')}</select></label>\`;
const icons = {
  plus:'M12 5v14M5 12h14', tick:'M5 12l5 5 9-10', right:'M9 6l6 6-6 6', left:'M15 6l-6 6 6 6',
  edit:'M13 6l5 5m-3-7a3.54 3.54 0 015 5L9 20l-6 1 1-6Z',
  clock:'M12 7v5l3 2M3 12a9 9 0 1 1 18 0 9 9 0 0 1-18 0',
  calendar:'M7 3v4m10-4v4M4 10h16M6 5h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V7q0-2 2-2',
  reset:'M4 4v6h6M4 10a8.5 8.5 0 1 1 2 8'
};
const icon = name => \`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="\${icons[name]}"/></svg>\`;
const btn = (label,cmd,id='',style='',aria='') => \`<button data-cmd="\${cmd}" data-id="\${escape(id)}" class="\${style}" \${aria?'title="'+escape(aria)+'" aria-label="'+escape(aria)+'"':''}>\${label}</button>\`;
const plus = (label,cmd='add') => btn(icon('plus')+label,cmd,'','primary');
function read(initial) {
  try { return JSON.parse(localStorage.getItem(key)) ?? initial; }
  catch { $('#warning').hidden=false; return initial; }
}
function save() {
  try { localStorage.setItem(key, JSON.stringify(state)); $('#warning').hidden=true; }
  catch { $('#warning').hidden=false; }
  draw();
}
function modal(title,html,submit,remove) {
  $('#dialogTitle').textContent=title;
  $('#fields').innerHTML=html;
  $('#remove').hidden=!remove;
  $('#remove').textContent='删除';
  $('#remove').onclick=()=>{
    if ($('#remove').textContent==='删除') { $('#remove').textContent='确认删除'; return; }
    dialog.close(); remove(); save();
  };
  // Preview frames disallow native form submission.
  form.onkeydown=event=>{
    if (event.key==='Enter' && !event.isComposing && event.target.tagName==='INPUT') {
      event.preventDefault();
      $('#submit').click();
    }
  };
  $('#submit').onclick=()=>{
    if (!form.reportValidity()) return;
    const data=Object.fromEntries(new FormData(form));
    if ('title' in data && !(data.title=data.title.trim())) { form.elements.namedItem('title').focus(); return; }
    dialog.close(); submit(data); save();
  };
  $('#close').onclick=()=>dialog.close();
  dialog.showModal();
  $('#fields input')?.focus();
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-cmd]');
  if (button) act(button.dataset.cmd,button.dataset.id);
});
`

export const style = `
*{box-sizing:border-box}
:root{
  --bg:#f6f7fa;--paper:white;--ink:#1f2431;--muted:#697385;--line:#e3e6ed;
  --tint:color-mix(in srgb,var(--accent) 10%,var(--paper));
  --strong:color-mix(in srgb,var(--accent) 72%,#111);--soft:color-mix(in srgb,var(--paper),var(--bg));
  font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
  font-variant-numeric:tabular-nums;
}
.dark{color-scheme:dark;--bg:#13161e;--paper:#20232e;--line:#363a48;--ink:#f0f3f9;--muted:#acb3c0;--strong:color-mix(in srgb,var(--accent) 56%,white);--tint:color-mix(in srgb,var(--accent) 18%,var(--paper))}
body{margin:0;background:var(--bg);color:var(--ink)}
main{width:min(100%,1200px);margin:auto;padding:clamp(14px,3.7vw,42px)}
h1,h2,h3,p{margin:0;overflow-wrap:anywhere}
h1{font-size:clamp(18px,2.8vw,25px);letter-spacing:-.05em}
h2{font-size:18px;letter-spacing:-.03em}h3{font-size:15px}small,.muted{color:var(--muted);font-size:12px}
.row,.brand,header,.foot,#actions{display:flex;align-items:center;gap:10px}
header,.row{justify-content:space-between}
header{margin-bottom:clamp(18px,3vw,32px);gap:10px}
#actions{flex:none}
.logo{flex:none;display:grid;place-items:center;width:37px;height:37px;background:var(--accent);color:var(--on-accent);border-radius:12px}
.logo svg{width:25px;height:25px}
button,input,select{font:inherit;color:inherit;background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:9px 12px;min-width:0}
button{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-color:transparent;cursor:pointer;font-size:13px;font-weight:550;transition:background .16s,filter .16s,transform .16s}
button:hover{filter:brightness(.94)}button:active{transform:scale(.97)}
button[disabled]{opacity:.45;pointer-events:none}
:focus-visible{outline:2px solid var(--strong);outline-offset:2px}
button[hidden]{display:none}
button.primary{background:var(--accent);color:var(--on-accent);padding:10px 16px}
button.small{border:0;background:none;color:var(--muted);padding:6px;min-height:30px;min-width:30px}
button.small:hover{color:var(--strong);background:var(--tint)}
button.danger{color:#df5744;background:none}
.panel{border-radius:20px;border:1px solid var(--line);padding:clamp(14px,2.6vw,28px);background:var(--paper)}
.empty{padding:26px 0;text-align:center;color:var(--muted)}
#warning{background:#ffedce;color:#7b3600;padding:8px;margin-bottom:8px;border-radius:8px}
dialog{color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:20px;width:min(385px,93vw);padding:22px;box-shadow:0 24px 60px #10162120}
dialog::backdrop{background:#10162166;backdrop-filter:blur(4px)}
#close{font-size:24px;padding:0 8px;line-height:1.3;color:var(--muted)}
label{display:grid;font-size:13px;font-weight:550;gap:6px;margin-top:14px;color:var(--muted)}
input,select{font-weight:400;font-size:14px;color:var(--ink)}
.foot{margin-top:24px;justify-content:space-between}#submit{margin-left:auto;min-width:85px}
@media(max-width:480px){.logo{width:32px;height:32px}.logo svg{width:22px;height:22px}button.primary{padding:9px 12px}.brand{gap:8px}}
`
