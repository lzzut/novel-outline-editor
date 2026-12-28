import {openThreads} from './threads.js';

const library = {
  whole: {
    noun:'转折', intro:'一句话故事', summary:'谁非得做什么？如果失败，会失去什么？',
    example:['找回沉船的航迹','女孩要证明母亲没有弃船。她循着三份互相矛盾的航海日志追到灯塔，最终发现母亲为了引开追兵，故意留下了假航线。'],
    frame:[['want','主角所求','想得到什么，为什么非做不可'],['force','最大阻力','是谁或什么反复拦住他'],['truth','作者知道的真相','暂不让角色和读者知道也可以'],['end','终局选择','最后做什么选择，代价由谁承担']],
    item:[['shift','转折后的新方向','这件事让主角改变了什么打算？'],['weave','牵动哪条支线','另一人的选择，如何改写主角的计划？']],
    body:'写改变整本书走向的事，略去动作细节。', action:'拆到阶段'
  },
  arc:{
    noun:'事件',intro:'这一段要走到哪儿',summary:'从什么处境开始？阶段末，什么已经回不去了？',
    example:['第一段 · 失踪的船','从带回无人驾驶的旧船，到拿到一份被篡改的航海日志。女儿找到了证据，却因此失去老船长的信任。'],
    frame:[['start','起点与目标','人物带着什么问题进来'],['turn','计划受阻','哪件事使原先的办法失效'],['pay','阶段兑现','解决哪件事，谁付出代价'],['out','带往下一段','留下什么后果或新的疑问']],
    item:[['move','谁采取行动','他想解决哪件事？'],['cost','得到与失去','这次的选择带来什么后果？'],['next','由此引发','现在又不得不做什么？']],
    body:'写一件能改变计划的事。细节留给场景。',action:'拆成场景'
  },
  beats:{
    noun:'场景',intro:'场景之间怎么接',summary:'接住上一个事件，现场有哪些人？他们离开时发生了什么变化？',
    example:['码头 · 索要日志','女儿要借日志。船长伸手拦她，她只能当面说出母亲的秘密。船长交出日志，却收走了她的船钥匙。她得另找办法出海。'],
    item:[['pov','视角 · 时地','跟着谁看？什么时候，在哪里？'],['want','进场目的','他此刻想拿到什么？'],['block','阻碍','谁不让他如愿？'],['choice','选择与结果','做了什么，局面怎样改变？'],['bond','关系前后','甲如何对乙？乙下次还会怎么对甲？'],['known','信息差','谁知情？读者看到哪条证据？'],['after','下一步','谁因此改变了打算？']],
    body:'现场发生了什么？写到人物的下一步改变就可以停。',action:'编入章节'
  },
  chapters:{
    noun:'章节',intro:'这一组章节的阅读节奏',summary:'读者为哪件事翻页？哪一章给答案、哪一章换问题？',
    example:['第 3 章 · 少了一页','用“日志怎么会在她家”开场，接码头索要日志和回家验页两场。兑现拿到日志的期待，停在唯一缺页恰好是母亲失踪那天。'],
    item:[['entry','从哪儿切入','上一章留下什么，第一幕先给什么？'],['pay','本章给读者什么','答案、进展，或一次情感回应'],['exit','停在哪里','收在哪个动作或决定？'],['pull','翻页的理由','下一章还期待谁做什么？也可以在这里收束。']],
    body:'一句话写清这章的变化。场景直接引用，不需要再抄。',action:'写正文'
  },
  draft:{noun:'草稿',intro:'写作便笺',summary:'这页只留给你写作时要记住的事，导出正文时不带出。',item:[],body:'直接从你最想写的那一句开始。'}
};
const el=(tag,cl='',text='')=>{
  const node=document.createElement(tag);node.className=cl;node.textContent=text;return node;
};
function btn(text,run,cls='minor'){
  const node=el('button',cls,text);node.type='button';node.onclick=run;return node;
}
function kind(level){return level.id.split('-').at(-1);}
function spec(level){return library[kind(level)];}
function locate(book,id){
  for(const [index,level] of book.levels.entries()){
    const item=level.items.find(row=>row.id===id);
    if(item)return {index,level,item};
  }
}
function label(item){return item.title.trim()||item.text.trim().slice(0,24)||'未命名';}
function snapshot(item){return JSON.stringify([item.title,item.text,item.plan||{},(item.sources||[]).map(source=>source.id)]);}
function connect(item){return {id:item.id,name:label(item),snapshot:snapshot(item)};}
function compare(book,source){
  const found=locate(book,source.id);
  return !found?'原条目已移除':source.snapshot!==snapshot(found.item)?'上层有修改':'';
}
function parents(index){
  if(index===0)return [];
  if(index===10)return [3,6,9];
  if((index-1)%3===0)return [0];
  return [index-1];
}
function children(index){
  if(index===10)return [];
  if(index===0)return [1,4,7];
  return [index%3===0?10:index+1];
}
function fieldGrid(owner,fields,update) {
  const group=el('div','field-grid');
  for(const [key,name,hint] of fields){
    const row=el('label','plan-field'),input=el('textarea');
    input.dataset.field=key;input.rows=1;input.placeholder=hint;input.setAttribute('aria-label',name);
    input.value=owner.plan?.[key]||'';
    input.addEventListener('input',()=>{
      owner.plan??={};owner.plan[key]=input.value;fit(input);update();
    });
    row.append(el('span','',name),input);group.append(row);
  }
  return group;
}
function fit(input){
  if(!input.offsetWidth)return;
  input.style.height='auto';input.style.height=(input.scrollHeight+3)+'px';
}
function folding(title,owner,fields,update,open=false) {
  const details=el('details','work-fields');
  details.open=open;
  details.append(el('summary','',title),fieldGrid(owner,fields,update));
  details.ontoggle=()=>{if(details.open)details.querySelectorAll('textarea').forEach(fit);};
  return details;
}
function references(book,id){
  return book.levels.flatMap(level=>level.items.filter(item=>item.sources?.some(link=>link.id===id)).map(item=>({item,level})));
}
function upstream(book,item,seen=new Set()){
  if(seen.has(item.id))return false;
  seen.add(item.id);
  return (item.sources||[]).some(source=>compare(book,source)||upstream(book,locate(book,source.id).item,seen));
}
function refill(box,options){
  box.replaceChildren(...options.map(([name,key])=>new Option(name,key)));
}
function extra(item,fields){
  return fields.flatMap(([key,name])=>item.plan?.[key]?.trim()?[name+'：'+item.plan[key]]:[]);
}
export function planText(book,level,item){
  if(!item)return extra(level,spec(level).frame||[]);
  const lines=extra(item,spec(level).item);
  for(const link of item.sources||[]){
    const ref=locate(book,link.id);
    lines.push('↳ '+(ref?ref.level.name+' · '+label(ref.item):link.name+'（已移除）'));
    if(ref&&['chapters','draft'].includes(kind(level)))lines.push(ref.item.text);
  }
  for(const thread of book.threads||[]){
    for(const event of thread.events.filter(row=>row.itemId===item.id)){
      lines.push(thread.type+' · '+thread.title+' / '+event.status+'：'+event.text);
    }
  }
  return lines;
}
export function mountPlanner(root,api){
  const book=()=>api.book;
  const thisLevel=()=>book().levels[book().focus];
  function jump(id){
    const found=locate(book(),id);
    if(!found)return api.toast('条目已移除');
    api.close();api.select(found.index);
    const card=Array.from(root.querySelectorAll('.entry')).find(row=>row.dataset.itemId===id);
    if(card){card.scrollIntoView({block:'center'});card.querySelector('.entry-title').focus({preventScroll:true});}
  }
  function threadPanel(itemId='',threadId=''){
    openThreads({...api,book:book(),jump,refresh:refreshLabels},itemId,threadId);
  }
  function refreshLabels(){
    const threads=book().threads||[];
    document.getElementById('threads-count').textContent=threads.length||'';
    for(const wrap of root.querySelectorAll('.thread-strip')){
      const id=wrap.closest('.entry').dataset.itemId;
      wrap.replaceChildren();
      for(const thread of threads){
        const event=thread.events.filter(row=>row.itemId===id).at(-1);
        if(event)wrap.append(btn(thread.title+' · '+event.status,()=>threadPanel('',thread.id),'thread-tag'));
      }
    }
    audit();
  }

  function commit(action,where){
    action();api.touch();api.close();
    if(where)jump(where);
    else {api.redraw();audit();}
  }
  function explain(){
    const box=api.dialog('同一个故事，四种写法');
    const names=['总纲 · 全书发生了什么','阶段大纲 · 这段得到什么又失去什么','细纲 · 场景里的选择','章纲 · 读者在哪里翻页'];
    box.append(el('p','','以《沉船的航迹》为例。只写你现在用得上的部分。'));
    ['whole','arc','beats','chapters'].forEach((key,index)=>{
      const line=el('article','example');
      line.append(el('h3','',names[index]),el('p','',library[key].example[1]));box.append(line);
    });
  }
  function newItem(title,source=[],text=''){
    return {id:crypto.randomUUID(),title,status:'待定',text,sources:source.map(connect)};
  }
  function split(item){
    const index=book().focus,level=thisLevel(),target=children(index);
    if(kind(level)==='beats')return assemble(index+1,null,item);
    const isDraft=kind(level)==='chapters';
    const box=api.dialog(spec(level).action+' · '+label(item));
    const destination=el('select');destination.setAttribute('aria-label','去往哪一层');
    refill(destination,target.map(to=>[book().levels[to].name,to]));
    const lines=el('textarea');
    lines.rows=isDraft?1:4;
    lines.placeholder=kind(level)==='arc'?'一行一场，例如：\n码头 · 女儿去借日志\n渔船 · 发现缺了一页':'每行一个标题，也可以留空，到下一层直接写。';
    lines.setAttribute('aria-label','新条目标题');
    if(isDraft)lines.value=item.title;
    box.append(el('p','source-preview',item.text||'只引用原条目，不移动原稿。'),destination,
      el('p','',isDraft?'正文会带着本章场景做参照，章纲不会混进稿子。':'给要展开的内容起个名字，或直接创建一个空白条目。原稿保留。'),lines,
      btn(isDraft?'打开草稿':'创建并去写',()=>{
        const names=lines.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
        const rows=(names.length?names:['']).map(title=>newItem(title,[item]));
        commit(()=>book().levels[Number(destination.value)].items.push(...rows),rows[0].id);
      },'primary'));
    lines.focus();
  }
  function assemble(index,existing=null,chosen=null){
    const level=book().levels[index],isChapter=kind(level)==='chapters',isDraft=level.id==='draft';
    const box=api.dialog(existing?'调整来源与顺序':isChapter?'选场景组章':'从上层接着写');
    const targetTitle=el('input');
    const pool=parents(index).flatMap(parent=>book().levels[parent].items);
    let sources=existing?.sources?.slice()||(chosen?[connect(chosen)]:[]);
    if(!existing){
      targetTitle.placeholder=isChapter?'新章标题，稍后也能改':'新条目标题';
      targetTitle.setAttribute('aria-label','新条目标题');box.append(targetTitle);
    }
    const selected=el('div','source-list'),options=el('div','source-pool');
    function update(){
      selected.replaceChildren();options.replaceChildren();
      sources.forEach((source,pos)=>{
        const data=locate(book(),source.id),row=el('div','arrange');
        row.append(el('span','',(pos+1)+'. '+(data?label(data.item):source.name+'（已移除）')));
        const up=btn('↑',()=>{sources.splice(pos-1,0,sources.splice(pos,1)[0]);update();});
        up.title='提前';up.disabled=!pos;
        const remove=btn('移出',()=>{sources.splice(pos,1);update();});
        row.append(up,remove);selected.append(row);
      });
      const available=pool.filter(item=>!sources.some(link=>link.id===item.id));
      if(!available.length)options.append(el('p','',pool.length?'没有其他可选条目。':'上层还没写也没关系，可以先独立起稿。'));
      for(const candidate of available){
        const already=references(book(),candidate.id).filter(ref=>ref.level.id===level.id);
        const pick=btn('',()=>{sources.push(connect(candidate));update();},'pick-source');
        pick.append(el('strong','','＋ '+label(candidate)));
        if(already.length)pick.append(el('small','','也用于 '+already.map(ref=>label(ref.item)).join('、')));
        if(candidate.text)pick.append(el('span','',candidate.text));
        options.append(pick);
      }
    }
    update();
    box.append(el('p','',isChapter?'选一场或多场，按本章阅读顺序排列。保留原场景，后续修改会在这里同步。':'引用原条目，随时可跳回查看。'),selected,options);
    const save=btn(existing?'保存关联':isChapter?'组成一章':'开始写',()=>{
      const item=existing||newItem(targetTitle.value.trim()||(isDraft?sources[0]?.name:'')||'');
      commit(()=>{item.sources=sources;if(!existing)level.items.push(item);},item.id);
    },'primary');
    box.append(save);
  }
  function reviewLink(item,source){
    const found=locate(book(),source.id);
    const box=api.dialog(found?'上层改动 · 对照原稿':'原条目已移除');
    let previous=[];
    try{previous=JSON.parse(source.snapshot);}catch{}
    box.append(el('h3','','关联时'),el('p','source-preview',[previous[0]||source.name,previous[1],...Object.values(previous[2]||{})].filter(Boolean).join('\n')));
    if(found){
      box.append(el('h3','','现在'),el('p','source-preview',[label(found.item),found.item.text,...extra(found.item,spec(found.level).item)].join('\n')),
        btn('已核对，保留当前写法',()=>commit(()=>Object.assign(source,connect(found.item)),item.id),'primary'));
    }
    box.append(btn('解除这条关联',()=>commit(()=>item.sources=item.sources.filter(link=>link!==source),item.id)));
  }
  function sourceStrip(item,level){
    const area=el('div','source-block');
    for(const source of item.sources||[]){
      const from=locate(book(),source.id),change=compare(book(),source);
      const row=el('div','ref-row');
      if(from)row.append(btn('↖ '+label(from.item),()=>jump(source.id),'source-link'));
      if(change)row.append(btn(change+' · 核对',()=>reviewLink(item,source),'changed'));
      if(from&&['chapters','draft'].includes(kind(level))){
        const note=el('details','scene-snapshot');
        const glimpse=el('summary','',from.item.text||'看原条目');
        note.append(glimpse,el('p','',[from.item.text,...extra(from.item,spec(from.level).item)].join('\n')));
        if(level.id==='draft'){
          for(const link of from.item.sources||[]){
            const beat=locate(book(),link.id);
            if(beat)note.append(el('p','',label(beat.item)+' · '+beat.item.text));
          }
          note.open=true;
        }
        row.append(note);
      }
      area.append(row);
    }
    return area;
  }
  function quickPaste(){
    const lvl=thisLevel();
    const box=api.dialog('整理已有材料');
    const input=el('textarea');input.rows=7;input.placeholder='把作家助手里的文字粘贴到这里…';
    input.setAttribute('aria-label','旧稿材料');
    const mode=el('select');mode.setAttribute('aria-label','切分方式');
    refill(mode,[['按章节标题分开','chapter'],['每个空行分一条','blank'],['每行一条','lines'],['整段保留','one']]);
    const output=el('div','source-pool'),file=el('input');
    file.type='file';file.accept='.txt,.md,text/plain,text/markdown';
    file.onchange=async()=>{if(file.files[0]){input.value=await file.files[0].text();parse();}};
    const send=btn('加入本页',()=>{
      if(!rows.length)return;
      commit(()=>lvl.items.push(...rows),rows[0].id);
    },'primary');
    let rows=[];
    function parse(){
      const content=input.value.replace(/\r\n?/g,'\n');
      const splitAt={chapter:/\n(?=[ \t]*(?:#{1,5}\s*)?第\s*[一二三四五六七八九零两十百千〇0-9]+\s*[章节回卷])/u,blank:/\n\s*\n/,lines:/\n/,one:null}[mode.value];
      rows=(splitAt?content.split(splitAt):[content]).filter(part=>part.trim()).map(part=>{
        const pieces=part.split('\n');
        const title=pieces.length>1&&pieces[0].length<=55?pieces.shift():'';
        return newItem(title,[],pieces.join('\n'));
      });
      output.replaceChildren(...rows.map((row,i)=>el('p','',String(i+1)+' · '+label(row))));
      send.disabled=!rows.length;send.textContent='追加到'+lvl.name+' · '+rows.length+' 条';
    }
    input.oninput=mode.onchange=parse;parse();
    box.append(el('p','','粘贴文字或打开本地 TXT / Markdown。先看拆分结果，确认后追加，不替换已有内容。'),file,input,mode,output,send);
  }

  function audit(){
    const spot=document.getElementById('checks');
    const findings=[];
    book().levels.forEach((level,index)=>level.items.forEach(item=>{
      if(!upstream(book(),item))return;
      const source=item.sources.find(ref=>compare(book(),ref));
      const direct=!!source;
      findings.push(btn((direct?'核对 ':'受影响 ')+level.name+' · '+label(item),()=>direct?reviewLink(item,source):jump(item.id),'audit-link'));
    }));
    spot.replaceChildren();
    if(findings.length){
      const panel=el('details','audit');
      panel.open=true;
      panel.append(el('summary','','改动影响 · '+findings.length),...findings);
      spot.append(panel);
    }
  }
  function bands(){
    const group=el('div','phase-map');
    for(const [pos,index] of [1,4,7].entries()){
      const level=book().levels[index],name=['前期','中期','后期'][pos];
      const tile=btn('',()=>api.select(index),'phase-tile');
      const hint=['从哪儿入局','旧办法为何失效','最后怎样收束'][pos];
      tile.append(el('strong','',name+'  →'),el('span','',level.plan?.goal||level.plan?.start||level.summary||hint));
      tile.title=level.summary||hint;
      group.append(tile);
    }
    return group;
  }
  function pacing(index){
    const box=api.dialog('连读章纲 · 看章与章怎么接');
    const chapters=book().levels.flatMap((level,pos)=>kind(level)==='chapters'?
      level.items.map((item,order)=>({level,item,pos,order})):[]);
    if(!chapters.length){box.append(el('p','','还没有章节，先选几场戏组成一章。'));return;}
    const rail=el('div','pace-nav');
    const body=el('div','pace-body');
    function display(pos){
      body.replaceChildren();
      const all=chapters.filter(chapter=>pos===-1||chapter.pos===pos);
      if(!all.length)body.append(el('p','','这部分还没有章纲。'));
      all.forEach(({level,item,order},place)=>{
        const row=el('article','pace-chapter');
        const parts=item.plan||{};
        const ids=(item.sources||[]).map(source=>source.id);
        const lines=(book().threads||[]).flatMap(thread=>thread.events.filter(event=>ids.includes(event.itemId)||event.itemId===item.id).map(event=>thread.title+' · '+event.status));
        const next=all[place+1];
        const first=locate(book(),ids[0])?.item;
        row.append(btn(level.name+' · '+(order+1)+'　'+label(item)+' ↗',()=>jump(item.id),'pace-title'));
        const bodyLines=[['切入',parts.entry||first?.title],['推进',item.text],['兑现',parts.pay],['停笔',parts.exit],['期待',parts.pull]];
        for(const [name,value] of bodyLines)if(value){
          const pair=el('div','pace-line');
          pair.append(el('strong','',name),el('span','',value));row.append(pair);
        }
        if(lines.length)row.append(el('p','pace-tags',lines.join('　')));
        body.append(row);
        if(next){
          const end=parts.exit||parts.pull;
          const opening=next.item.plan?.entry;
          const link=el('div','handover');
          link.append(el('strong','','章末 → 下一章开头'),el('p','',(end||'上一章留白')+' → '+(opening||'下一章尚未写切入点')));
          body.append(link);
        }
      });
      for(const child of rail.children)child.classList.toggle('active',child.dataset.pos===String(pos));
    }
    for(const [caption,pos] of [['全书',-1],['前期',3],['中期',6],['后期',9]]){
      const group=btn(caption,()=>display(pos));group.dataset.pos=pos;rail.append(group);
    }
    box.append(rail,body);display(index);
  }
  function decorate(){
    const level=thisLevel(),index=book().focus,mode=kind(level),config=spec(level);
    root.dataset.mode=mode;
    const summary=root.querySelector('.summary'),header=root.querySelector('.editor-header');
    const heading=header.querySelector('h1');
    heading.title='点这里修改本页标题';
    const add=header.querySelector('.add-item');
    add.textContent='＋ 新建'+config.noun;
    root.querySelector('.append').textContent='＋ 再写一'+({whole:'个转折',arc:'个事件',beats:'场',chapters:'章',draft:'段正文'}[mode]);
    summary.placeholder=config.summary;
    const line=el('div','purpose');
    line.append(el('strong','',config.intro));
    if(mode!=='draft')line.append(btn('看看例子',explain,'text-action'));
    summary.before(line);
    const intro=el('section','plan-head');
    if(mode==='whole')intro.append(bands());
    if(config.frame)intro.append(folding(mode==='whole'?'人物与终局':'阶段的起点、转折与出口',level,config.frame,api.touch,mode==='arc'));
    if(mode==='beats'){
      const strip=el('div','scene-list');
      level.items.forEach((item,i)=>strip.append(btn((i+1)+' · '+label(item),()=>jump(item.id),'scene-nav')));
      if(level.items.length)intro.append(strip);
    }
    if(mode==='chapters'){
      const count=book().levels[index-1].items.filter(item=>!level.items.some(ch=>ch.sources?.some(ref=>ref.id===item.id))).length;
      const stack=el('div','chapter-tray');
      stack.append(el('span','',count?count+' 场尚未分章':'按阅读顺序组合场景'),btn('选场景组章',()=>assemble(index),'primary'));
      stack.append(btn('连读章纲',()=>pacing(index),'read-chapters'));
      intro.append(stack);
    }
    if(mode!=='whole'&&mode!=='chapters'){
      const labelText={arc:'从总纲挑转折',beats:'从阶段大纲挑事件',draft:'从章纲开始写'}[mode];
      intro.append(btn('↳ '+labelText,()=>assemble(index),'pick-parent'));
    }
    if(!level.items.length&&mode!=='draft'){
      const short=el('div','empty-idea');
      short.append(el('strong','','例如：'+config.example[0]),el('p','',config.example[1]));
      intro.append(short);
    }
    summary.after(intro);
    root.querySelectorAll('.entry').forEach((card,i)=>{
      const item=level.items[i],body=card.querySelector('.entry-body');
      body.placeholder=config.body;
      card.querySelector('.entry-title').placeholder=config.noun+'标题';
      if(item.sources?.length)body.before(sourceStrip(item,level));
      if(config.item.length){
        const what={whole:'方向与支线',arc:'行动和后果',beats:'展开场景',chapters:'章首与章末'}[mode];
        const fields=folding(what,item,config.item,api.touch,
          (mode==='chapters'||mode==='beats')&&(i===0||!item.title));
        fields.classList.add('item-fields');card.append(fields);
      }
      const footer=el('div','entry-tools');
      if(index!==0)footer.append(btn(item.sources?.length?'调整关联':'关联上层',()=>assemble(index,item)));
      footer.append(btn('＋ 线索',()=>threadPanel(item.id),'attach-thread'));
      if(config.action){
        const targets=references(book(),item.id);
        if(targets.length){
          const link=btn('已展开 '+targets.length,()=>{
            const box=api.dialog('从这里展开的内容');
            targets.forEach(target=>box.append(btn(target.level.name+' · '+label(target.item),()=>jump(target.item.id),'pick-source')));
          });
          footer.append(link);
        }
        footer.append(btn(config.action+' →',()=>split(item),'expand-item'));
      }
      card.append(el('div','thread-strip'),footer);
    });
    refreshLabels();
  }
  const addTool=(id,run)=>{document.getElementById(id).onclick=()=>{api.drawer();run();};};
  addTool('threads',()=>threadPanel());
  addTool('paste-in',quickPaste);
  return {decorate,audit,jump,threadPanel};
}
