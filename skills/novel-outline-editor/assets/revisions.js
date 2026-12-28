const fieldNames={entry:'从哪里切入',exit:'章末',pull:'翻页的理由',pay:'兑现',want:'目标',force:'阻力',
  truth:'作者真相',end:'终局',start:'起点',turn:'转折',out:'带往下一段',shift:'新方向',weave:'支线',
  move:'行动',cost:'得失',next:'后果',pov:'场景视角',block:'阻碍',choice:'选择与结果',
  bond:'关系变化',known:'信息差',after:'下一步'};
function fields(owner,level=false){
  const rows=level?[['summary','本页概要',owner.summary]]:[['text','内容',owner.text],['title','标题',owner.title]];
  for(const [key,value] of Object.entries(owner.plan||{}))rows.push(['plan.'+key,fieldNames[key]||key,value]);
  return rows.filter(row=>typeof row[2]==='string'&&row[2].trim());
}
function targets(book,spec){
  const segments=[];
  const addFields=(owner,isLevel,level)=>{
    for(const [name,desc,value] of fields(owner,isLevel)){
      if(spec.scope==='selection'&&name!==spec.field)continue;
      const obj=name.startsWith('plan.')?owner.plan:owner;
      const key=name.split('.').at(-1);
      segments.push({obj,key,value,field:name,levelId:level.id,item:isLevel?null:owner.id,label:[level.name,owner.title,desc].filter(Boolean).join(' · ')});
    }
  };
  for(const level of book.levels){
    if(spec.scope!=='all'&&level.id!==spec.level)continue;
    if(['level','all'].includes(spec.scope)||(!spec.item&&spec.scope==='selection'))addFields(level,true,level);
    for(const item of level.items){
      if(['item','selection'].includes(spec.scope)&&item.id!==spec.item)continue;
      addFields(item,false,level);
    }
  }
  return segments;
}
function matchEdit(book,spec,edit){
  if(!edit.before||!edit.after||edit.before===edit.after)return null;
  if(spec.scope==='selection'){
    if(!Number.isInteger(spec.start)||!Number.isInteger(spec.end)||spec.start<0||spec.end<spec.start)return null;
    if(typeof spec.excerpt!=='string'||spec.end-spec.start!==spec.excerpt.length)return null;
    const segment=targets(book,spec).find(row=>row.field===spec.field);
    if(!segment||segment.value.slice(spec.start,spec.end)!==spec.excerpt)return null;
    const position=spec.excerpt.indexOf(edit.before);
    if(position<0||position!==spec.excerpt.lastIndexOf(edit.before))return null;
    return {...segment,offset:spec.start+position};
  }
  const matches=targets(book,spec).filter(segment=>segment.value.includes(edit.before));
  if(matches.length!==1)return null;
  const hit=matches[0];
  const position=hit.value.indexOf(edit.before);
  return position<0||position!==hit.value.lastIndexOf(edit.before)?null:{...hit,offset:position};
}

function fieldAt(book,place){
  if(!place)return null;
  if(place.type==='scratch'){
    const session=book.session;
    return session&&typeof session.scratch==='string'?{obj:session,key:'scratch',value:session.scratch}:null;
  }
  if(typeof place.field!=='string'||!place.field)return null;
  const level=book.levels.find(row=>row.id===place.levelId);
  const owner=place.item?level?.items.find(row=>row.id===place.item):level;
  if(!owner)return null;
  const key=place.field.split('.').at(-1);
  const obj=place.field.startsWith('plan.')?owner.plan:owner;
  return obj&&typeof obj[key]==='string'?{obj,key,value:obj[key]}:null;
}

function build(tag,cls,text=''){
  const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;
}
function button(text,action,cls=''){
  const node=build('button',cls,text);node.type='button';node.onclick=action;return node;
}

