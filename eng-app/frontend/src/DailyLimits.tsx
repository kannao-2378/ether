import {learningFetch} from './testMode';
import {useEffect,useRef,useState} from 'react';
const DEFAULTS={review:50,new:50};
const SAVE_DELAY=700;
// Only whole numbers inside the server-side range are accepted; anything else is
// reported in place instead of silently saving a different value.
function parse(text:string){const trimmed=text.trim();if(!/^\d{1,3}$/.test(trimmed))return null;const n=Number(trimmed);return n>=0&&n<=300?n:null;}
export function DailyLimits({showProgress=false}:{showProgress?:boolean}){
 const [progress,setProgress]=useState<any>(null);
 useEffect(()=>{if(!showProgress)return;let active=true;
  // Summary variant skips the expensive planning block; this badge only needs the two quota numbers.
  learningFetch('/api/daily-activity?summary=true').then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(active)setProgress(d);}).catch(()=>{});return()=>{active=false;};},[showProgress]);
 const [saved,setSaved]=useState(DEFAULTS),[draft,setDraft]=useState({review:String(DEFAULTS.review),new:String(DEFAULTS.new)}),[status,setStatus]=useState('');
 const draftRef=useRef(draft);draftRef.current=draft;
 const savedRef=useRef(saved);savedRef.current=saved;
 const timer=useRef<number|undefined>(undefined),request=useRef(0),unmounted=useRef(false);
 useEffect(()=>{unmounted.current=false;return()=>{unmounted.current=true;if(timer.current!==undefined)window.clearTimeout(timer.current);};},[]);
 // Reads the saved values; an unfinished draft is never overwritten by a refresh.
 useEffect(()=>{let active=true;const load=()=>learningFetch('/api/settings').then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!active)return;const next={review:Number(d['daily-review-limit']??DEFAULTS.review),new:Number(d['daily-new-limit']??DEFAULTS.new)};setSaved(next);const current=draftRef.current;if(parse(current.review)!==next.review||parse(current.new)!==next.new)setDraft({review:String(next.review),new:String(next.new)});}).catch(()=>{});void load();window.addEventListener('focus',load);return()=>{active=false;window.removeEventListener('focus',load);};},[]);
 function commit(){
  if(timer.current!==undefined){window.clearTimeout(timer.current);timer.current=undefined;}
  const review=parse(draftRef.current.review),fresh=parse(draftRef.current.new),appliedBefore=savedRef.current;
  if(review===null||fresh===null){setStatus('未保存：请输入 0–300 的整数。');return;}
  if(review===appliedBefore.review&&fresh===appliedBefore.new){setStatus(`已保存 · 当前生效：复习 ${appliedBefore.review} · 新学 ${appliedBefore.new}`);return;}
  const id=++request.current;setStatus('保存中…');
  learningFetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({'daily-review-limit':review,'daily-new-limit':fresh})}).then(async r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);const data=await r.json();if(unmounted.current||id!==request.current)return;const applied={review:Number(data['daily-review-limit']??review),new:Number(data['daily-new-limit']??fresh)};setSaved(applied);if(parse(draftRef.current.review)===applied.review&&parse(draftRef.current.new)===applied.new)setDraft({review:String(applied.review),new:String(applied.new)});setStatus(`已保存 · 当前生效：复习 ${applied.review} · 新学 ${applied.new}`);window.dispatchEvent(new CustomEvent('settings-status',{detail:`每日额度已更新：复习 ${applied.review} · 新学 ${applied.new}`}));}).catch(e=>{if(unmounted.current||id!==request.current)return;setStatus(`未保存：${e.message}。请重试。`);});
 }
 function edit(field:'review'|'new',value:string){
  setDraft(current=>({...current,[field]:value}));draftRef.current={...draftRef.current,[field]:value};
  if(timer.current!==undefined)window.clearTimeout(timer.current);
  timer.current=window.setTimeout(commit,SAVE_DELAY);
 }
 const pending=parse(draft.review)!==saved.review||parse(draft.new)!==saved.new;
 return <div className="daily-limits-wrap">{status&&<p className="daily-limits-status" role="status">{status}</p>}<div className="daily-limits" title="按表达组或独立单词计数；组内单词、搭配、句子和变式不重复扣名额；修改后自动保存"><span className="daily-limits-title">每日</span><label>复习 {showProgress&&<small>今日 {progress?progress.studied_review:"—"} /</small>}<input aria-label="每日复习上限" type="number" inputMode="numeric" min={0} max={300} value={draft.review} onChange={e=>edit('review',e.target.value)}/> 组／项 / 天</label><label>新学 {showProgress&&<small>今日 {progress?progress.studied_new:"—"} /</small>}<input aria-label="每日新学上限" type="number" inputMode="numeric" min={0} max={300} value={draft.new} onChange={e=>edit('new',e.target.value)}/> 组／项 / 天</label><button className="daily-limits-save" disabled={!pending} onClick={commit}>{pending?'保存':'已保存'}</button></div><small className="daily-limits-current">当前生效：复习 {saved.review} · 新学 {saved.new}</small></div>;
}
