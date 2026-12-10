import {learningFetch} from './testMode';
import {useEffect,useRef,useState} from 'react';
// 复习节奏：默认值必须与写死时的行为一致（2–4 题 / 1 天 / 2,5,10,30,90,120 / 10,30,60,90,120 / 1 天）。
const FIELDS=[
 {key:'fuzzy-repeat-min',default:2,kind:'int',low:0,high:60},
 {key:'fuzzy-repeat-max',default:4,kind:'int',low:0,high:60},
 {key:'fuzzy-review-days',default:1,kind:'int',low:1,high:60},
 {key:'relearn-review-days',default:1,kind:'int',low:1,high:60},
 {key:'review-gaps-remember',default:'2,5,10,30,90,120',kind:'gaps'},
 {key:'review-gaps-transfer',default:'10,30,60,90,120',kind:'gaps'},
 {key:'rotation-window',default:12,kind:'int',low:0,high:100},
 {key:'same-day-exit-remember',default:2,kind:'int',low:1,high:3},
 {key:'same-day-exit-fuzzy',default:10,kind:'int',low:1,high:10},
 {key:'same-day-exit-familiar',default:1,kind:'int',low:1,high:3},
] as const;
type Field=typeof FIELDS[number];
const DEFAULTS=Object.fromEntries(FIELDS.map(f=>[f.key,f.default])) as Record<string,string|number>;
const SAVE_DELAY=700;
function checkGaps(text:string){
 const parts=text.split(',').map(part=>part.trim());
 if(parts.length<1||parts.length>12)return '需 1–12 个数';
 if(parts.some(part=>!/^\d+$/.test(part)))return '只能是逗号分隔的正整数';
 const gaps=parts.map(Number);
 if(gaps.some(gap=>gap<1||gap>3650))return '每个数需在 1–3650 天之间';
 if(gaps.some((gap,i)=>i>0&&gap<=gaps[i-1]))return '必须严格递增';
 return '';
}
function checkField(field:Field,text:string){
 if(field.kind==='gaps')return checkGaps(text);
 // 轮播窗口留空表示不限制，等同于 0。
 if(field.key==='rotation-window'&&text.trim()==='')return '';
 if(!/^\d{1,3}$/.test(text.trim()))return `需 ${field.low}–${field.high} 的整数`;
 const value=Number(text);
 return value>=field.low&&value<=field.high?'':`需 ${field.low}–${field.high} 的整数`;
}
function describe(saved:Record<string,any>){
 const window=Number(saved['rotation-window'])||0;
 return `模糊：当天隔 ${saved['fuzzy-repeat-min']}–${saved['fuzzy-repeat-max']} 题重练 · ${saved['fuzzy-review-days']} 天后复习；认识：${saved['review-gaps-remember']} 天；熟悉/迁移：${saved['review-gaps-transfer']} 天；降档后 ${saved['relearn-review-days']} 天复习；轮播窗口：${window>0?`${window} 题`:'不限制'}；当天离场：认识第 ${saved['same-day-exit-remember']} 次、模糊第 ${saved['same-day-exit-fuzzy']} 次、熟悉/迁移第 ${saved['same-day-exit-familiar']} 次。`;
}
export function ReviewRhythm(){
 const [saved,setSaved]=useState<Record<string,any>>(DEFAULTS),[draft,setDraft]=useState<Record<string,string>>(()=>Object.fromEntries(FIELDS.map(f=>[f.key,String(f.default)]))),[error,setError]=useState(''),[status,setStatus]=useState('');
 const draftRef=useRef(draft);draftRef.current=draft;
 const savedRef=useRef(saved);savedRef.current=saved;
 const timer=useRef<number|undefined>(undefined),request=useRef(0),unmounted=useRef(false);
 useEffect(()=>{unmounted.current=false;return()=>{unmounted.current=true;if(timer.current!==undefined)window.clearTimeout(timer.current);};},[]);
 useEffect(()=>{let active=true;const load=()=>learningFetch('/api/settings').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{if(!active)return;const next=Object.fromEntries(FIELDS.map(f=>[f.key,data[f.key]??f.default]));setSaved(next);const clean=FIELDS.every(f=>String(draftRef.current[f.key])===String(next[f.key]));if(clean)setDraft(old=>Object.fromEntries(FIELDS.map(f=>[f.key,String(next[f.key])])));}).catch(()=>{});void load();window.addEventListener('focus',load);return()=>{active=false;window.removeEventListener('focus',load);};},[]);
 const dirty=FIELDS.filter(f=>String(draft[f.key])!==String(saved[f.key]));
 function commit(){
  if(timer.current!==undefined){window.clearTimeout(timer.current);timer.current=undefined;}
  const problem=FIELDS.map(f=>checkField(f,draftRef.current[f.key]||'')).find(Boolean);
  if(problem){setError(problem);setStatus('');return;}
  const min=Number(draftRef.current['fuzzy-repeat-min']),max=Number(draftRef.current['fuzzy-repeat-max']);
  if(min>max){setError('当天重练的“最少”不能大于“最多”');setStatus('');return;}
  setError('');
  const body:Record<string,any>={};FIELDS.forEach(f=>{body[f.key]=f.kind==='gaps'?(draftRef.current[f.key]||'').replace(/\s+/g,'').replace(/，/g,','):Number(draftRef.current[f.key]);});
  const id=++request.current;setStatus('保存中…');
  learningFetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(async r=>{
   const data=await r.json().catch(()=>null);
   if(!r.ok)throw Error(typeof data?.detail==='string'?data.detail:`HTTP ${r.status}`);
   if(unmounted.current||id!==request.current)return;
   const next=Object.fromEntries(FIELDS.map(f=>[f.key,data[f.key]??body[f.key]]));setSaved(next);setDraft(Object.fromEntries(FIELDS.map(f=>[f.key,String(next[f.key])])));
   setStatus('复习节奏已保存，立即生效');window.dispatchEvent(new CustomEvent('settings-status',{detail:'复习节奏已更新'}));
  }).catch(e=>{if(unmounted.current||id!==request.current)return;setStatus(`未保存：${e.message}。已保留原设置。`);});
 }
 function edit(key:string,value:string){
  setDraft(old=>{const next={...old,[key]:value};draftRef.current=next;return next;});
  setError('');
  if(timer.current!==undefined)window.clearTimeout(timer.current);
  timer.current=window.setTimeout(commit,SAVE_DELAY);
 }
 function restore(){
  setDraft(Object.fromEntries(FIELDS.map(f=>[f.key,String(f.default)])));draftRef.current=Object.fromEntries(FIELDS.map(f=>[f.key,String(f.default)]));
  setError('');
  if(timer.current!==undefined)window.clearTimeout(timer.current);
  timer.current=window.setTimeout(commit,0);
 }
 // 每项一行：标签与输入同排，说明按组合并成一行，减少纵向留白。
 const number=(key:string,label:string,low=0,high=60)=> <label className="rhythm-row" key={key}><span>{label}</span><input aria-label={label} type="number" inputMode="numeric" min={low} max={high} value={draft[key]} onChange={e=>edit(key,e.target.value)}/></label>;
 const gap=(key:string,label:string,aria:string)=> <label className="rhythm-row wide" key={key}><span>{label}</span><input aria-label={aria} value={draft[key]} onChange={e=>edit(key,e.target.value)} spellCheck={false}/></label>;
 return <section className="rhythm"><h2>复习节奏</h2><p>这些间隔每道题都会现读设置，保存后立即生效，不需要重启。修改只影响之后的评分，已有到期日不会回算。</p>
  <div className="rhythm-group">{number('fuzzy-repeat-min','模糊 · 当天重练最少隔几题',0,60)}{number('fuzzy-repeat-max','模糊 · 当天重练最多隔几题',0,60)}{number('fuzzy-review-days','模糊 · 隔几天再复习',1,60)}{number('relearn-review-days','熟悉/迁移降档后隔几天',1,60)}</div>
  <small className="rhythm-note">当天重练：0 表示下一题就出现，最少/最多共同决定 2–4 题；复习天数默认 1 天。</small>
  <div className="rhythm-group">{gap('review-gaps-remember','认识 · 复习间隔（天）','认识复习间隔')}{gap('review-gaps-transfer','熟悉/迁移 · 复习间隔（天）','熟悉迁移复习间隔')}</div>
  <small className="rhythm-note">逗号分隔、严格递增；最后一段之后按最后一个值循环。</small>
  <div className="rhythm-group">{number('rotation-window','轮播窗口 · 同时循环的题量',0,100)}</div>
  <small className="rhythm-note">默认 12 题；0 或留空 = 不限制。</small>
  <div className="rhythm-group">{number('same-day-exit-remember','认识 · 当天第几次离场',1,3)}{number('same-day-exit-fuzzy','模糊 · 当天第几次离场',1,10)}{number('same-day-exit-familiar','熟悉/迁移 · 当天第几次离场',1,3)}</div>
  <small className="rhythm-note">按「当天第几次」计：认识默认第 2 次后按间隔推进；模糊默认第 10 次后离场（当天最多可练 10 次）；熟悉/迁移默认第 1 次即离场，设为 2–3 则当天还要再练。</small>
  {error&&<p className="rhythm-error" role="alert">{error}</p>}
  <div className="rhythm-actions"><button disabled={!dirty} onClick={commit}>{dirty?'保存':'已保存'}</button><button onClick={restore} disabled={FIELDS.every(f=>String(draft[f.key])===String(f.default))}>恢复默认</button></div>
  {status&&<p className="rhythm-status" role="status">{status}</p>}
  <small className="rhythm-current">当前生效：{describe(saved)}</small>
 </section>;
}