export function proposals(api,record,body,rerender){
  if(!record.decisions||typeof record.decisions!=='object')record.decisions={};
  const state=record.decisions,spec=record.spec||{};
  const pick=(name,value)=>{
    state[name]=value;
    if(Number.isInteger(record.base)&&api.book.notes?.[record.base])api.book.notes[record.base].decisions=state;
  };
  function inform(host,text){
    let hint=host.querySelector('.local-error');
    if(!hint){hint=build('p','local-error');host.append(hint);}
    hint.textContent=text;
  }
  async function save(host){
    api.touch();
    if(!await api.flush(true)){inform(host,'未能保存，请先处理编辑器中的保存提示。');return;}
    api.refresh();api.feedback();rerender();
  }
  function previous(host,id){
    const last=state[id];
    if(!last||last.state==='open')return false;
    const row=build('div','ai-actions');
    row.append(build('span','decision',last.state==='accepted'?(last.custom?'按你的修改采纳':'已采纳'):'已否决'));
    row.append(button(last.state==='accepted'?'撤回这处':'重新考虑',async()=>{
      if(last.state==='accepted'){
        if(last.type==='facts'){
          if(!Array.isArray(api.book.facts)||api.book.facts[last.index]!==last.after)return inform(host,'这条设定后来改过，先保留你的新版本。');
          api.book.facts.splice(last.index,1);
        }else{
          const hit=fieldAt(api.book,last);
          if(!hit||hit.value!==last.after)return inform(host,'这段后来改过，不会覆盖。可以从历史版本回看。');
          hit.obj[hit.key]=last.before;
        }
      }
      pick(id,{state:'open'});
      await save(host);
    },'soft-choice'));
    host.append(row);return true;
  }
  function showProposal(id,proposal,edit){
    if(!proposal?.trim())return;
    const host=build('section','proposal');
    body.append(host);
    const pinned=edit?matchEdit(api.book,spec,edit):null;
    const recheck=()=>{
      if(!pinned)return null;
      const latest=matchEdit(api.book,spec,edit);
      if(!latest||latest.obj!==pinned.obj||latest.key!==pinned.key||latest.value!==pinned.value||latest.offset!==pinned.offset)return null;
      return latest;
    };
    const describe=()=>{
      host.replaceChildren();
      if(edit)host.append(build('p','from-text',edit.before));
      host.append(build('p','to-text',state[id]?.wording||proposal));
      if(previous(host,id))return;
      const controls=build('div','ai-actions');
      const cancel=button('不采用',async()=>{
        pick(id,{state:'declined',proposal});await save(host);
      },'decline');
      const stage=(wording=false)=>{
        const hit=edit?recheck():null;
        if(edit&&!hit)return inform(host,'原句已改动或不唯一。保留现稿，仅供参考。');
        controls.replaceChildren();
        const target=build('p','proposal-target',edit?'替换「'+hit.label+'」里的原句？':'加入「我的设定」？');
        const input=build('textarea','proposal-input');
        input.value=proposal;input.rows=4;
        input.setAttribute('aria-label','修改后采纳');
        if(wording||!edit){
          host.querySelector('.to-text').hidden=true;
          host.insertBefore(input,controls);
        }
        host.insertBefore(target,controls);
        if(!edit){
          const destinations=build('select','proposal-destination');
          destinations.setAttribute('aria-label','放到哪里');
          destinations.append(new Option('我的设定','facts'),new Option('随手记','scratch'));
          const current=api.book.levels.find(level=>level.id===spec.level);
          const item=current?.items.find(row=>row.id===spec.item);
          if(item)destinations.append(new Option('接到「'+(item.title||'原段落')+'」末尾','append'));
          target.replaceChildren('加入哪里？',destinations);
        }
        controls.append(button(edit?'确认替换':'确认加入',async event=>{
          const text=input.value.trim();
          if(!text)return inform(host,'请先写入内容。');
          if(!Number.isInteger(record.base)&&!api.book.requests.includes(record))return inform(host,'版本已变化，请重新打开这条批注。');
          let decision={state:'accepted',proposal,wording:text,custom:text!==proposal};
          if(edit){
            const latest=recheck();
            if(!latest)return inform(host,'原句已变，先保留当前版本。');
            const after=latest.value.slice(0,latest.offset)+text+latest.value.slice(latest.offset+edit.before.length);
            Object.assign(decision,{levelId:latest.levelId,item:latest.item,field:latest.field,before:latest.value,after});
            latest.obj[latest.key]=after;
          }else{
            const type=host.querySelector('.proposal-destination')?.value||'facts';
            decision.type=type;
            if(type==='facts'){
              if(api.book.facts.includes(text))return inform(host,'设定里已有这段话。');
              decision.index=api.book.facts.length;decision.after=text;api.book.facts.push(text);
            }else{
              let owner=api.book.session??={},key='scratch';
              if(type==='append'){
                owner=api.book.levels.find(level=>level.id===spec.level)?.items.find(row=>row.id===spec.item);
                if(!owner)return inform(host,'原段落已移动。');
                key='text';decision.item=owner.id;decision.levelId=spec.level;
              }
              decision.field=key;decision.before=owner[key]||'';
              decision.after=[decision.before,text].filter(Boolean).join('\n');
              owner[key]=decision.after;
            }
          }
          event.currentTarget.disabled=true;
          pick(id,decision);await save(host);
        },'use-choice'),button('取消',describe));
        if(wording)input.focus();
      };
      if(edit){
        controls.append(button('采纳',()=>stage(),'use-choice'),button('改一下',()=>stage(true),'soft-choice'));
      }else{
        controls.append(button('加入…',()=>stage(true),'use-choice'));
      }
      controls.append(cancel);host.append(controls);
    };
    describe();
  }
  if(record.result.draft)showProposal('draft',record.result.draft);
  (record.result.edits||[]).forEach((edit,index)=>{
    if(edit.before&&edit.after&&edit.before!==edit.after)showProposal('edit'+index,edit.after,edit);
  });
}
