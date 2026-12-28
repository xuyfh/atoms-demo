export const budget = {
  title: '随手账本',
  color: '#096956',
  mark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10V7q0-2 2-2L17 2v4m4 5h-6v5h6"/></svg>',
  css: `
.light{--bg:#f4f6f3}
main{max-width:1020px}
header{margin-bottom:20px}
.month{display:flex;align-items:center;gap:6px;margin:0 0 16px}
.month b{min-width:96px;text-align:center}
.month button{background:var(--paper)}
.overview{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px}
.summary{color:var(--on-accent);background:var(--accent);border:none;display:flex;flex-direction:column;justify-content:space-between;position:relative;isolation:isolate;overflow:hidden;gap:18px}
.summary:after{content:'';position:absolute;width:240px;height:240px;top:-104px;right:-70px;background:repeating-radial-gradient(circle,transparent 0 9px,currentColor 10px 11px,transparent 11px 13px);opacity:.13;z-index:-1}
.summary strong{font-size:clamp(26px,4.2vw,42px);line-height:1.23;letter-spacing:-.04em;overflow-wrap:anywhere}
.summary button{padding:6px 8px;background:#ffffff1a;color:inherit}
.summary .stats{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px}
.bar{height:6px;background:color-mix(in srgb,currentColor 22%,transparent);border-radius:4px;margin:0 0 10px}
.bar span{display:block;height:100%;background:currentColor;border-radius:4px}
.chart{display:flex;align-items:center;gap:clamp(12px,2vw,30px);margin-top:12px}
.ring{position:relative;display:grid;place-items:center;width:42%;aspect-ratio:1;border-radius:50%;font-weight:600;font-size:12px}
.ring:before{content:'';position:absolute;inset:16%;background:var(--paper);border-radius:50%}
.ring span{z-index:1}
.legend{flex:1;display:grid;gap:8px}
.legend .row{font-size:12px;gap:5px;flex-wrap:wrap}
.legend i,.type i{display:inline-block;width:9px;height:9px;margin-right:6px;border-radius:3px;background:var(--color)}
.legend b{font-weight:550}
select#category{padding:6px 10px;font-size:12px;border-radius:8px}
.history{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.type{display:flex;align-items:center;gap:9px;min-width:0}
.type .stamp{display:grid;place-items:center;color:color-mix(in srgb,var(--color) 60%,var(--ink));background:color-mix(in srgb,var(--color) 17%,var(--paper));font-size:13px;font-weight:600;flex:none;width:38px;height:38px;border-radius:12px}
.type b{display:block;font-size:14px;overflow-wrap:anywhere}
.amount{font-size:15px;font-weight:600}
.gain{color:var(--strong)}
.B #ledger{display:grid;grid-template-columns:2fr 3fr;gap:16px;align-items:start}
.B .overview{grid-template-columns:1fr}
.B .chart{flex-direction:column}
.B .legend{width:100%}
.B .summary strong{font-size:clamp(25px,3.1vw,37px)}
@media(max-width:720px){.overview,.B #ledger{grid-template-columns:1fr}.summary strong{font-size:34px}.ring{max-width:138px}.chart{justify-content:space-around}.B .chart{flex-direction:row-reverse}.history{gap:4px}.type .stamp{width:30px;height:30px;font-size:11px}}
`,
  js: `
const groups=['餐饮','交通','购物','生活','休闲','其他','收入'];
const colors=['#e27d4b','#648ad8','#ba90d8','#55b59a','#ebb64c','#969eaa','var(--accent)'];
const money=cents=>'\\u00a5'+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const now=new Date();
let month=new Date(now.getFullYear(),now.getMonth(),1),filter=-1;
const state=read({
  limit:Math.round(config.limit*100),base:config.limit,
  entries:[['咖啡和早餐',0,2350],['地铁通勤',1,600],['买书',2,6800],['日用补给',3,14500],['周末电影',4,5200],['午餐',0,3860]]
    .map(([title,category,value],i)=>({id:uid(),title,category,value,date:day(shift(-Math.min(now.getDate()-1,i)))}))
});
if(state.base!==config.limit){state.base=config.limit;state.limit=Math.round(config.limit*100)}
function draw(){
  const rows=state.entries.filter(t=>t.date.startsWith(day(month).slice(0,7))).sort((a,b)=>b.date.localeCompare(a.date));
  const sums=groups.map((_,category)=>rows.filter(r=>r.category===category).reduce((s,row)=>s+row.value,0));
  const income=sums.pop(),spent=sums.reduce((a,b)=>a+b,0),left=state.limit-spent;
  const legend=sums.map((value,i)=>({value,i})).filter(item=>item.value>0).sort((a,b)=>b.value-a.value);
  let cursor=0;
  const stops=legend.map(({value,i})=>{
    const start=cursor;cursor+=value*100/spent;
    return colors[i]+' '+start+'% '+cursor+'%';
  });
  actions.innerHTML=plus('记一笔');
  app.innerHTML=\`<div class="month">
    \${btn(icon('left'),'prev','','small','上个月')}
    <b>\${month.getFullYear()} 年 \${month.getMonth()+1} 月</b>
    \${btn(icon('right'),'next','','small','下个月')}
  </div><div id="ledger">
    <div class="overview">
      <section class="panel summary">
        <div class="row">本月支出 \${btn(icon('edit')+'预算','limit')}</div>
        <strong>\${money(spent)}</strong>
        <div><div class="bar"><span style="width:\${Math.min(100,spent*100/state.limit)}%"></span></div>
        <div class="stats"><span>\${left<0?'超出':'剩余'}预算 \${money(Math.abs(left))}</span><span>收入 \${money(income)}</span></div></div>
      </section>
      <section class="panel"><h2>支出分布</h2>
        <div class="chart">
          <div class="ring" style="background:\${spent?'conic-gradient('+stops.join(',')+')':'var(--line)'}"><span>\${legend.length} 类</span></div>
          <div class="legend">\${legend.map(({value,i})=>\`<div class="row"><span><i style="--color:\${colors[i]}"></i>\${groups[i]}</span><b>\${money(value)}</b></div>\`).join('')||'<small>本月暂无支出</small>'}</div>
        </div>
      </section>
    </div>
    <section class="panel">
      <div class="row"><h2>收支明细</h2><select id="category" aria-label="分类筛选">\${['全部分类',...groups].map((g,i)=>\`<option value="\${i-1}" \${filter===i-1?'selected':''}>\${g}</option>\`).join('')}</select></div>
      \${rows.filter(r=>filter===-1||filter===r.category).map(r=>{
        const income=r.category===6;
        return \`<div class="history">
          <div class="type"><span class="stamp" style="--color:\${colors[r.category]}">\${groups[r.category]}</span><div><b>\${escape(r.title)}</b><small>\${escape(r.date)}</small></div></div>
          <span class="amount \${income?'gain':''}">\${income?'+':'−'}\${money(r.value)}</span>
          \${btn(icon('edit'),'edit',r.id,'small','编辑账目')}
        </div>\`;
      }).join('') || '<div class="empty">没有符合条件的记录</div>'}
    </section>
  </div>\`;
  $('#category').onchange=e=>{filter=Number(e.target.value);draw()};
}
function act(cmd,id){
  if(cmd==='prev'||cmd==='next'){month.setMonth(month.getMonth()+(cmd==='prev'?-1:1));draw();return}
  const attrs='type="number" min="0.01" step="0.01" max="100000000"';
  if(cmd==='limit'){
    modal('设置每月预算',field('预算金额（元）','limit',state.limit/100,attrs),data=>{state.limit=Math.round(data.limit*100)});
    return;
  }
  const row=state.entries.find(r=>r.id===id);
  const date=day(month).slice(0,7)===day(now).slice(0,7)?day(now):day(month);
  modal(row?'编辑账目':'记一笔',
    field('金额（元）','value',row?row.value/100:'',attrs)+text('名称',row?.title)
    +select('收支分类','category',groups,row?.category??Math.max(0,filter))
    +field('日期','date',row?.date??date,'type="date"'),data=>{
      const category=+data.category;
      const next={title:data.title,category,date:data.date,value:Math.round(data.value*100)};
      if(row) Object.assign(row,next);
      else state.entries.unshift({id:uid(),...next});
      month=new Date(data.date.slice(0,7)+'-01T00:00:00');
      if(category!==filter) filter=-1;
    },row && (()=>state.entries.splice(state.entries.indexOf(row),1)));
}
`,
}
