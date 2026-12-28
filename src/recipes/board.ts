export const board = {
  title: '项目看板',
  color: '#6452de',
  mark: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="2" y="4" width="5" height="16" rx="2"/><rect x="9.5" y="4" width="5" height="10" rx="2"/><rect x="17" y="4" width="5" height="13" rx="2"/></svg>',
  css: `
.light{--bg:#fcfcfe}
header{margin-bottom:20px}
.toolbar,.tabs,.meta,.moves,.info,.stamp{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.toolbar,.meta,.info{justify-content:space-between}
.toolbar{margin-bottom:20px}
.tabs{padding:4px;border-radius:10px;background:var(--bg);border:1px solid var(--line);gap:0}
.tabs button{color:var(--muted);padding:6px 12px;background:none;font-size:12px;border-radius:7px}
.tabs .active{color:var(--strong);background:var(--tint)}
.summary{min-width:115px;color:var(--muted);font-size:12px}
.track{background:var(--line);height:5px;border-radius:5px;margin:4px 0}
.track span{display:block;height:100%;background:var(--accent);border-radius:5px}
#columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start}
section{background:color-mix(in srgb,var(--ink) 4%,var(--bg));border-radius:17px;padding:11px;min-width:0}
section.hover{outline:2px dashed var(--accent)}
section h2{display:flex;align-items:center;gap:8px;font-size:14px;margin-left:4px}
section h2:before{content:'';width:9px;height:9px;border-radius:50%;background:var(--dot)}
article{border:1px solid var(--line);background:var(--paper);padding:12px;border-radius:13px;margin-top:10px;box-shadow:0 2px 3px #0f122005;cursor:grab;transition:box-shadow .15s}
article:hover{box-shadow:0 4px 10px #0f12200d}
.badge{font:600 11px/20px system-ui;background:var(--tag);color:var(--label);padding:1px 7px;border-radius:6px}
.p0{--tag:#fce7e8;--label:#b33245}.p1{--tag:#fff2d6;--label:#98620a}.p2{--tag:#deefe9;--label:#207156}
.task{display:block;text-align:left;font-size:15px;padding:4px 0 12px;overflow-wrap:anywhere}
.done .task{text-decoration:line-through;color:var(--muted)}
.moves{gap:4px}
.moves button{border:1px solid var(--line);border-radius:8px;padding:4px}
.stamp{font-size:12px;color:var(--muted)}
.late{color:#cd4754}
.add{background:none;color:var(--muted);width:100%;margin-top:8px}
.add:hover{background:var(--paper)}
.B #columns{grid-template-columns:1fr}
.B section{padding:0;background:none}
.B article{margin-top:6px}
@media(min-width:685px){.B article{display:grid;align-items:center;grid-template-columns:130px 1fr 190px;gap:22px;padding:12px 16px}.B .task{padding:0}.B .add{display:none}}
@media(max-width:684px){#columns{grid-template-columns:1fr}.toolbar{gap:12px}.summary{width:100%}.add{display:none}article{padding:10px 14px}}
@media(max-width:684px){
  .B article{display:grid;grid-template-columns:1fr auto;grid-template-areas:"task info" "meta meta";align-items:center;gap:4px;padding:9px 10px}
  .B .task{grid-area:task;padding:0}.B .meta{grid-area:meta}.B .info{grid-area:info}
}
`,
  js: `
const levels=['高优先级','中优先级','低优先级'];
const groups=['待处理','进行中','已完成'];
const samples=config.tasks?.length ? config.tasks.map(title=>[title,0,1,0]) : [
  ['绘制首页交互原型',0,0,1],['整理用户访谈笔记',0,1,2],['准备发布清单',0,2,5],
  ['确定视觉风格与色板',1,0,0],['搭建组件库',1,1,3],
  ['梳理核心需求',2,0,-1],['完成竞品调研',2,2,-3]
];
const state=read(samples.map(([title,status,priority,offset])=>({id:uid(),title,status,priority,due:day(shift(offset))})));
let filter=-1;
function card(item) {
  const {title,id,status,priority,due}=item;
  const left=status?btn(icon('left'),'prev',id,'small','移至'+groups[status-1]):'';
  const right=status<2?btn(icon(status===1?'tick':'right'),'next',id,'small','移至'+groups[status+1]):'';
  const today=day(new Date());
  return \`<article draggable="true" data-task="\${escape(id)}" class="\${status===2?'done':''}">
    <div class="info"><span class="badge p\${priority}">\${levels[priority]}</span>\${btn(icon('edit'),'edit',id,'small','编辑任务')}</div>
    \${btn(escape(title),'edit',id,'task')}
    <div class="meta">
      <div class="stamp \${due<today && status!==2?'late':''}">\${icon('calendar')}\${due===today?'今天':escape(due.slice(5).replace('-',' / '))}</div>
      <div class="moves">\${left}\${right}</div>
    </div></article>\`;
}
function draw(){
  const shown=state.filter(t=>filter===-1||t.priority===filter);
  const completed=shown.filter(t=>t.status===2).length;
  const ratio=shown.length?100*completed/shown.length:0;
  actions.innerHTML=plus('新建任务');
  app.innerHTML=\`<div class="toolbar">
    <div class="tabs">\${['全部','高优先级','中优先级','低优先级'].map((name,i)=>btn(name,'filter',i-1,i-1===filter?'active':'')).join('')}</div>
    <div class="summary">已完成 \${completed} / \${shown.length}<div class="track"><span style="width:\${ratio}%"></span></div></div>
  </div><div id="columns">\${groups.map((name,i)=>{
    const tasks=shown.filter(t=>t.status===i);
    return \`<section data-status="\${i}" style="--dot:\${['#97a0ac','var(--accent)','#36a981'][i]}">
      <div class="row"><h2>\${name}<small>\${tasks.length}</small></h2>\${btn(icon('plus'),'add',i,'small','添加到'+name)}</div>
      \${tasks.map(card).join('') || '<div class="empty">暂无任务</div>'}
      \${btn(icon('plus')+'添加任务','add',i,'add')}
    </section>\`;
  }).join('')}</div>\`;
}
function act(cmd,id){
  if (cmd==='filter'){filter=Number(id); draw(); return}
  const task=state.find(t=>t.id===id);
  if (cmd==='prev'||cmd==='next'){task.status+=cmd==='next'?1:-1; save(); return}
  const status=task?.status??Number(id);
  modal(task?'编辑任务':'新建任务',text('任务名称',task?.title)+select('优先级','priority',levels,task?.priority??(filter<0?1:filter))
    +select('状态','status',groups,status)+field('截止日期','due',task?.due??day(new Date()),'type="date"'),
    data=>{
      const next={title:data.title,due:data.due,priority:+data.priority,status:+data.status};
      if (task) Object.assign(task,next);
      else state.unshift({id:uid(),...next});
      if (filter!==next.priority) filter=-1;
    },task && (()=>state.splice(state.indexOf(task),1)));
}
let dragging=null;
app.ondragstart=e=>{
  const card=e.target.closest('article');
  if (!card) return;
  dragging=card.dataset.task;
  e.dataTransfer.setData('text/plain',dragging);
};
app.ondragover=e=>{
  if (!dragging) return;
  e.preventDefault();
  for(const section of app.querySelectorAll('section')) section.classList.toggle('hover',section.contains(e.target));
};
app.ondragend=()=>{dragging=null; app.querySelector('.hover')?.classList.remove('hover')};
app.ondrop=e=>{
  e.preventDefault();
  const section=e.target.closest('section');
  if (!section || !dragging) return;
  const moved=state.find(t=>t.id===dragging);
  const before=e.target.closest('article')?.dataset.task;
  if (moved && moved.id!==before) {
    state.splice(state.indexOf(moved),1);
    moved.status=Number(section.dataset.status);
    const index=state.findIndex(t=>t.id===before);
    state.splice(index===-1?state.length:index,0,moved);
  }
  dragging=null;
  save();
};
`,
}
