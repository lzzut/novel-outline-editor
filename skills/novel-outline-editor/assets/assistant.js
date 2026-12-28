import {installSelection} from './selection.js';
import {proposals} from './revisions.js';
const element = (tag, cls='', text='') => {
  const node=document.createElement(tag);
  node.className=cls;node.textContent=text;
  return node;
};
const byId=id=>document.getElementById(id);
function button(label,fn,cls=''){
  const node=element('button',cls,label);node.type='button';node.onclick=fn;return node;
}
function label(name,control){
  const node=element('label','ai-label',name);node.append(control);return node;
}
function fillSelect(select,values,preferred){
  select.replaceChildren(...values.map(([value,text])=>new Option(text,value)));
  if(values.some(([value])=>value===preferred))select.value=preferred;
}
function responseCard(result){
  const body=element('article','ai-result');
  if(result.summary)body.append(element('p','ai-summary',result.summary));
  for(const finding of result.findings||[]){
    const row=element('section','ai-finding');
    if(finding.where||finding.kind)row.append(element('h3','',[finding.where,finding.kind].filter(Boolean).join(' · ')));
    if(finding.evidence)row.append(element('p','',finding.evidence));
    if(finding.choice||finding.why)row.append(element('p','ai-verdict',[finding.choice,finding.why].filter(Boolean).join(' · ')));
    for(const [kind,value] of [['保留大纲，改正文',finding.reviseText],['保留写法，调大纲',finding.revisePlan]]){
      if(value)row.append(element('strong','',kind),element('p','',value));
    }
    body.append(row);
  }

  if(result.question)body.append(element('h3','','接下来可以想想'),element('p','',result.question));
  return body;
}
async function request(route,payload){
  const init=payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{};
  const response=await fetch('/api/assistant/'+route,init);
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('请从最新快捷方式重新打开大纲本。');
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'未能完成。');
  return result;
}

