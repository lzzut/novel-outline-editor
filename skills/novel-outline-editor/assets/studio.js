import {attachAssistant} from './assistant.js';
import {mountPlanner, planText} from './planner.js';
import {mountEditor} from './editor.js';
const $ = id => document.getElementById(id);
const themeKey='outline:theme',themeChoices=['system','light','dark'],darkScheme=window.matchMedia('(prefers-color-scheme: dark)');
let theme='system';
function applyTheme(){
  document.documentElement.dataset.theme=theme==='system'?(darkScheme.matches?'dark':'light'):theme;
  const picker=$('theme');
  if(picker&&picker.value!==theme)picker.value=theme;
}
try{const saved=localStorage.getItem(themeKey);if(themeChoices.includes(saved))theme=saved;}catch{}
const themePicker=$('theme');
if(themePicker){
  themePicker.addEventListener('change',event=>{
    theme=themeChoices.includes(event.target.value)?event.target.value:'system';
    try{localStorage.setItem(themeKey,theme);}catch{}
    applyTheme();
  });
}
if(darkScheme.addEventListener)darkScheme.addEventListener('change',applyTheme);
else if(darkScheme.addListener)darkScheme.addListener(applyTheme);
applyTheme();
const make = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
function button(label, handler, cls) {
  const btn = make('button', label, cls);
  btn.type = 'button';
  btn.onclick = handler;
  return btn;
}
let stamp, path, controller, timer, sending, toastTimer, retry, recoveryKey;
let dirty = false, blocked = false, checkpoint = false;
const api = {book:null, touch, toast, onNavigate:navigate, dialog, close, drawer,
  select:index=>switchPage(index), redraw:()=>renderKeepingView()};
