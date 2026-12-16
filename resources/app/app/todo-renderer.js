const $=selector=>document.querySelector(selector);
const add=$('#add'), input=add.querySelector('input'), list=$('#list'), statusLine=$('small');
const dateLabel=d=>(d.getMonth()+1)+'月'+d.getDate()+'日 周'+'日一二三四五六'[d.getDay()];
let items=[], editing=null, today;
let selected=null;
const collapsed=new Set(['已完成']);
let clock;
function offset(day){
  return (Date.parse(day)-Date.parse(today))/86400000;
}
function late(item){
  return !item.done && !!item.due && (item.due<today ||
    (item.due===today && !!item.time && item.time<clock));
}
function group(item){
  if(item.done) return '已完成';
  if(late(item)) return '已逾期';
  if(!item.due) return '长期';
  const days=offset(item.due);
  if(days===0) return '今天';
  const throughSunday=(7-asDate(today).getDay())%7;
  return days<=Math.max(2,throughSunday)?'近期':'更远期';
}
function stampFor(day){
  if(!day) return '';
  return ['昨天','今天','明天','后天'][offset(day)+1] ||
    day.slice(day.slice(0,4)===today.slice(0,4)?5:0).replaceAll('-','/');
}
$('#pin').onclick=async()=>{
  const pinned=await window.todo('pin');
  $('#pin').setAttribute('aria-pressed',String(pinned));
  $('#pin').title=pinned?'取消置顶，回到桌面':'置顶便签';
};
let clearTimer;
$('#clear').onclick=()=>{
  if(clearTimer){
    clearTimeout(clearTimer);
    clearTimer=null;
    request('clearSamples');
  }else{
    $('#clear').textContent='确认清除示例？';
    clearTimer=setTimeout(()=>{clearTimer=null;$('#clear').textContent='清除示例'},3000);
  }
};
const key=d=>d.toLocaleDateString('sv-SE');
const asDate=day=>new Date(day+'T12:00:00');
function choose(day){
  selected=day;
  editing=null;
  render();
}
$('#tasks').onclick=()=>choose(null);
$('#calendar').onclick=$('#today').onclick=()=>choose(today);
function moveMonth(delta){
  const d=asDate(selected);
  choose(key(new Date(d.getFullYear(),d.getMonth()+delta,1)));
}
$('#prev').onclick=()=>moveMonth(-1);
$('#next').onclick=()=>moveMonth(1);
function calendar(){
  $('aside').hidden=!selected;
  $('#tasks').classList.toggle('active',!selected);
  $('#calendar').classList.toggle('active',!!selected);
  input.setAttribute('aria-label',selected?'添加到 '+dateLabel(asDate(selected)):'新待办');
  if(!selected) return;
  const d=asDate(selected), year=d.getFullYear(), month=d.getMonth();
  $('nav strong').textContent=year+'年 '+(month+1)+'月';
  const grid=$('#days');
  grid.replaceChildren();
  for(const name of '一二三四五六日'){
    const label=document.createElement('span');
    label.textContent=name;
    grid.append(label);
  }
  const last=new Date(year,month+1,0).getDate();
  for(let i=1;i<=last;i++){
    const date=new Date(year,month,i), day=key(date);
    const button=document.createElement('button');
    if(i===1) button.style.gridColumnStart=(date.getDay()+6)%7+1;
    button.textContent=i;
    button.dataset.day=day;
    button.classList.toggle('current',day===today);
    button.classList.toggle('selected',day===selected);
    const events=items.filter(t=>t.due===day);
    if(events.length){
      button.classList.add('marked');
      button.title=events.map(t=>(t.done?'✓ ':'')+(t.time||'')+' '+t.title).join('\n');
    }
    button.onclick=()=>choose(day);
    grid.append(button);
  }
  $('#summary').textContent=dateLabel(d)+' · '+items.filter(t=>t.due===selected).length+' 件事';
}
function updateDay(){
  const d=new Date();
  today=key(d);
  clock=d.toTimeString().slice(0,5);
  $('time').textContent=dateLabel(d);
}
for(const edge of document.querySelectorAll('.edge')){
  let start=null;
  edge.onpointerdown=e=>{
    if(e.button!==0) return;
    edge.setPointerCapture(e.pointerId);
    start={x:window.screenX+e.clientX,y:window.screenY+e.clientY,width:innerWidth,height:innerHeight};
  };
  edge.onpointermove=e=>{
    if(!start || !edge.hasPointerCapture(e.pointerId)) return;
    const dx=edge.id==='bottom-edge'?0:start.x-(window.screenX+e.clientX);
    const dy=edge.id==='left-edge'?0:window.screenY+e.clientY-start.y;
    if(dx || dy || start.moved){
      start.moved=true;
      window.todo('manualSize',{width:Math.round(start.width+dx),height:Math.round(start.height+dy)});
    }
  };
  edge.onlostpointercapture=()=>{start=null};
  edge.ondblclick=()=>{window.todo('manualSize',null);resize()};
}
function resize(){
  const height=$('main').classList.contains('fold') ? 60 :
    Math.ceil($('header').offsetHeight+add.offsetHeight+list.scrollHeight+48+($('#clear').hidden?0:$('#clear').offsetHeight+8)+($('aside').hidden?0:$('aside').offsetHeight+8)+
      (statusLine.offsetHeight ? statusLine.offsetHeight+8 : 0));
  window.todo('size',height);
}
function editor(item){
  const form=$('template').content.querySelector('form').cloneNode(true);
  const [title,date,time]=form.querySelectorAll('input');
  title.value=item.title;
  date.value=item.due || '';
  time.value=item.time || '';
  const cancel=()=>{editing=null;render()};
  form.querySelector('button').onclick=cancel;
  form.onkeydown=e=>{if(e.key==='Escape' && !e.isComposing) cancel()};
  form.onsubmit=e=>{
    e.preventDefault();
    if(title.value.trim()) request('edit',{id:item.id,title:title.value,due:date.value||null,time:time.value||null});
  };
  return form;
}
function row(item){
  const node=$('template').content.querySelector('article').cloneNode(true);
  node.dataset.id=item.id;
  const check=node.querySelector('input'), remove=node.querySelector('.remove');
  check.checked=item.done;
  check.onchange=()=>{check.checked=item.done;request('toggle',{id:item.id})};
  node.querySelector('span').textContent=item.title;
  const due=node.querySelector('em');
  const stamp=stampFor(item.due);
  due.textContent=[selected?'':stamp,item.time].filter(Boolean).join(' ');
  node.querySelector('.task').title=[item.title,item.due,item.time].filter(Boolean).join(' · ');
  node.classList.toggle('late',late(item));
  if(item.sample){
    node.classList.add('sample');
    node.querySelector('.task').title+=' · 示例';
  }
  node.querySelector('.task').onclick=()=>{
    editing=item.id;
    render();
    $('.edit input').focus();
  };
  remove.onclick=()=>{
    if(remove.classList.contains('confirm')) return request('delete',{id:item.id});
    remove.textContent='确认删除';
    remove.classList.add('confirm');
    setTimeout(()=>{remove.textContent='×';remove.classList.remove('confirm')},3000);
  };
  return node;
}
function render(){
  $('#count').textContent=items.filter(t=>!t.done).length;
  calendar();
  const sorted=items.filter(t=>!selected || t.due===selected).sort((a,b)=>a.done-b.done ||
    (a.due||'9999').localeCompare(b.due||'9999') || (a.time||'24').localeCompare(b.time||'24'));
  $('#clear').hidden=!!selected || !items.some(t=>t.sample);
  const groups=new Map();
  for(const item of sorted){
    const name=selected?'':group(item);
    if(!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(item);
  }
  const content=document.createDocumentFragment();
  for(const [name,tasks] of groups){
    if(name){
      const label=document.createElement('button');
      label.className='group';
      label.classList.toggle('overdue',name==='已逾期');
      label.setAttribute('aria-expanded',String(!collapsed.has(name)));
      label.textContent=name+'  '+tasks.length;
      label.onclick=()=>{
        if(editing) return;
        if(collapsed.has(name)) collapsed.delete(name); else collapsed.add(name);
        render();
      };
      content.append(label);
      if(collapsed.has(name)) continue;
    }
    for(const item of tasks) content.append(editing===item.id?editor(item):row(item));
  }
  list.replaceChildren(content);
  if(!sorted.length){
    const empty=document.createElement('p');
    empty.textContent=selected?'当天暂无安排':'写下第一件事，按回车添加';
    list.append(empty);
  }
  resize();
}
async function request(action,data){
  try{
    const result=await window.todo(action,data);
    items=result.items;
    if(action==='add'){
      input.value='';
      collapsed.delete(group(items[0]));
      if(selected) selected=items[0].due;
    }
    if(!add.querySelector('button').disabled || action==='add')
      statusLine.textContent=result.source==='local'?'已在本地添加，请核对日期。':'';
    if(action==='edit') {editing=null;if(selected) selected=data.due;}
    render();
    if(action==='add') list.querySelector('[data-id="'+items[0].id+'"]')?.scrollIntoView({block:'nearest'});
  }catch{
    statusLine.textContent='无法读写待办，请检查本地 todos.json。';
    resize();
  }
}
add.onsubmit=async e=>{
  e.preventDefault();
  if(!input.value.trim() || input.readOnly) return;
  editing=null;
  input.readOnly=add.querySelector('button').disabled=true;
  statusLine.textContent='正在整理待办…';
  render();
  await request('add',{text:input.value,day:selected});
  input.readOnly=add.querySelector('button').disabled=false;
  input.focus();
};
$('#fold').onclick=()=>{
  const folded=$('main').classList.toggle('fold');
  $('#fold').textContent=folded?'＋':'−';
  $('#fold').title=folded?'展开':'收起';
  resize();
};
let measuredWidth=window.innerWidth;
window.addEventListener('resize',()=>{
  if(window.innerWidth!==measuredWidth){
    measuredWidth=window.innerWidth;
    resize();
  }
});
updateDay();
setInterval(()=>{
  if(editing) return;
  const before=today, flags=items.map(late);
  updateDay();
  if(today!==before || items.some((t,i)=>flags[i]!==late(t))) render();
},5000);
request('list');
