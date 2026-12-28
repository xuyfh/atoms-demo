export const focus = {
  title: '专注时光',
  color: '#19735d',
  mark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M10 2h4m5 3 1-1"/></svg>',
  css: `
.light{--bg:color-mix(in srgb,var(--accent) 4%,#fbfaf4)}
main{max-width:1080px}
#actions button{border:1px solid var(--line)}
#app{display:grid;grid-template-columns:1.15fr 1fr;align-items:start;gap:18px}
.timer{position:relative;overflow:hidden;background:linear-gradient(160deg,var(--tint),var(--paper));display:flex;align-items:center;flex-direction:column;padding:26px 12px 42px}
.mode{display:flex;gap:3px;padding:4px;border-radius:30px;background:var(--paper);box-shadow:0 2px 6px #19261908}
.mode button{border-radius:28px;color:var(--muted);padding:7px 20px}
.mode .selected{color:var(--on-accent);background:var(--accent)}
.clock{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;width:min(300px,92%);aspect-ratio:1;margin:22px 0;border-radius:50%;box-shadow:inset 0 0 60px var(--tint);background:var(--paper)}
.clock span{position:absolute;top:24%;font-size:12px;letter-spacing:.22em;color:var(--strong);font-weight:550}
.clock strong{font:500 clamp(42px,8vw,74px)/1.25 ui-rounded,"Helvetica Neue",sans-serif;letter-spacing:-.065em;font-variant-numeric:tabular-nums}
#session{position:absolute;top:69%;font-size:13px;color:var(--muted)}
.clock svg{width:100%;position:absolute;inset:0;transform:rotate(-90deg)}
#progress{stroke-linecap:round;transition:stroke-dashoffset .25s}
.controls{display:flex;gap:10px;z-index:1}
.controls .primary{border-radius:24px;min-width:132px;font-size:15px}
.controls button+button{width:46px;border-radius:50%;border:1px solid var(--line)}
.ridge{width:100%;position:absolute;left:0;bottom:0;color:var(--accent);pointer-events:none}
aside{display:grid;gap:14px}
.stats{text-align:center;display:grid;grid-template-columns:repeat(2,1fr)}
.stats div+div{border-left:1px solid var(--line)}
.stats b{display:block;font-size:28px;line-height:1.25;color:var(--strong)}
.task{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}
.task .label{display:block;text-align:left;overflow-wrap:anywhere;flex:1;padding:4px}
.task .done{color:var(--muted);text-decoration:line-through}
.check{width:21px;height:21px;padding:0;border-radius:50%;border:1.5px solid var(--line)}
.check.yes{background:var(--accent);color:var(--on-accent);border:none}
.add{margin-top:14px;color:var(--strong);background:var(--tint);width:100%}
.B main{max-width:730px}
.B #app{grid-template-columns:1fr}
.B .timer{background:var(--tint);padding:22px}
.B .clock{background:none;box-shadow:none;aspect-ratio:auto;border-radius:0;min-height:144px;margin:8px 0;max-width:100%}
.B .clock svg{display:none}
.B .clock span{top:2px}
.B #session{top:auto;bottom:2px}
.B .clock strong{font-size:clamp(60px,12vw,76px)}
.B .ridge{height:55%;width:100%;left:0;object-position:bottom}
.B aside{grid-template-columns:1fr 2fr;align-items:start}
.B .stats{grid-template-columns:1fr;gap:20px}
.B .stats div+div{border:none}
@media(max-width:730px){#app,.B aside{grid-template-columns:1fr}.B .stats{grid-template-columns:1fr 1fr}.clock strong{font-size:clamp(50px,16vw,72px)}}
`,
  js: `
const defaults={work:config.work,rest:config.rest};
const state=read({
  tasks:(config.tasks?.length?config.tasks:['梳理今日计划','完成一节线上课程','阅读一个章节']).map(title=>({title,id:uid(),done:false})),
  log:{}, defaults, times:{...defaults}, mode:'work', remaining:defaults.work*60, until:0
});
function reset(mode){
  state.mode=mode;
  state.remaining=state.times[mode]*60;
  state.until=0;
}
if (state.defaults.work!==defaults.work || state.defaults.rest!==defaults.rest){
  state.defaults=defaults;
  state.times={...defaults};
  reset('work');
}
const left=()=>state.until?Math.max(0,Math.ceil((state.until-Date.now())/1000)):state.remaining;
let notice='';
function tick(){
  const seconds=left();
  if (seconds===0 && state.until){
    if(state.mode==='work'){
      const stamp=day(new Date(state.until));
      const entry=state.log[stamp]??={count:0,total:0};
      entry.total+=state.times.work;
      entry.count++;
    }
    notice=state.mode==='work'?'专注完成，休息一下':'休息结束，开始专注';
    reset(state.mode==='work'?'rest':'work');
    save();
    return;
  }
  const time=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  if ($('#time').textContent!==time) $('#time').textContent=time;
  $('#progress').style.strokeDashoffset=String(100-100*seconds/(state.times[state.mode]*60));
}
function draw(){
  const entry=state.log[day(new Date())];
  const work=state.mode==='work';
  const started=state.remaining<state.times[state.mode]*60;
  actions.innerHTML=btn(icon('clock')+'时长设置','settings');
  app.innerHTML=\`<section class="timer panel">
    <svg class="ridge" preserveAspectRatio="none" viewBox="0 0 460 115" aria-hidden="true" fill="currentColor"><circle cx="380" cy="38" r="35" opacity=".12"/><path d="M0 68Q76 10 202 80T460 44V115H0Z" opacity=".14"/><path d="M0 42Q137 107 242 97T460 74V115H0Z" opacity=".23"/></svg>
    <div class="mode">\${btn('专注','mode','work',work?'selected':'')}\${btn('休息','mode','rest',work?'':'selected')}</div>
    <div class="clock">
      <svg viewBox="0 0 300 300" fill="none" stroke-width="6" aria-hidden="true">
        <circle cx="150" cy="150" r="144" stroke="var(--line)"/>
        <circle id="progress" cx="150" cy="150" r="144" stroke="var(--accent)" pathLength="100" stroke-dasharray="100"/>
      </svg>
      <span>\${work?'FOCUS':'BREAK'}</span><strong id="time" role="timer"></strong>
      <div id="session">\${notice || (state.until?(work?'专注进行中':'休息进行中'):started?'已暂停':work?'准备专注':'放松片刻')}</div>
    </div>
    <div class="controls">\${btn(state.until?'暂停':started?'继续':work?'开始专注':'开始休息','start','','primary')}\${btn(icon('reset'),'reset','','','重置')}</div>
  </section>
  <aside>
    <div class="panel stats"><div><b>\${entry?.total||0}</b><small>今日专注分钟</small></div><div><b>\${entry?.count||0}</b><small>完成专注轮次</small></div></div>
    <div class="panel">
      <div class="row"><h2>待办清单</h2><small>\${state.tasks.filter(t=>t.done).length} / \${state.tasks.length}</small></div>
      \${state.tasks.map(t=>\`<div class="task">
        \${btn(t.done?icon('tick'):'','toggle',t.id,t.done?'check yes':'check',t.done?'取消完成':'标为完成')}
        \${btn(escape(t.title),'toggle',t.id,t.done?'label done':'label')}
        \${btn(icon('edit'),'edit',t.id,'small','编辑待办')}
      </div>\`).join('') || '<div class="empty">暂无待办</div>'}
      \${btn(icon('plus')+'添加待办','add','','add')}
    </div>
  </aside>\`;
  tick();
}
function act(cmd,id){
  if(cmd==='add'||cmd==='edit'){
    const task=state.tasks.find(t=>t.id===id);
    modal(task?'编辑待办':'添加待办',text('待办内容',task?.title),
      ({title})=>task?task.title=title:state.tasks.push({title,id:uid(),done:false}),
      task && (()=>state.tasks.splice(state.tasks.indexOf(task),1)));
    return;
  }
  if(cmd==='settings'){
    const attrs='type="number" min="1" max="180" step="1"';
    modal('时长设置','<p class="muted">保存后将重置当前计时。</p>'+field('专注时长（分钟）','work',state.times.work,attrs)
      +field('休息时长（分钟）','rest',state.times.rest,attrs),data=>{
        state.times={work:+data.work,rest:+data.rest}; reset(state.mode); notice='';
      });
    return;
  }
  if(cmd==='toggle'){
    const task=state.tasks.find(t=>t.id===id);
    task.done=!task.done;
  }
  else {
    notice='';
    if(!left()){tick();return}
    if(cmd==='start'){
      if(state.until){state.remaining=left();state.until=0}
      else state.until=Date.now()+state.remaining*1000;
    }
    if(cmd==='mode' && id!==state.mode) reset(id);
    if(cmd==='reset') reset(state.mode);
  }
  save();
}
setInterval(()=>{if(state.until) tick()},250);
`,
}