api.planner=mountPlanner($('editor'),api);
let reviewTimer;
const here = () => api.book.levels[api.book.focus];
const shelf = () => api.book.session;
const draftKey = () => 'outline-studio:' + path;
const issue = $('issue');
function toast(message, action, handler) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(document.createTextNode(message));
  if (action && handler) $('toast').append(button(action,handler));
  $('toast').hidden=false;
  toastTimer=setTimeout(()=> $('toast').hidden=true, 3200);
}
function display(text, ok=false) {
  $('saved').textContent=text;
  $('saved').title=text;
  $('saved').classList.toggle('ok',ok);
}
function pendingDraft() {
  try { return JSON.parse(localStorage.getItem(recoveryKey)); } catch { return null; }
}
function cache() {
  try { localStorage.setItem(recoveryKey,JSON.stringify({stamp,book:api.book})); } catch {}
}
function discardCache() {
  try { localStorage.removeItem(recoveryKey); } catch {}
}
function setIssue(text, ...actions) {
  issue.hidden=false;
  issue.replaceChildren(document.createTextNode(text),...actions);
}
function conflict() {
  blocked=true;
  display('有两个版本');
  setIssue('磁盘上有新内容。保留了当前输入。',button('比较版本',()=>resolveVersions()));
}
async function resolveVersions() {
  const latest=await get('/api/book');
  const panel=dialog('有两份改动');
  panel.append(make('p','磁盘上保存了另一个版本。选择恢复前可先下载当前草稿。'),
    button('下载我正在写的版本',()=>download(api.book,true)));
  for (const [label,book] of [['磁盘上的大纲',latest.book],['当前窗口',api.book]]) {
    const detail=make('details');
    detail.append(make('summary',label),make('pre',plain(book),'preview'));
    panel.append(detail);
  }
  panel.append(button('读取磁盘版',()=>{
    if(!confirm('放弃当前窗口未保存的修改，改用磁盘版？'))return;
    discardCache();dirty=blocked=checkpoint=false;issue.hidden=true;show(latest);close();
  }),button('用当前稿替换磁盘版并留备份',async()=>{
    if (!confirm('将磁盘上的版本存入历史后，再保留当前窗口中的大纲？'))return;
    stamp=latest.stamp;api.book.revision=latest.book.revision;blocked=false;issue.hidden=true;close();touch();await flush(true);
  },'primary'));
}
async function get(url) {
  const res=await fetch(url,{cache:'no-store'});
  if(!res.ok)throw Error('未能读取文件，请重试。');
  return res.json();
}
function touch() {
  dirty=true;cache();updateCount();
  clearTimeout(reviewTimer);reviewTimer=setTimeout(api.planner.audit,400);
  if(blocked)return;
  display('保存中…');clearTimeout(timer);clearTimeout(retry);
  timer=setTimeout(()=>flush(),500);
}
async function flush(mark=false) {
  clearTimeout(timer);
  if (mark) { checkpoint=true;dirty=true; }
  if(blocked)return false;
  if(sending){const ok=await sending;return ok && (dirty ? flush() : true);}
  if(!dirty)return true;
  const payload=JSON.stringify({book:api.book,stamp,checkpoint});
  const wasMarked=checkpoint;
  dirty=checkpoint=false;
  sending=(async()=>{
    try {
      const res=await fetch('/api/book',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:payload.length<16000});
      if(res.status===409){dirty=true;conflict();return false;}
      if(!res.ok)throw Error('保存失败');
      const saved=await res.json();
      stamp=saved.stamp;api.book.revision=saved.revision;
      if(!blocked)issue.hidden=true;
      if(!dirty){discardCache();display('已保存',true);}else cache();
      return true;
    } catch {
      dirty=true;checkpoint=checkpoint||wasMarked;
      display('暂未保存');
      setIssue('无法写入本机，当前草稿仍在。',button('重试',()=>flush()),button('下载草稿',()=>download(api.book,true)));
      clearTimeout(retry);retry=setTimeout(()=>flush(),5000);return false;
    }
  })();
  const ok=await sending;sending=null;
  if(ok&&dirty)return flush();
  return ok;
}
function dialog(title) {
  const box=$('dialog');
  box.classList.remove('thread-window');
  $('dialog-name').textContent=title;
  $('dialog-body').replaceChildren();
  if(!box.open)box.showModal();
  return $('dialog-body');
}
function close(){$('dialog').close();}
$('close').onclick=close;
$('dialog').addEventListener('close',()=>{$('dialog').classList.remove('thread-window');api.planner.audit();});
const backStack=[];
let tracking=null;
function spotFor(element){
  if(!api.book||!element?.isConnected||!$('editor').contains(element))return null;
  const row=element.closest('.entry');
  let slot='',plan='';
  if(element.dataset?.field){
    slot=row?'plan':'plan-page';plan=element.dataset.field;
  }else if(element.matches?.('input.entry-title'))slot='entry-title';
  else if(element.matches?.('textarea.entry-body'))slot='entry-body';
  else if(element.matches?.('textarea.summary'))slot='summary';
  else return null;
  return {index:api.book.focus,top:$('desk').scrollTop,item:row?.dataset.itemId||lastItem,
    slot,plan,start:element.selectionStart,end:element.selectionEnd};
}
function saveSpot(){
  if(!api.book)return null;
  for(const element of [tracking?.element,document.activeElement]){
    const spot=spotFor(element);
    if(spot)return spot;
  }
  return {index:api.book.focus,top:$('desk').scrollTop,item:lastItem,slot:'',plan:'',start:null,end:null};
}
function findSpotControl(spot){
  if(!spot||!api.book)return null;
  const editor=$('editor');
  if(spot.slot==='summary')return editor.querySelector('textarea.summary');
  if(spot.slot==='plan-page'){
    const head=editor.querySelector('.plan-head');
    return Array.from(head?.querySelectorAll('textarea[data-field]')||[]).find(control=>control.dataset.field===spot.plan)||null;
  }
  const entry=spot.item?Array.from(editor.querySelectorAll('.entry')).find(node=>node.dataset.itemId===spot.item):null;
  if(!entry)return null;
  if(spot.slot==='entry-title')return entry.querySelector('input.entry-title');
  if(spot.slot==='entry-body')return entry.querySelector('textarea.entry-body');
  if(spot.slot==='plan'){
    return Array.from(entry.querySelectorAll('textarea[data-field]')||[]).find(control=>control.dataset.field===spot.plan)||null;
  }
  return null;
}
function openSpotDetails(control){
  for(let node=control?.closest('details');node;node=node.parentElement?.closest('details'))node.open=true;
}
function clampRange(control,start,end){
  const length=typeof control.value==='string'?control.value.length:0;
  const from=Number.isInteger(start)?Math.max(0,Math.min(start,length)):length;
  const to=Number.isInteger(end)?Math.max(from,Math.min(end,length)):from;
  return [from,to];
}
function restoreSpot(spot,focus=true){
  if(!spot)return null;
  const control=findSpotControl(spot);
  if(control){
    openSpotDetails(control);
    sizeEditor();
    if(focus){
      control.focus({preventScroll:true});
      if(typeof control.setSelectionRange==='function'&&Number.isInteger(spot.start)){
        const [start,end]=clampRange(control,spot.start,spot.end);
        try{control.setSelectionRange(start,end);}catch{}
      }
    }
  }
  $('desk').scrollTop=spot.top;
  return control;
}
function backLabel(){
  const location=backStack.at(-1);
  const level=location?api.book?.levels?.[location.index]:null;
  $('resume').hidden=!level;
  $('resume-place').textContent=level?'回到'+(level.name||'未命名'):'返回';
}
function switchPage(index){
  index=Number(index);
  if(!api.book||!Number.isInteger(index)||!api.book.levels[index])return;
  if(api.book.focus!==index){
    backStack.push(saveSpot());
    if(backStack.length>30)backStack.shift();
    backLabel();
  }
  controller.selectLevel(index);
}
function returnToPage(){
  if(!backStack.length)return;
  const previous=backStack.pop();
  backLabel();
  if(!previous||!api.book?.levels?.[previous.index])return;
  controller.selectLevel(previous.index);
  restoreSpot(previous);
}
$('resume').onclick=returnToPage;
$('editor').addEventListener('focusin',event=>{
  const element=event.target;
  if(!(element instanceof HTMLElement)||!element.matches('input.entry-title,textarea'))return;
  tracking={element};
});
function drawer(side=''){
  const body=document.body;
  if(side==='menu' && window.innerWidth>760){
    body.classList.toggle('reading');
    try{localStorage.setItem('outline:reading',String(body.classList.contains('reading')));}catch{}
  }
  if(side==='notes')body.classList.toggle('notes');
  if(side==='menu'&&window.innerWidth<=760){
    body.classList.remove('notes');body.classList.toggle('menu');
  }else body.classList.remove('menu');
  if(side==='dismiss'||(!side&&window.innerWidth<1140))body.classList.remove('notes');
  $('shade').hidden=!(body.classList.contains('menu')||(body.classList.contains('notes')&&window.innerWidth<1140));
  $('discuss').setAttribute('aria-expanded',String(body.classList.contains('notes')));
  $('menu').setAttribute('aria-expanded',String(window.innerWidth<=760?body.classList.contains('menu'):!body.classList.contains('reading')));
  requestAnimationFrame(()=>{fitFacts();sizeEditor();});
}
try{document.body.classList.toggle('reading',localStorage.getItem('outline:reading')==='true');}catch{}
$('menu').onclick=()=>drawer('menu');
$('discuss').onclick=()=>drawer('notes');
$('hide-notes').onclick=$('shade').onclick=()=>drawer('dismiss');
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing)return;
  if(event.key==='Escape'&&!$('dialog').open)drawer('dismiss');
  if(event.key==='ArrowLeft'&&event.altKey&&backStack.length&&!$('dialog').open){
    event.preventDefault();returnToPage();
  }
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
    event.preventDefault();if(api.book)flush(true).then(ok=>ok&&toast('已保留这个版本'));
  }
});
function sizeEditor(){
  $('editor').querySelectorAll('textarea').forEach(field=>{
    if(!field.offsetWidth)return;
    field.style.height='auto';field.style.height=(field.scrollHeight+3)+'px';
  });
}
function captureOpenDetails(){
  const open=new Set(),editor=$('editor');
  if(!editor)return open;
  const page=editor.querySelector('.plan-head details.work-fields');
  if(page?.open)open.add('page');
  editor.querySelectorAll('.entry').forEach(entry=>{
    const details=entry.querySelector('details.item-fields');
    if(details?.open)open.add('item:'+entry.dataset.itemId);
  });
  return open;
}
function restoreOpenDetails(open){
  if(!open?.size)return;
  const editor=$('editor');
  if(!editor)return;
  const page=editor.querySelector('.plan-head details.work-fields');
  if(page&&open.has('page'))page.open=true;
  editor.querySelectorAll('.entry').forEach(entry=>{
    const details=entry.querySelector('details.item-fields');
    if(details&&open.has('item:'+entry.dataset.itemId))details.open=true;
  });
}
function renderKeepingView(){
  if(!controller)return;
  const active=document.activeElement,activeSpot=spotFor(active);
  const scroll=$('desk').scrollTop,openDetails=captureOpenDetails();
  controller.render();
  restoreOpenDetails(openDetails);
  sizeEditor();
  if(activeSpot){
    const control=findSpotControl(activeSpot);
    if(control){
      openSpotDetails(control);
      control.focus({preventScroll:true});
      if(typeof control.setSelectionRange==='function'&&Number.isInteger(activeSpot.start)){
        const [start,end]=clampRange(control,activeSpot.start,activeSpot.end);
        try{control.setSelectionRange(start,end);}catch{}
      }
    }
  }
  $('desk').scrollTop=scroll;
}
function updateCount(){
  const level=here();
  const active=document.querySelector('#levels [data-level="'+api.book.focus+'"]');
  if(active)active.querySelector('span').textContent=level.name||'未命名';
  const count=[level.summary,...level.items.map(it=>it.text)].join('').replace(/\s/g,'').length;
  $('word-count').textContent=count+' 字';
  document.querySelectorAll('[data-level]').forEach(btn=>{
    const n=api.book.levels[+btn.dataset.level].items.length;
    btn.querySelector('.count').textContent=n||'';
  });
}
const shapes=['M4 4h16v16H4zM8 8h8M8 12h6M8 16h4','M3 5h7l2 2h9v12H3z','M5 5h3v3H5zM11 6.5h8M5 11h3v3H5zM11 12.5h8M5 17h3v3H5zM11 18.5h8','M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6'];
function nav() {
  const list=$('levels');list.replaceChildren();
  api.book.levels.slice(0,-1).forEach((level,i)=>{
    const group={1:'前期',4:'中期',7:'后期'}[i];
    if(group)list.append(make('h3',group));
    const btn=button('',()=>switchPage(i));
    btn.dataset.level=i;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for (const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linejoin':'round','stroke-linecap':'round',class:'icon','aria-hidden':'true'}))svg.setAttribute(k,v);
    const shape=document.createElementNS(svg.namespaceURI,'path');
    shape.setAttribute('d',shapes[i===0?0:1+(i-1)%3]);svg.append(shape);
    btn.append(svg,make('span',level.name||'未命名'),make('span','','count'));
    list.append(btn);
  });
  $('write').onclick=()=>switchPage(api.book.levels.length-1);
}
const cues={
  whole:'选一个转折，点「拆到阶段」。如果只是想理清方向，先写人物与终局就好。',
  arc:'从一个关键事件选「拆成场景」。试试只写两个时刻：决定之前，和后果出现之后。',
  beats:'换了场景不一定要断章。用「编入章节」把同一份期待串起来，停在有变化的地方。',
  chapters:'试着只读每一章的结尾和下一章的开头。答案给了读者吗？有什么还值得等？',
  draft:'趁有画面先写下来。随时可以回目录补大纲。'
};
function navigate() {
  const {focus}=api.book,level=here();
  $('desk').scrollTop=0;
  lastItem='';
  try {
    const mark=JSON.parse(localStorage.getItem(draftKey()+':position:'+level.id));
    const entry=mark && Array.from($('editor').querySelectorAll('.entry')).find(item=>item.dataset.itemId===mark.id);
    if(entry){
      lastItem=mark.id;
      entry.scrollIntoView({block:'center'});
    }
  } catch {}
  document.querySelectorAll('[data-level]').forEach(btn=>btn.toggleAttribute('aria-current',+btn.dataset.level===focus));
  $('write').toggleAttribute('aria-current',level.id==='draft');
  $('current').textContent=focus===0?'全书  /  故事走向':level.id==='draft'?'写作  /  草稿':'大纲  /  '+level.name.slice(0,2);
  $('nudge').textContent=level.guidance||cues[level.id.split('-').at(-1)];
  $('goal').value=level.goal||'';
  updateCount();drawer();assistant?.refresh();
}
function fitFacts(){
  const area=$('facts');if(!area.offsetWidth)return;
  area.style.height='auto';area.style.height=(area.scrollHeight+5)+'px';
}
function feedback(){assistant?.refresh();}
function show(data){
  path=data.path;stamp=data.stamp;api.book=data.book;
  $('title').textContent=api.book.title;
  document.title=api.book.title+' · 大纲本';
  $('goal').value=here().goal||'';
  $('facts').value=api.book.facts.join('\n');
  $('scratch').value=shelf().scratch||'';
  nav();feedback();
  if(!controller)controller=mountEditor($('editor'),api);
  else renderKeepingView();
  navigate();fitFacts();display('已保存',true);
}
$('goal').oninput=()=>{here().goal=$('goal').value;touch();};
$('scratch').oninput=()=>{shelf().scratch=$('scratch').value;touch();};
$('facts').oninput=()=>{api.book.facts=$('facts').value.split('\n');fitFacts();touch();};
$('title').onclick=()=>{
  const box=dialog('修改书名'),input=make('input');
  input.value=api.book.title;input.maxLength=120;input.setAttribute('aria-label','新书名');
  box.append(input,button('改好啦',()=>{
    if(!input.value.trim())return input.focus();
    $('title').textContent=api.book.title=input.value.trim();
    document.title=api.book.title+' · 大纲本';touch();close();
  },'primary'));input.select();
};
function plain(book,oneLevel){
  const out=[book.title,''];
  if(!oneLevel && book.facts.length)out.push('【我的设定】',...book.facts,'');
  for(const lvl of oneLevel?[oneLevel]:book.levels){
    if(!lvl.summary&&!lvl.items.length&&!oneLevel&&!Object.values(lvl.plan||{}).some(Boolean))continue;
    out.push('【'+lvl.name+'】',lvl.summary,...planText(book,lvl),'');
    for(const item of lvl.items)out.push(item.title+(item.status?'（'+item.status+'）':''),item.text,...planText(book,lvl,item),'');
  }
  if(!oneLevel&&book.threads?.length){
    out.push('【线索追踪】');
    for(const thread of book.threads){
      out.push(thread.type+' · '+thread.title);
      for(const event of thread.events){
        const item=book.levels.flatMap(section=>section.items).find(row=>row.id===event.itemId);
        out.push('  '+(item?.title||'未命名或已移除')+' / '+event.status+'：'+event.text);
      }
    }
  }
  if(!oneLevel&&book.session?.scratch)out.push('【随手记】',book.session.scratch);
  return out.join('\n');
}
function download(book,raw=false,one=null){
  const draft=one?.id==='draft';
  const content=raw?JSON.stringify(book,null,2):'\uFEFF'+(draft?one.items.map(it=>it.title+'\n'+it.text).join('\n\n'):plain(book,one));
  const link=make('a');
  link.download=(book.title+'-'+(one?.name||(raw?'本机备份':'大纲本'))).replace(/[\\/:*?"<>|]/g,'_')+(raw?'.json':'.txt');
  link.href=URL.createObjectURL(new Blob([content],{type:raw?'application/json':'text/plain;charset=utf-8'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
$('export').onclick=()=>{
  const box=dialog('导出');
  box.append(button('只导出「'+here().name+'」 · TXT',()=>{download(api.book,false,here());close();},'primary'),
    button('全部已写内容 · TXT',()=>{download(api.book);close();}),
    button('完整备份（含助手建议） · JSON',()=>{download(api.book,true);close();}));
};
async function history(){
  if(!await flush())return;
  const box=dialog('历史版本');
  box.append(button('保存一个版本',async()=>{if(await flush(true)){close();toast('已保留这个版本');}},'primary'),
    make('p','可先预览再恢复。恢复前也会保留当前稿。'));
  let items;
  try{items=await get('/api/history');}catch{box.append(make('p','暂时读不到历史版本。'));return;}
  if(!items.length)box.append(make('p','第一次改稿后会在这里留下记录。'));
  for(const name of items){
    const label=name.replace(/^.*-(\d{4})(\d{2})(\d{2})-(\d\d)(\d\d)(\d\d)-\d+-(.*)\.json$/,'$1.$2.$3   $4:$5:$6   $7');
    const entry=button(label,async()=>{
      const past=await get('/api/previous?'+encodeURIComponent(name));
      const preview=dialog('查看历史稿');
      preview.append(make('p',label),make('pre',plain(past),'preview'),
        button('恢复到这份稿子',async()=>{
          if(!confirm('用这份历史稿替换当前大纲？现稿会留在历史版本中。'))return;
          past.revision=api.book.revision;
          api.book=past;touch();
          if(await flush(true)){close();show(await get('/api/book'));toast('已恢复');}
        },'primary'),button('返回版本列表',history));
    },'version');
    entry.append(make('span','查看 ›'));box.append(entry);
  }
}
$('history').onclick=history;
let lastItem='';
$('editor').addEventListener('focusin',event=>{
  const block=event.target.closest('[data-item-id]');
  if(block)lastItem=block.dataset.itemId;
  else if(event.target.matches('.summary'))lastItem='';
  try{
    localStorage.setItem(draftKey()+':position:'+here().id,JSON.stringify({id:lastItem}));
  }catch{}
});
const assistant=attachAssistant({
  get book(){return api.book;},
  get stamp(){return stamp;},
  get lastItem(){return lastItem;},
  flush,toast,touch,feedback,drawer,
  refresh(){
    $('facts').value=api.book.facts.join('\n');
    $('scratch').value=api.book.session.scratch||'';
    renderKeepingView();fitFacts();updateCount();
  },
  jump(id){api.planner.jump(id);},
  select:switchPage
});
async function poll() {
  if(sending || blocked || dirty || $('dialog').open||assistant?.isBusy())return;
  try{
    const status=await get('/api/status');
    if(status.stamp===stamp){
      if(!dirty&&!sending&&!blocked)display('已保存',true);
      return;
    }
    const data=await get('/api/book');
    if(sending || blocked || dirty || $('dialog').open||assistant?.isBusy()||data.stamp===stamp)return;
    const {notes,question,requests,...body}=data.book;
    const {notes:before,question:prev,requests:oldRequests,...prior}=api.book;
    delete body.revision;delete prior.revision;
    if(JSON.stringify(body)===JSON.stringify(prior)){
      stamp=data.stamp;
      Object.assign(api.book,{notes,question,requests,revision:data.book.revision});
      feedback();$('feedback').open=true;toast('助手建议已更新');return;
    }
    const offset=$('desk').scrollTop;
    if(document.activeElement?.matches('textarea,input,select,[contenteditable]')){
      setIssue('大纲有新版本。',button('载入',async()=>{
        if(dirty||sending)return conflict();
        const fresh=await get('/api/book');
        if(dirty||sending)return conflict();
        show(fresh);issue.hidden=true;
      }));
      return;
    }
    const sameLevel=data.book.focus===api.book.focus;
    show(data);issue.hidden=true;
    if(sameLevel)$('desk').scrollTop=offset;
    toast('已载入最新大纲');
  }catch{
    if(!dirty)display('暂时离线');
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)flush();else poll();
});
window.addEventListener('focus',poll);
window.addEventListener('beforeunload',e=>{
  if(dirty||sending){flush();e.preventDefault();e.returnValue='';}
});
window.addEventListener('resize',()=>{
  fitFacts();
  document.querySelectorAll('#editor textarea').forEach(area=>{
    area.style.height='auto';
    area.style.height=(area.scrollHeight+2)+'px';
  });
  if(window.innerWidth>760&&document.body.classList.contains('menu'))drawer('dismiss');
  if(document.body.classList.contains('notes'))$('shade').hidden=window.innerWidth>=1140;
});
async function start(){
  const data=await get('/api/book');
  path=data.path;
  let tabId;
  try{
    tabId=sessionStorage.getItem('studio-tab')||crypto.randomUUID();
    sessionStorage.setItem('studio-tab',tabId);
  }catch{tabId='local';}
  recoveryKey=draftKey()+':'+tabId;
  const draft=pendingDraft();
  show(data);
  if(draft?.book?.id===api.book.id&&draft.stamp){
    if(draft.stamp===stamp){
      show({...data,book:draft.book});touch();toast('已恢复未保存的草稿');
    }else{
      show({...data,book:draft.book,stamp:draft.stamp});dirty=true;conflict();
    }
  }
  setInterval(poll,4000);
}
start().catch(err=>{
  display('未打开');
  setIssue('无法打开大纲，请重新从快捷方式启动。',button('重试',()=>location.reload()));
  console.error(err);
});
