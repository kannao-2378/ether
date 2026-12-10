import {useEffect,useState} from 'react';
import {learningFetch} from './testMode';
const CONFIDENCE:Record<string,string>={clear:'记住',hard:'模糊',forgot:'熟悉',fuzzy:'模糊',remember:'认识',familiar:'熟悉',transfer:'迁移'};
const LEVEL:Record<string,{level:number;label:string}>={new:{level:0,label:'未学'},fuzzy:{level:1,label:'模糊'},relearning:{level:1,label:'模糊'},remember:{level:2,label:'认识'},familiar:{level:3,label:'熟悉'},transfer:{level:3,label:'迁移'}};
function levelOfConfidence(confidence:string){
 if(confidence==='fuzzy'||confidence==='hard')return 1;
 if(confidence==='remember')return 2;
 if(confidence==='familiar'||confidence==='transfer'||confidence==='forgot'||confidence==='clear')return 3;
 return 0;
}
// 旧版记忆曲线仍用 clear/hard/forgot 类名配色，课程条目才用四级 level 类。
function tagClass(confidence:string){
 return ['clear','hard','forgot'].includes(confidence)?confidence:'level-'+levelOfConfidence(confidence);
}
// 课程条目按后端状态显示四级文案；没自评事件时区分「未学」与「已看过、未自评」。
function courseState(h:any){
 const tags=Array.isArray(h?.tags)?h.tags:[];
 const raw=String(h?.plan||'').split('·')[0].trim();
 if(raw==='learning'){
  const latest=tags.length?String(tags[tags.length-1]?.confidence||''):'';
  if(!latest||!CONFIDENCE[latest])return{level:0,label:'已看过、未自评'};
  return{level:levelOfConfidence(latest),label:CONFIDENCE[latest]};
 }
 if(raw&&LEVEL[raw])return LEVEL[raw];
 const latest=tags.length?String(tags[tags.length-1]?.confidence||''):'';
 if(latest&&CONFIDENCE[latest])return{level:levelOfConfidence(latest),label:CONFIDENCE[latest]};
 return{level:0,label:'未学'};
}
function daysUntil(due:string){
 const date=/^(\d{4})-(\d{2})-(\d{2})/.exec(due);
 if(!date)return 0;
 const now=new Date();
 const today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
 return Math.round((Date.UTC(Number(date[1]),Number(date[2])-1,Number(date[3]))-today)/86400000);
}
// 课程条目按 due_day 的“天”安排，不再展示「第 0 阶」这种零基编号。
function courseReview(h:any){
 const tags=Array.isArray(h?.tags)?h.tags:[];
 if(!tags.length)return{level:0,label:'尚未进入复习'};
 if(!h?.due_at)return{level:2,label:'已进入复习'};
 const days=daysUntil(String(h.due_at));
 if(days>0)return{level:2,label:`下次复习：${days} 天后`};
 if(days===0)return{level:2,label:'下次复习：今天'};
 return{level:1,label:'已到期：今天复习'};
}
// due_day 只是日期，不是具体时刻；直接按日期显示，避免被解析成 08:00:00。
function dueTitle(due?:string){
 if(!due)return undefined;
 const date=/^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
 if(date)return`到期日：${date[1]}/${Number(date[2])}/${Number(date[3])}（按天安排，非具体时刻）`;
 return`到期时间：${new Date(due).toLocaleString()}`;
}
export function RecentHistory({id,revision,groupId,courseMode=false}:{id:string;revision?:string;groupId?:string;courseMode?:boolean}){
 const [history,setHistory]=useState<any>(null),[status,setStatus]=useState('正在读取…');
 useEffect(()=>{let active=true;setHistory(null);setStatus('正在读取…');learningFetch(courseMode?'/api/user-courses/history/'+encodeURIComponent(id):'/api/memory-history/'+encodeURIComponent(id)+(groupId?'?group_id='+encodeURIComponent(groupId):'')).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{if(active){setHistory(data);setStatus('');}}).catch(()=>{if(active)setStatus('记忆历史读取失败');});return()=>{active=false;};},[id,revision,groupId,courseMode]);
 const date=(s:string)=>new Date(s).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric'});
 const tags=Array.isArray(history?.tags)?history.tags:[];
 const statusTag=history&&courseMode?courseState(history):null;
 const reviewTag=history&&courseMode?courseReview(history):null;
 return <section className="recent-history"><div className="memo-section-title">记忆历史</div>{status?<p role="status">{status}</p>:history&&<div className="memory-summary"><p>{history.first&&history.last?`${date(history.first)} → ${date(history.last)} | 练习 ${history.count} 次`:'还没有完成的练习记录'}</p><div className="memory-tags">{tags.map((tag:any,index:number)=><span key={index} className={'memory-tag '+tagClass(tag.confidence)} title={'最近一次自评：'+new Date(tag.time).toLocaleString()}>{'D'+tag.day+' @'+(CONFIDENCE[tag.confidence]||tag.confidence)}</span>)}{courseMode?<>{statusTag&&<span className={'memory-tag level-'+statusTag.level}>{statusTag.label}</span>}{reviewTag&&<span className={'memory-tag plan level-'+reviewTag.level} title={dueTitle(history.due_at)}>{reviewTag.label}</span>}</>:<span className="memory-tag plan" title={(history.group_due_at||history.due_at)?dueTitle(history.group_due_at||history.due_at):undefined}>{history.group_plan||history.plan}</span>}</div>{history.transfer_pending&&<small>迁移待验证：有合适的已学材料后继续。</small>}{!history.group_plan&&history.schedule_note&&<small>{history.schedule_note}</small>}<small>D 按首次练习起的自然日编号 · 展示最近三个学习日的最后反馈</small></div>}</section>;
}
