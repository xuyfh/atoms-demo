export const tracker = {
  title: '每日打卡',
  color: '#b64c25',
  mark: '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4m8-4v4M8 13l3 3 5-5"/></svg>',
  css: `
.light{--bg:#faf8f4}
main{max-width:980px}
.banner{position:relative;overflow:hidden;border-radius:22px;background:var(--tint);color:var(--strong);padding:20px 26px;isolation:isolate;min-height:148px}
.banner h2{font-size:15px}
.banner b{font-size:44px;line-height:1.4;font-weight:550;letter-spacing:-.04em}
.banner svg{position:absolute;right:0;bottom:0;height:100%;z-index:-1;color:var(--accent)}
.banner p{font-size:13px}
.tools{margin:20px 0 16px;gap:12px}
.nav{display:flex;align-items:center;gap:6px}
.nav button{font-size:12px;padding:7px 10px;border:1px solid var(--line)}
.list{padding:6px 20px}
.entry{display:grid;grid-template-columns:minmax(120px,1fr) repeat(7,minmax(36px,64px)) 32px;align-items:center;padding:18px 0;gap:6px}
.entry+.entry{border-top:1px solid var(--line)}
.entry button:first-child{text-align:left;padding:0;justify-content:start;display:block;overflow-wrap:anywhere}
.entry button:first-child b{font-size:15px}
.week{text-align:center;color:var(--muted);font-size:12px}
.week>span{display:grid;gap:5px}
.week>span:first-child{text-align:left}
.week strong{font-size:14px;color:var(--ink)}
.week .today,.week .today strong{color:var(--strong)}
.day{margin:auto;padding:0;background:var(--bg);border-color:var(--line);width:32px;height:32px;border-radius:10px}
.day:hover{background:var(--tint)}
.day.today{border-color:var(--accent);border-style:dashed}
.day[aria-pressed=true]{background:var(--accent);color:var(--on-accent);border:none}
.day svg{width:20px;height:20px}
.B .banner svg{opacity:.8}
.B .list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;padding:0;border:none;background:none}
.B .entry{grid-template-columns:repeat(7,1fr);border:1px solid var(--line);background:var(--paper);border-radius:18px;padding:16px;gap:12px 4px}
.B .week{display:none}
.B .entry button:first-child{grid-column:1/7}
.B .entry .small{grid-area:1 / 7}
.B .day{border-radius:50%}
.B .entry>small{text-align:center}
@media(max-width:710px){.list{padding:4px 12px}.entry{grid-template-columns:repeat(7,1fr);gap:10px 3px;padding:12px 0}.week span:first-child{display:none}.entry button:first-child{grid-column:1/7}.entry .small{grid-area:1 / 7}.B .list{grid-template-columns:1fr}.banner svg{right:-60px;opacity:.7}.banner{padding:18px 16px}.tools{flex-wrap:wrap}.tools h2{font-size:16px}.day{width:min(32px,9vw);height:min(32px,9vw)}}
`,
  js: `
let today=day(new Date());
setInterval(()=>{
  const current=day(new Date());
  if (today!==current) {today=current;draw()}
},30000);
const state=read({
  names:config.habits,
  items:config.habits.map(title=>({title,id:uid(),checks:[]}))
});
for (const name of config.habits){
  if (!state.names.includes(name) && !state.items.some(item=>item.title===name))
    state.items.push({title:name,id:uid(),checks:[]});
}
state.names=config.habits;
let offset=0;
function draw(){
  const days=Array.from({length:7},(_,i)=>day(shift(offset*7+i-6)));
  const count=state.items.filter(t=>t.checks.includes(today)).length;
  const week=['日','一','二','三','四','五','六'];
  const abbr=d=>d.slice(5).replace('-','/');
  const weekDay=d=>week[new Date(d+'T12:00:00').getDay()];
  actions.innerHTML=plus('添加习惯');
  app.innerHTML=\`<section class="banner">
    <svg viewBox="0 0 410 156" aria-hidden="true">
      <g fill="currentColor"><circle cx="280" cy="97" r="68" opacity=".13"/><circle cx="280" cy="97" r="48" opacity=".42"/><path d="M22 156Q89 46 213 115T410 100V156Z" opacity=".17"/><path d="M95 156Q222 142 287 113T410 60V156Z" opacity=".5"/><path d="M140 156Q300 57 410 145V156Z" opacity=".74"/></g>
      <path d="M178 39q8 0 11 8 2-8 12-9m-45 21q6-1 9 5 3-6 9-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    </svg>
    <h2>今日完成</h2><b>\${count} / \${state.items.length}</b>
    <p>\${!state.items.length?'添加一个小目标':count===state.items.length?'今天的目标全部达成':count?'还剩 '+(state.items.length-count)+' 项习惯':'从今天的第一次打卡开始'}</p>
  </section>
  <div class="tools row">
    <h2>\${abbr(days[0])} – \${abbr(days[6])}</h2>
    <div class="nav">\${btn(icon('left'),'prev','','small','前七天')}\${btn('近七天','today')}\${offset<0?btn(icon('right'),'next','','small','后七天'):'<button disabled class="small" aria-label="后七天">'+icon('right')+'</button>'}</div>
  </div>
  <section class="panel list">
    <div class="entry week"><span>习惯</span>\${days.map(d=>\`<span class="\${d===today?'today':''}">周\${weekDay(d)}<strong>\${d.slice(-2)}</strong></span>\`).join('')}</div>
    \${state.items.map(item=>{
      const checked=days.filter(d=>item.checks.includes(d)).length;
      return \`<div class="entry">
        \${btn('<b>'+escape(item.title)+'</b><br><small>已完成 '+checked+' 天</small>','edit',item.id)}
        \${config.variant==='B'?days.map(d=>'<small>周'+weekDay(d)+'</small>').join(''):''}
        \${days.map(d=>{
          const done=item.checks.includes(d);
          const label=escape(item.title)+' '+d+(done?' 取消打卡':' 打卡');
          return \`<button class="day \${d===today?'today':''}" title="\${label}" aria-label="\${label}" aria-pressed="\${done}" data-cmd="\${d}" data-id="\${escape(item.id)}">\${done?icon('tick'):''}</button>\`;
        }).join('')}
        \${btn(icon('edit'),'edit',item.id,'small','编辑习惯')}
      </div>\`;
    }).join('')||'<div class="empty">暂无习惯</div>'}
  </section>\`;
}
function act(cmd,id){
  if(['prev','next','today'].includes(cmd)){
    offset=cmd==='today'?0:Math.min(0,offset+(cmd==='prev'?-1:1));
    draw();return;
  }
  const item=state.items.find(t=>t.id===id);
  if (cmd==='edit'||cmd==='add'){
    modal(item?'编辑习惯':'添加习惯',text('习惯名称',item?.title),
      ({title})=>item?item.title=title:state.items.push({id:uid(),title,checks:[]}),
      item && (()=>state.items.splice(state.items.indexOf(item),1)));
    return;
  }
  if (item.checks.includes(cmd)) item.checks=item.checks.filter(d=>d!==cmd);
  else item.checks.push(cmd);
  save();
}
`,
}
