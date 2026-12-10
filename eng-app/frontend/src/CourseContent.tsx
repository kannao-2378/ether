import {useEffect,useState} from 'react';
import {learningFetch} from './testMode';
import {KnowledgeContent} from './KnowledgeContent';

// 状态只取最近一次自评，没自评时回退到队列状态；不新增梳理口径。
// 四级展示：未学 / 模糊 / 认识 / 熟悉(单词、词块) 或 迁移(其余条目)，最高档同级。
function levelOf(item:any){
 const top=item?.item_type==='word'?'熟悉':'迁移';
 if(!item||item.status==='new')return {level:0,label:'未学'};
 const cf=item.last_confidence;
 if(cf==='fuzzy')return {level:1,label:'模糊'};
 if(cf==='remember')return {level:2,label:'认识'};
 if(cf==='familiar'||cf==='transfer')return {level:3,label:top};
 const st=item.status;
 if(st==='fuzzy'||st==='relearning')return {level:1,label:'模糊'};
 if(st==='remember')return {level:2,label:'认识'};
 if(st==='familiar'||st==='transfer')return {level:3,label:top};
 return {level:0,label:'未学'};
}

const TYPE_LABELS:Record<string,string>={focus:'搭配',sentence:'必背句',transfer:'迁移案例'};

// 词典里的状态改写只覆盖最近一次自评，不新增复习事件。
function confidenceOf(item:any){
 const cf=item?.last_confidence;
 if(cf==='fuzzy'||cf==='remember'||cf==='familiar'||cf==='transfer')return cf;
 const st=item?.status;
 if(st==='fuzzy'||st==='relearning')return 'fuzzy';
 if(st==='remember')return 'remember';
 if(st==='familiar')return 'familiar';
 if(st==='transfer')return 'transfer';
 return '';
}