const choices=[['evaluate','评价'],['check','校对'],['organize','梳理'],['continue','续写']];
const prompts={evaluate:'想听听这段的效果，还是有自己的想法？',check:'它和设定有冲突吗？',organize:'你想怎样安排这段？',continue:'下一幕，你想保留什么？'};
const spark='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M10 3.5C11 9 12 10 18 11c-6 1.3-7.2 3-8 9-1-6-2.5-7.7-8-9 5.5-1 7-2 8-7.5ZM18 2v5m-2.5-2.5h5M19 15.5v4m-2-2h4" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" fill="none"/></svg>';
const message='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 9h8m-8 4h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>';
function icon(mark,tip,act,cls){
  const node=button('',act,cls);
  node.insertAdjacentHTML('afterbegin',mark);
  node.title=tip;node.setAttribute('aria-label',tip);return node;
}
function records(book){return (book.requests||[]).filter(rec=>rec.result&&rec.provider==='deepseek');}
export function attachAssistant(api){
  const root=byId('editor'),desk=byId('desk'),panel=element('section','ink-panel');
  panel.hidden=true;panel.setAttribute('role','region');panel.setAttribute('aria-label','写作批注');
  document.body.append(panel);
  let anchor=null,seenInfo=null,sessionModel='deepseek-flash',pending=null,focusBack=null,writeBuffer='',currentRecord=null;
  let panelMode='';
  const reviewQueue=new Set();
  const here=()=>api.book?.levels?.[api.book.focus];
  const targetOf=control=>{
    if(!api.book||!here())return null;
    const item=control.closest('.entry')?.dataset.itemId||'';
    const field=control.dataset.field?'plan.'+control.dataset.field:control.matches('.entry-body')?'text':
      control.matches('.entry-title')?'title':control.matches('.summary')?'summary':null;
    return field?{level:here().id,item,field}:null;
  };
  const copyRect=rect=>rect?{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom}:null;
  function placeFor(where){
    if(!where)return anchor;
    return {node:where.node||null,rect:copyRect(where.rect),scroll:Number.isFinite(where.scroll)?where.scroll:desk.scrollTop,
      resolve:typeof where.resolve==='function'?where.resolve:null};
  }
  function currentAnchorNode(){
    if(!anchor)return null;
    if(anchor.node?.isConnected)return anchor.node;
    if(anchor.resolve){
      const node=anchor.resolve();
      if(node?.isConnected){anchor.node=node;anchor.rect=copyRect(node.getBoundingClientRect());anchor.scroll=desk.scrollTop;return node;}
    }
    return null;
  }
  function reposition(){
    if(panel.hidden||!anchor)return;
    const node=currentAnchorNode();
    let frame;
    if(node)frame=node.getBoundingClientRect();
    else if(anchor.rect){
      const shift=desk.scrollTop-anchor.scroll;
      frame={left:anchor.rect.left,top:anchor.rect.top-shift,right:anchor.rect.right,bottom:anchor.rect.bottom-shift};
    }else return;
    const leftEdge=frame.left,topEdge=frame.top;
    const bottomEdge=topEdge+Math.max(16,frame.height||frame.bottom-frame.top||20);
    const width=window.innerWidth,height=window.innerHeight;
    const room=Math.max(height-bottomEdge-22,topEdge-26);
    panel.style.maxHeight=Math.min(height-28,Math.max(310,room))+'px';
    const actual=panel.offsetHeight;
    const top=bottomEdge+actual+14<=height?bottomEdge+9:
      topEdge-actual>16?topEdge-actual-8:Math.max(12,Math.min(topEdge-actual/3,height-actual-14));
    const left=width<=600?(width-panel.offsetWidth)/2:Math.min(Math.max(12,leftEdge-34),width-panel.offsetWidth-14);
    panel.style.left=left+'px';panel.style.top=Math.max(8,top)+'px';
  }
  function findControl(target){
    if(!target||!api.book||!here()||target.level!==here().id)return null;
    if(target.item){
      const entry=Array.from(root.querySelectorAll('.entry')).find(node=>node.dataset.itemId===target.item);
      if(!entry)return null;
      if(target.field==='text')return entry.querySelector('.entry-body');
      if(target.field==='title')return entry.querySelector('.entry-title');
      if(target.field?.startsWith('plan.')){
        const key=target.field.slice(5);
        return Array.from(entry.querySelectorAll('textarea[data-field]')).find(control=>control.dataset.field===key)||null;
      }
      return null;
    }
    if(target.field==='summary')return root.querySelector('.summary');
    if(target.field?.startsWith('plan.')){
      const key=target.field.slice(5),head=root.querySelector('.plan-head');
      return Array.from(head?.querySelectorAll('textarea[data-field]')||[]).find(control=>control.dataset.field===key)||null;
    }
    return null;
  }
  function restoreFocus(spot){
    if(!spot)return;
    const control=spot.control?.isConnected?spot.control:findControl(spot.target);
    if(!control?.isConnected)return;
    for(let node=control.closest('details');node;node=node.parentElement?.closest('details'))node.open=true;
    control.focus({preventScroll:true});
    if(typeof control.setSelectionRange==='function'&&Number.isInteger(spot.end)){
      const length=typeof control.value==='string'?control.value.length:0;
      const end=Math.max(0,Math.min(spot.end,length));
      try{control.setSelectionRange(end,end);}catch{}
    }
    if(Number.isFinite(spot.scroll)&&spot.target?.level===here()?.id)desk.scrollTop=spot.scroll;
  }
  function dismiss(back=false){
    if(panel.hidden)return;
    const key=panel.querySelector('input[type=password]');if(key)key.value='';
    panel.hidden=true;panel.replaceChildren();panelMode='';currentRecord=null;anchor=null;
    const spot=focusBack;
    focusBack=null;
    if(back){restoreFocus(spot);watch.refresh();}
  }
  const watch=installSelection({root,resolve:targetOf,blocked:()=>!panel.hidden||byId('dialog').open,
    onOpen:selection=>{
      focusBack={control:selection.control,target:{...selection.target},start:selection.start,end:selection.end,scroll:desk.scrollTop};
      const {target,start,end,excerpt,rect}=selection;
      open({rect},{...target,scope:'selection',start,end,excerpt});
    }});
  const fixed=(control,resolve=null)=>({node:control,rect:control.getBoundingClientRect(),scroll:desk.scrollTop,resolve});
  function card(where,title){
    watch.hide();
    if(where)anchor=placeFor(where);
    if(!anchor||(!anchor.node&&!anchor.rect&&!anchor.resolve))anchor=fixed(byId('discuss'));
    panelMode='';
    const head=element('div','ink-head');
    const caption=element('span','ink-caption',title);
    const quit=button('×',()=>dismiss(true),'ink-close');quit.setAttribute('aria-label','收起');
    head.append(caption,quit);
    panel.hidden=false;panel.replaceChildren(head);
    panel.scrollTop=0;return head;
  }
  function showRecord(record,where){
    reviewQueue.delete(record.id);currentRecord=record;
    const head=card(where,record.task||'批注');
    panelMode='record';
    const revisit=button('再问',()=>open(anchor,record.spec||{scope:'level',level:here().id},record.result.question||''),'ink-revisit');
    head.insertBefore(revisit,head.lastChild);
    const excerpt=record.spec?.excerpt||'';
    if(excerpt)panel.append(element('blockquote','ink-quote',excerpt));
    if(record.prompt)panel.append(element('p','asked',record.prompt));
    panel.append(responseCard(record.result));
    proposals(api,record,panel,()=>showRecord(record));
    if(record.result.draft&&!panel.querySelector('.proposal'))panel.append(element('p','',record.result.draft));
    reposition();marks();
  }
  function history(where,entries){
    if(entries.length===1)return showRecord(entries[0],where);
    const head=card(where,'批注 · '+entries.length);
    panelMode='history';
    const again=button('新提问',()=>open(where,{scope:'level',level:here().id}),'ink-revisit');
    head.insertBefore(again,head.lastChild);
    for(const record of entries.slice().reverse()){
      const choice=button('',()=>showRecord(record,where),'ink-log');
      choice.append(element('small','',record.task+' · '+record.label),element('span','',record.prompt||record.result.summary||record.result.draft||'查看批注'));
      panel.append(choice);
    }
    reposition();
  }
  function oldNotes(){
    const book=api.book;
    return (book.notes||[]).map((note,index)=>({
      id:'base-'+index,task:'原有建议',label:note.title||'旧稿',
      spec:{scope:'level',level:'whole'},result:{summary:note.title,draft:note.text},
      base:index,decisions:note.decisions||{}
    }));
  }
  function marks(){
    if(!api.book||!root.querySelector('h1'))return;
    const level=here();if(!level)return;
    const recent=records(api.book),head=root.querySelector('.editor-header');
    root.querySelectorAll('.ink-mark,.ink-entire').forEach(node=>node.remove());
    const makeMark=(holder,rows)=>{
      if(!rows.length)return;
      const resolve=()=>rows.map(row=>pin(row)).find(Boolean)||null;
      const mark=icon(message,'查看批注 · '+rows.length,()=>history(fixed(mark,resolve),rows),'ink-mark');
      if(rows.some(row=>reviewQueue.has(row.id)))mark.classList.add('fresh');
      if(rows.length>1)mark.append(element('small','',String(rows.length)));
      holder.append(mark);
    };
    const ask=icon(spark,'问这一页或全书',()=>{
      const spec={scope:'level',level:level.id,item:''};
      open(fixed(ask,()=>root.querySelector('.ink-entire')),spec);
    },'ink-entire');
    head.querySelector('h1').after(ask);
    const sheet=recent.filter(rec=>rec.spec?.scope==='all'||(rec.spec?.level===level.id&&!rec.spec?.item));
    if(level.id==='whole')sheet.unshift(...oldNotes());
    makeMark(head,sheet);
    for(const entry of root.querySelectorAll('.entry')){
      makeMark(entry.querySelector('.entry-head'),recent.filter(rec=>rec.spec?.item===entry.dataset.itemId));
    }
    const list=byId('note-list');list.replaceChildren();
    for(const rec of [...oldNotes(),...recent].reverse()){
      const link=button('',()=>{
        api.drawer('dismiss');
        const spec=rec.spec||{};
        const dest=api.book.levels.findIndex(row=>row.id===spec.level);
        if(spec.item&&api.book.levels.some(level=>level.items.some(item=>item.id===spec.item)))api.jump(spec.item);
        else if(dest>=0&&dest!==api.book.focus)api.select(dest);
        const block=Array.from(root.querySelectorAll('.entry')).find(entry=>entry.dataset.itemId===spec.item);
        const marker=block?.querySelector('.ink-mark')||pin(rec)||root.querySelector('.ink-entire');
        if(!marker)return;
        marker.scrollIntoView({block:'nearest'});
        showRecord(rec,fixed(marker,()=>pin(rec)||root.querySelector('.ink-entire')));
      },'ink-index');
      link.append(element('span','',rec.label),element('small','',rec.task+(reviewQueue.has(rec.id)?' · 新':'')));
      list.append(link);
    }
    if(!list.children.length)list.append(element('p','guide','在稿子里选几个字，就能留下批注。'));
    byId('discuss').classList.toggle('fresh',reviewQueue.size>0);
    if(anchor&&!anchor.node?.isConnected&&anchor.resolve){
      const node=anchor.resolve();
      if(node?.isConnected){anchor.node=node;anchor.rect=copyRect(node.getBoundingClientRect());anchor.scroll=desk.scrollTop;}
    }
    if(!panel.hidden)reposition();
  }

  function open(where,initial,question=''){
    currentRecord=null;
    if(pending){
      card(where,'正在读稿');
      panelMode='waiting';
      panel.append(element('p','small-note','你可以继续写。回复会出现在原段旁。'));
      reposition();return;
    }
    const level=api.book.levels.find(entry=>entry.id===initial.level)||here();
    const head=card(where,'问问助手');
    panelMode='compose';
    const scope=element('select','ink-scope');
    const options=[['level','本页'],['all','全书']];
    if(initial.item)options.unshift(['item','本条']);
    if(initial.excerpt)options.unshift(['selection','选段']);
    fillSelect(scope,options,initial.scope);
    scope.setAttribute('aria-label','分析范围');
    head.insertBefore(scope,head.lastChild);
    const who=element('blockquote','ink-quote'),chips=element('div','ink-choices');
    const prompt=element('textarea','ink-input');
    prompt.id='ai-prompt';prompt.rows=2;prompt.value=question||writeBuffer;prompt.maxLength=8000;
    prompt.setAttribute('aria-label','你的想法');
    const background=element('input');
    background.type='checkbox';background.checked=true;
    const check=element('label','ink-context');
    check.append(background,element('span','','对照设定与关联大纲'));
    const secondary=element('details','ink-settings');
    const settings=element('summary','',sessionModel==='deepseek-flash'?'DeepSeek Flash':'DeepSeek Pro');
    const model=element('select');model.id='ai-model';
    fillSelect(model,[['deepseek-flash','DeepSeek Flash'],['deepseek-v4-pro','DeepSeek V4 Pro']],sessionModel);
    model.onchange=()=>{sessionModel=model.value;settings.textContent=model.selectedOptions[0].text;};
    const key=element('input');key.type='password';key.id='ai-key';
    key.placeholder='仅本次使用的官方 Key';key.autocomplete='off';key.spellcheck=false;
    const info=element('small','','DeepSeek 官方 API · 按用量计费');
    const config=element('div','ink-config');
    config.append(model,key);
    secondary.append(settings,config,info);
    const preview=element('details','ink-preview'),sample=element('pre','');
    preview.append(element('summary','','发送预览'),sample);
    const error=element('p','local-error');error.setAttribute('role','status');
    const footer=element('div','ink-footer');
    const submit=button('发送 ↑',()=>run(true),'ink-send');submit.id='ai-send';
    footer.append(preview,secondary,submit);
    let mode='evaluate',autoPrior=null,sequence=0;
    function invalidate(){sequence++;preview.open=false;sample.textContent='';error.textContent='';reposition();}
    function context(){
      who.textContent=scope.value==='selection'?initial.excerpt:scope.value==='all'?'全书 · 已写大纲、设定、线索和正文':
        scope.value==='item'?level.items.find(entry=>entry.id===initial.item)?.title||'当前条目':level.name;
      check.hidden=scope.value==='all';invalidate();
    }
    function choose(id){
      mode=id;prompt.placeholder=prompts[id];
      for(const chip of chips.children)chip.setAttribute('aria-pressed',String(chip.dataset.mode===mode));
      invalidate();
    }
    for(const [id,name] of choices){
      const chip=button(name,()=>{choose(id);prompt.focus({preventScroll:true});});
      chip.dataset.mode=id;chips.append(chip);
    }
    prompt.oninput=()=>{
      writeBuffer=prompt.value;
      const overall=/^(请|帮我|请帮我)?(总体评价|评价全书|整体评价)[。！!？?]*$/.test(prompt.value.trim());
      if(overall&&scope.value!=='all'){autoPrior=scope.value;scope.value='all';choose('evaluate');}
      else if(!overall&&autoPrior){scope.value=autoPrior;autoPrior=null;}
      context();
    };
    scope.onchange=()=>{autoPrior=null;context();};background.onchange=invalidate;
    prompt.onkeydown=event=>{
      if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){
        event.preventDefault();run(true);
      }
    };
    function specification(){
      const spec={scope:scope.value,mode,level:scope.value==='all'?'':level.id,
        prompt:prompt.value.trim(),context:scope.value==='all'||background.checked,model:model.value};
      if(['selection','item'].includes(spec.scope))spec.item=initial.item||'';
      if(spec.scope==='selection')Object.assign(spec,{field:initial.field,excerpt:initial.excerpt,start:initial.start,end:initial.end});
      return spec;
    }
    function warn(message){
      if(!panel.contains(error))return api.toast(message);
      error.textContent=message;reposition();
    }
    async function run(send){
      if(pending)return;
      const version=sequence,spec=specification(),book=api.book;
      const reviewPoint=anchor?.rect?{rect:copyRect(anchor.rect),scroll:anchor.scroll}:null;
      try{
        if(send&&!key.value.trim()&&!seenInfo?.configured){
          secondary.open=true;key.focus();warn('需要 DeepSeek 官方 API Key。');return;
        }
        if(send){pending=spec;submit.disabled=true;}
        if(!await api.flush())throw Error('请先处理保存提示。');
        if(!panel.contains(prompt)||sequence!==version)return;
        const args={spec,stamp:api.stamp};
        if(!send){
          const previewResult=await request('preview',args);
          if(panel.contains(sample)&&sequence===version){
            sample.textContent='仅本机预览 · '+previewResult.characters+' 字符，另附编辑规则\n'+JSON.stringify(previewResult.material,null,2);
            reposition();
          }
          return;
        }
        if(key.value.trim())args.apiKey=key.value.trim();
        key.value='';
        submit.textContent='读稿中…';error.textContent='';prompt.disabled=true;
        const result=await request('send',{...args,send:true});
        if(api.book!==book)throw Error(book.id!==api.book.id?'作品已切换，没有把批注加入另一本书。':'书稿版本已更换，没有把这条批注加入当前版本。');
        const record={id:crypto.randomUUID(),at:new Date().toISOString(),task:choices.find(row=>row[0]===spec.mode)[1],
          provider:'deepseek',model:result.model,revision:result.revision,label:result.label,
          spec,prompt:spec.prompt,result:result.result,status:'已回复'};
        api.book.requests.push(record);reviewQueue.add(record.id);api.touch();
        if(writeBuffer===prompt.value)writeBuffer='';
        const wasOpen=panel.contains(prompt);
        const wasWaiting=panelMode==='waiting';
        const writing=root.contains(document.activeElement)&&document.activeElement.matches('textarea,input');
        if(wasOpen)dismiss(!writing);
        else if(wasWaiting){dismiss(false);watch.refresh();}
        marks();
        const ok=await api.flush();
        if(!ok)api.toast('回复还没有保存，请处理保存提示。');
        else if(wasOpen&&panel.hidden&&api.book.focus===book.focus){
          const marker=pin(record);
          if(marker&&reviewPoint?.rect&&record.spec.scope==='selection'){
            floatingReview(record,reviewPoint);
          }
        }
      }catch(problem){
        const message=problem.message||'暂时没有收到答复。';
        if(panelMode==='waiting'){dismiss(false);watch.refresh();}
        warn(message);
      }finally{
        if(send){
          if(panelMode==='waiting'){dismiss(false);watch.refresh();}
          pending=null;submit.disabled=false;submit.textContent='发送 ↑';prompt.disabled=false;
        }
      }
    }
    preview.ontoggle=()=>{if(preview.open)run(false);reposition();};
    secondary.ontoggle=reposition;
    panel.append(who,chips,prompt,check,error,footer);
    choose('evaluate');context();
    prompt.focus({preventScroll:true});
    request('info').then(value=>{
      seenInfo=value;
      if(!panel.contains(key))return;
      info.textContent=value.configured?'已配置官方 Key · 按用量计费':'仅本次使用，不写入书稿 · 官方按量计费';
      key.placeholder=value.configured?'已配置，可临时更换':'请填官方 API Key';
      if(!value.configured)secondary.open=true;
      reposition();
    }).catch(()=>{if(panel.contains(key))warn('请从本机快捷方式打开最新版。');});
  }
  function pin(record){
    const spec=record?.spec||{},level=here();
    if(spec.item){
      return Array.from(root.querySelectorAll('.entry')).find(node=>node.dataset.itemId===spec.item)?.querySelector('.ink-mark')||null;
    }
    if(spec.scope==='all'||spec.level===level?.id)return root.querySelector('.editor-header .ink-mark');
    return null;
  }
  let fresh=null;
  function hideFresh(){fresh?.remove();fresh=null;}
  function floatingReview(record,point){
    hideFresh();
    const rect=point?.rect;
    if(!rect||desk.scrollTop!==point.scroll||record.spec?.scope!=='selection')return;
    fresh=icon(message,'查看刚刚的批注',()=>{
      const place={rect:copyRect(fresh.getBoundingClientRect()),scroll:desk.scrollTop};
      hideFresh();showRecord(record,place);
    },'selection-ai reply-pin');
    fresh.style.left=Math.min(innerWidth-42,Math.max(10,rect.right+8))+'px';
    fresh.style.top=Math.min(innerHeight-44,Math.max(55,rect.top-34))+'px';
    document.body.append(fresh);
  }
  document.addEventListener('pointerdown',event=>{
    if(fresh&&!fresh.contains(event.target))hideFresh();
    if(!panel.hidden&&!panel.contains(event.target)&&!event.target.closest?.('.selection-ai'))dismiss();
  },true);
  document.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Escape'&&!panel.hidden){
      event.preventDefault();dismiss(true);return;
    }
    if(event.key==='Escape'&&fresh){
      event.preventDefault();hideFresh();return;
    }
    if(event.altKey&&event.key==='/'){
      event.preventDefault();
      const link=root.querySelector('.ink-entire');
      if(link)link.click();
    }
  },true);
  new ResizeObserver(reposition).observe(panel);
  const observer=new MutationObserver(()=>{
    watch.refresh();
    if(!panel.hidden&&!currentRecord)dismiss();
    marks();
    if(!panel.hidden&&currentRecord){
      if(typeof currentRecord.base!=='number'&&currentRecord.spec?.item&&
        !api.book?.levels?.some(level=>level.items.some(item=>item.id===currentRecord.spec.item))){
        dismiss();return;
      }
      reposition();
    }
  });
  observer.observe(root,{childList:true});
  desk.addEventListener('scroll',()=>{hideFresh();reposition();},{passive:true});
  window.addEventListener('resize',()=>{hideFresh();reposition();});
  return {refresh:marks,isBusy:()=>Boolean(pending||!panel.hidden)};
}
