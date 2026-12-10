import {useEffect,useState} from 'react';
import {learningFetch} from './testMode';
import {DailyLimits} from './DailyLimits';
const states:Record<string,string>={new:'未学',learning:'当天复现',relearning:'次日重练',fuzzy:'模糊',remember:'认识',familiar:'熟悉',transfer:'迁移',done:'已完成'};
const types:Record<string,string>={word:'单词',focus:'规则',sentence:'句子',transfer:'迁移'};
// 状态配色沿用词典约定：模糊偏黄、认识蓝、熟悉/迁移绿，其余弱化灰。
const stateLevel:Record<string,string>={fuzzy:'s1',relearning:'s1',learning:'s2',remember:'s2',familiar:'s3',transfer:'s3'};
const typeOrder: string[]=['word','focus','sentence','transfer'];
export function UserCoursePlan({start}:{start:()=>void}){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[tab,setTab]=useState<'review'|'new'>('review');
 useEffect(()=>{let active=true;const load=()=>learningFetch('/api/user-courses/summary').then(r=>{if(!r.ok)throw Error('自定课程计划读取失败');return r.json();}).then(d=>{if(active){setData(d);setError('');}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'读取失败');});void load();
  // 保存额度或设置变化后重新读取计划。
  window.addEventListener('settings-status',load);return()=>{active=false;window.removeEventListener('settings-status',load);};},[]);
 const due:any[]=data?.due_items||[];const fresh:any[]=data?.new_items||[];
 // 新学按组组织：组号、构成计数、核心句（取组内规则条目英文），单词行带中文释义。
 const newGroups:any[]=[];
 for(const item of fresh){const pos=(item.group_position??0);let g=newGroups[newGroups.length-1];
  if(!g||g.pos!==pos){g={pos,rule:'',counts:[] as any[],words:[] as any[],n:0};newGroups.push(g);}
  g.n++;
  const t=item.item_type;const row=g.counts.find((x:any)=>x.type===t);
  if(row)row.n++;else g.counts.push({type:t,n:1});
  if(t==='focus'&&!g.rule)g.rule=item.answer;
  if(t==='word')g.words.push(item);
 }
 return <section className="panel user-plan"><h2>自定课程计划</h2>
 {error&&<p role="alert">{error}</p>}
 {!data&&!error&&<p>读取计划…</p>}
 {data&&<>
 {/* 计划设置：压成一行，默认视觉权重最低 */}
 <div className="plan-settings-row"><DailyLimits/></div>
 {/* 今日复习 / 今日新学双标签切换，右侧开始学习 */}
 <div className="plan-tabs-row"><div className="plan-tabs" role="tablist" aria-label="今日内容">
   <button role="tab" aria-pressed={tab==='review'} onClick={()=>setTab('review')}>今日复习 · {data.due}</button>
   <button role="tab" aria-pressed={tab==='new'} onClick={()=>setTab('new')}>今日新学 · {data.new_pending}</button>
  </div><button className="plan-start" onClick={start}>开始学习</button></div>
 {tab==='review'&&<div>
   <p className="plan-list-head">共 {data.due} 条{data.overdue>0?`（其中逾期 ${data.overdue}）`:''}{data.window>0?` · 轮播窗口占用 ${data.window_count} · 上限 ${data.window}`:''}</p>
   {due.length?<ul className="plan-items">{due.map(item=><li key={item.item_id} className="plan-item">
     <span className="plan-item-text">{item.answer}</span>
     {item.item_type!=='sentence'&&<small className="plan-item-type">{types[item.item_type]||item.item_type}</small>}
     <small className={`plan-item-state ${stateLevel[item.status]||''}`}>{states[item.status]||item.status}</small>
    </li>)}</ul>:<p>今天没有待复习条目。</p>}
   {data.due>due.length&&<p className="plan-list-note">仅列出前 {due.length} 条，其余按组序进入队列。</p>}
  </div>}
 {tab==='new'&&<div>
   {newGroups.map(g=><div key={g.pos} className="plan-new-group">
     <p className="plan-group-head">第 {g.pos+1} 组{g.rule?` · 核心句：${g.rule}`:''}</p>
     <p className="plan-group-sub">构成：{typeOrder.filter(t=>g.counts.some((x:any)=>x.type===t)).map(t=>`${types[t]||t} ${g.counts.find((x:any)=>x.type===t).n}`).join(' · ')}</p>
     {g.words.length>0&&<ul className="plan-new-words">{g.words.map((w:any)=><li key={w.item_id}><span>{w.answer}</span>{w.prompt&&<small>{w.prompt}</small>}</li>)}</ul>}
    </div>)}
   {data.new_pending<=0&&<p>今日新学额度已用完。</p>}
   {data.new_pending>0&&!fresh.length&&<p>没有可新学内容（未学条目为空）。</p>}
   {data.unlearned>fresh.length&&<p className="plan-list-note">共 {data.unlearned} 条未学；仅列出今日额度内前 {fresh.length} 条，句子与迁移不预列，学习时依次出现。</p>}
  </div>}
 {data.courses.length>0&&<details className="plan-courses-list"><summary>已导入课程 · {data.courses.length}</summary>
   {data.courses.map((c:any)=><article className="user-plan-course" key={c.id}><strong>{c.title}</strong><small>导入于 {new Date(c.created_at).toLocaleDateString()}</small></article>)}
  </details>}
 </>}
 </section>;
}