function StateEditor({item,onSaved}:{item:any;onSaved:(id:string,status:string,confidence:string)=>void}){
 const current=confidenceOf(item);
 const options=item.item_type==='word'?[['familiar','熟悉'],['remember','认识'],['fuzzy','模糊']]:[['transfer','迁移'],['remember','认识'],['fuzzy','模糊']];
 const [draft,setDraft]=useState(current),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(){
  if(!draft||draft===current||busy)return;
  setBusy(true);setError('');
  try{
   const r=await learningFetch('/api/user-courses/overwrite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({item_id:item.id,confidence:draft})});
   const data=await r.json().catch(()=>null);
   if(!r.ok)throw Error(typeof data?.detail==='string'?data.detail:'保存失败，请重试');
   onSaved(item.id,data.status,draft);
  }catch(e){setError(e instanceof Error?e.message:'保存失败，请重试');}
  finally{setBusy(false);}
 }
 return <div className="item-state-editor"><span>当前状态</span><div className="item-state-actions">{options.map(([v,l])=><button key={v} type="button" aria-pressed={draft===v} disabled={busy} onClick={()=>setDraft(v)}>{l}</button>)}<button type="button" className="item-state-save" disabled={busy||!draft||draft===current} onClick={()=>void save()}>{busy?'保存中…':'保存'}</button></div>{error&&<small role="alert">{error}</small>}</div>;
}
const GROUP_ORDER:Record<string,number>={rule:0,grammar:1,collocation:2};
const ITEM_ORDER:Record<string,number>={word:0,focus:1,sentence:2,transfer:3};

function CourseBlock({course,speak}:{course:any;speak:(text:string)=>void}){
 const [detail,setDetail]=useState<any>(null),[error,setError]=useState('');
 const [openId,setOpenId]=useState(''),[editId,setEditId]=useState(''),[knowledge,setKnowledge]=useState<any>(null),[knowledgeBusy,setKnowledgeBusy]=useState(false);
 useEffect(()=>{let active=true;learningFetch(`/api/user-courses/${encodeURIComponent(course.id)}`).then(r=>{if(!r.ok)throw Error('课程内容读取失败');return r.json();}).then(d=>{if(active)setDetail(d);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'课程内容读取失败');});return()=>{active=false;};},[course.id]);
 async function toggleItem(item:any,edit=false){
  if(!edit&&openId===item.id){setOpenId('');setEditId('');return;}
  setEditId(edit?item.id:'');
  if(openId===item.id)return;
  setOpenId(item.id);
  if(item.item_type!=='word'&&item.item_type!=='focus'){setKnowledge(null);setKnowledgeBusy(false);return;}
  setKnowledge(null);setKnowledgeBusy(true);
  try{const r=await learningFetch(`/api/user-courses/item/${encodeURIComponent(item.id)}`);if(!r.ok)throw Error('资料读取失败');setKnowledge(await r.json());}
  catch{setKnowledge(null);}
  finally{setKnowledgeBusy(false);}
 }
 if(error)return <p role="alert">{error}</p>;
 if(!detail)return <p>正在读取课程内容…</p>;
 const groups=detail.course?.groups||[],items:any[]=detail.items||[],progress=detail.progress||{};
 const byGroup=new Map<number,any[]>();
 for(const item of items){const list=byGroup.get(item.group_position)||[];list.push(item);byGroup.set(item.group_position,list);}
 const ordered=groups.map((g:any,gi:number)=>({g,gi})).sort((a:any,b:any)=>(GROUP_ORDER[a.g.group_type||a.g.target?.type]??9)-(GROUP_ORDER[b.g.group_type||b.g.target?.type]??9)||a.gi-b.gi);
 const pct=progress.total?Math.round((progress.learned/progress.total)*100):0;
 return <div className="course-block">
  <h3>{detail.title||course.title}</h3>
  <div className="course-progress">
   <div className="course-progress-bar"><span style={{width:pct+'%'}}/></div>
   <p><strong>{progress.learned??0}</strong> / {progress.total??0} 项已学 · 单词/词块 <strong>{progress.words_learned??0}</strong> / {progress.words_total??0}</p>
  </div>
  {ordered.map(({g,gi}:{g:any;gi:number},orderIndex:number)=>{
   const list=(byGroup.get(gi)||[]).slice().sort((a:any,b:any)=>(ITEM_ORDER[a.item_type]??9)-(ITEM_ORDER[b.item_type]??9)||a.item_position-b.item_position);
   const vocab:any[]=Array.isArray(g.vocabulary)?g.vocabulary:[];
   const learned=vocab.reduce((n:number,_:any,wj:number)=>{
    const item=list.find((x:any)=>x.item_type==='word'&&x.item_position===wj);
    return n+(item&&item.status!=='new'?1:0);
   },0);
   let lastType='';
   return <details className="course-group" key={gi} open={orderIndex===0}>
    <summary><span>{g.group_title||`第 ${gi+1} 组`}</span><small>{learned} / {vocab.length} 词已学</small></summary>
    {list.map((item:any)=>{
     const state=levelOf(item),showLabel=item.item_type!==lastType;lastType=item.item_type;
     const en=item.item_type==='word'?(vocab[item.item_position]?.english||item.answer):item.answer;
     const expanded=openId===item.id;
     return <div className="course-item-row" key={item.id}>
      {showLabel&&TYPE_LABELS[item.item_type]&&<p className="course-type-label">{TYPE_LABELS[item.item_type]}</p>}
      <button type="button" className="course-item" aria-expanded={expanded} aria-label={`${en} ${item.prompt||''} ${state.label}`} title={`${en}${item.prompt?' · '+item.prompt:''}`} onClick={()=>void toggleItem(item)}>
       <span className={'course-item-state level-'+state.level}>{state.label}</span>
       <span className="course-item-text"><strong>{en}</strong>{item.prompt&&<small>{item.prompt}</small>}</span>
      </button>
      {expanded&&<div className="course-item-detail">
       {item.item_type==='word'||item.item_type==='focus'
        ?(knowledgeBusy?<p>正在读取释义…</p>:knowledge?<KnowledgeContent id={item.id} speak={speak} initial={knowledge}/>:<p>释义读取失败。</p>)
        :<><p className="course-item-full"><strong>{en}</strong></p>{item.prompt&&<p className="course-item-full muted">{item.prompt}</p>}</>}
       {item.last_confidence&&editId!==item.id&&<button type="button" className="course-item-edit" aria-label={`修改 ${en} 的当前状态`} title="修改当前状态" onClick={()=>void toggleItem(item,true)}>改</button>}
       {editId===item.id&&<StateEditor item={item} onSaved={(id,status,confidence)=>setDetail((d:any)=>d?{...d,items:d.items.map((x:any)=>x.id===id?{...x,status,last_confidence:confidence}:x)}:d)}/>}
      </div>}
     </div>;
    })}
   </details>;
  })}
 </div>;
}

export function CourseContent({speak}:{speak:(text:string)=>void}){
 const [courses,setCourses]=useState<any[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState('');
 useEffect(()=>{let active=true;learningFetch('/api/user-courses').then(r=>{if(!r.ok)throw Error('课程列表读取失败');return r.json();}).then(d=>{if(active)setCourses(Array.isArray(d)?d:[]);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'课程列表读取失败');}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[]);
 return <section className="course-content">
  <h2>课程内容</h2>
  <p className="course-content-hint">组按 规则 → 语法 → 搭配 排列，组内按 单词/词块 → 搭配 → 必背句 → 迁移案例 排列。左侧文字表示最近一次自评：未学、模糊、认识、熟悉（单词/词块）/ 迁移（其余条目），熟悉与迁移同为最高档；已自评的条目展开后在释义底部有「改」，可覆盖最近一次状态。</p>
  {error&&<p role="alert">{error}</p>}
  {busy&&<p>正在读取课程…</p>}
  {!busy&&!error&&!courses.length&&<p>还没有导入课程。</p>}
  {courses.map(course=><CourseBlock key={course.id} course={course} speak={speak}/>)}
 </section>;
}
