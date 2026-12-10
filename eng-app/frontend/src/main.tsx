import {sentenceReady} from './sentenceInput';
import {AuthGate} from './AuthGate';
import {useViewport} from './useViewport';
import {requestId} from './requestId';
import {UserCoursePlan} from './UserCoursePlan';
import {Study} from './Study';
import {UserCourseProfile} from './UserCourseProfile';
import {useKeybindings,eventKey} from './keybindings';
import {Dictionary} from './Dictionary';
import {Lesson} from './Lesson';
import {learningFetch,isTestMode} from './testMode';
import React, {useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {Settings,useTheme} from './settings';
import {useLocalSpeech} from './speech';
const BASE='/api';
// Tabs are addressable: the hash is shareable and survives refresh; the same
// value is mirrored to localStorage as a fallback when no hash is present.
const PAGES=['今日学习','学习计划','我的词典','学习档案','设置'];
const PAGE_SLUGS:Record<string,string>={'今日学习':'study','学习计划':'plan','我的词典':'dictionary','学习档案':'profile','设置':'settings','规则课程':'lesson'};
const SLUG_PAGES:Record<string,string>=Object.fromEntries(Object.entries(PAGE_SLUGS).map(([name,slug])=>[slug,name]));
const STORED_PAGE='pels-page';
function pageFromHash(){const match=/^#\/([a-z-]+)$/.exec(window.location.hash);return match?SLUG_PAGES[match[1]]||'':'';}
function storedPage(){try{const value=localStorage.getItem(STORED_PAGE)||'';return PAGES.includes(value)||value==='规则课程'?value:'';}catch{return '';}}
function initialPage(){return pageFromHash()||storedPage()||'今日学习';}
async function api(path:string,data?:unknown){const r=await learningFetch(BASE+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!r.ok){const detail=await r.json().catch(()=>null);throw Error(typeof detail?.detail==='string'?detail.detail:`请求失败（${r.status}），请重试。`);}return r.json();}
function App({onLogout}:{onLogout?:()=>void}){
 useViewport();
 const actionLock=useRef(false);
 const assistedQuestions=useRef(new Set<string>());
 const extraRequest=useRef<{id:string;amount:number}|null>(null);
 // 预取缓存：只存 /user-courses/next?skip= 的只读结果，按 item_id 取用，用过即弃。
 const prefetch=useRef<Map<string,{question:any,at:number}>>(new Map());
 const prefetchToken=useRef(0);
 const summaryRevision=useRef(0);
 const latestSummary=useRef<any>(null);
 const [keys]=useKeybindings();
 const [previousItems,setPreviousItems]=useState<any[]>([]);
 const [reviewIndex,setReviewIndex]=useState<number|null>(null);
 const [checked,setChecked]=useState<any>(null);
 const [checking,setChecking]=useState(false);
 const [checkError,setCheckError]=useState('');
 const [shake,setShake]=useState(0);
 const checkLock=useRef(false);
 const latestCheckValue=useRef('');
 const checkKey=useRef('');
 const composing=useRef(false);
 const pendingWords=useRef(false);
 const [peek,setPeek]=useState(false);
 const speech=useLocalSpeech();
 const {theme,setTheme}=useTheme();
 const spokenQuestion=useRef('');
 const [page,setPage]=useState<string>(initialPage),[dashboard,setDashboard]=useState<any>(null),[q,setQ]=useState<any>(null),[answer,setAnswer]=useState(''),[confidence,setConfidence]=useState(''),[result,setResult]=useState<any>(null),[hint,setHint]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){const d=await api('/user-courses/summary');setDashboard({...d,items:[],total_content:d.total,introduced_content:d.total-(d.states?.new||0),history:[]});}
 useEffect(()=>{void (async()=>{await refresh();const question=await api('/user-courses/next');applyQuestion(question);})().catch(e=>setError(e instanceof Error?e.message:'读取课程失败'));},[]);
 // Keep the address bar, the stored fallback and the rendered tab in sync.
 const pageSynced=useRef(false);
 useEffect(()=>{
  try{localStorage.setItem(STORED_PAGE,page);}catch{/* storage may be blocked */}
  const target='#/'+(PAGE_SLUGS[page]||'study');
  if(window.location.hash===target){pageSynced.current=true;return;}
  if(pageSynced.current)window.history.pushState(null,'',target);
  else{window.history.replaceState(null,'',target);pageSynced.current=true;}
 },[page]);
 useEffect(()=>{
  const sync=()=>{const next=pageFromHash();if(next)setPage(next);};
  window.addEventListener('popstate',sync);window.addEventListener('hashchange',sync);
  return()=>{window.removeEventListener('popstate',sync);window.removeEventListener('hashchange',sync);};
 },[]);
 async function refreshSummary(){const revision=++summaryRevision.current;try{const d=await api('/user-courses/summary');if(revision!==summaryRevision.current)return;latestSummary.current=d;setDashboard((previous:any)=>({...previous, ...d,total_content:d.total,introduced_content:d.total-(d.states?.new||0)}));}catch{/* Keep typing available while summary refreshes. */}}
 const PREFETCH_TTL=120000;
 function cardKey(question:any){return question?.item_id||question?.id||null;}
 // 任何写操作后必须丢弃预取，避免把写前算出的卡片当成下一张。
 function resetPrefetch(){prefetchToken.current++;prefetch.current.clear();}
 function takeFirstPrefetched(){for(const [id,entry] of prefetch.current){if(Date.now()-entry.at>PREFETCH_TTL){prefetch.current.delete(id);continue;}prefetch.current.delete(id);return entry.question;}return null;}
 // 只读预取：在当前卡的基础上，用 skip 排除已取到的条目，往前算 2 张。
 async function prefetchAhead(question:any){
  const token=++prefetchToken.current;const first=cardKey(question);
  if(!first||question?.kind==='done')return;
  const skip=[first];
  for(let i=0;i<2;i++){
   try{
    const card=await api('/user-courses/next?skip='+skip.join(','));
    if(token!==prefetchToken.current)return;
    if(!card||card.kind==='done')break;
    const id=cardKey(card);if(!id||skip.includes(id))break;
    prefetch.current.set(id,{question:card,at:Date.now()});skip.push(id);
   }catch{return;}
  }
 }
 function applyQuestion(question:any){speech.stop();setReviewIndex(null);setChecked(null);setCheckError('');checkKey.current='';setPeek(false);const key=cardKey(question);if(key)prefetch.current.delete(key);setQ(question);setAnswer('');setResult(null);setHint(null);setConfidence('');void refreshSummary();void prefetchAhead(question);}
 // The review timeline only describes the currently loaded course: a new import
 // invalidates every stored snapshot, so drop it instead of showing old words.
 useEffect(()=>{const add=(event:Event)=>{const items=(event as CustomEvent).detail;if(!Array.isArray(items))return;setPreviousItems([]);setReviewIndex(null);setDashboard((old:any)=>old?{...old,items:[...old.items.filter((i:any)=>!items.some((n:any)=>n.id===i.id)),...items]}:old);};window.addEventListener('dictionary-imported',add);return()=>window.removeEventListener('dictionary-imported',add);},[]);
 useEffect(()=>{const reset=()=>setQ(null);window.addEventListener('focus-updated',reset);return()=>window.removeEventListener('focus-updated',reset);},[]);
 async function act(fn:()=>Promise<void>){if(actionLock.current)return;actionLock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{actionLock.current=false;setBusy(false);}}
 async function next(remember=true,allowRepeat=false,precomputed:any=null){const question=precomputed||await api('/user-courses/next');applyQuestion(question);}
 useEffect(()=>{const enter=()=>setPage('今日学习');window.addEventListener('enter-next-stage',enter);return()=>window.removeEventListener('enter-next-stage',enter);});
 function previous(){
  if(busy||checking)return;speech.stop();setPeek(false);setError('');
  // Timeline + cursor: only the index moves. Nothing is refetched, inserted or recounted.
  if(!previousItems.length){setReviewIndex(null);return;}
  if(reviewIndex===null){setReviewIndex(previousItems.length-1);return;}
  const slot=Math.min(reviewIndex,previousItems.length-1);
  setReviewIndex(slot>0?slot-1:0);
 }
 function resumeCurrent(){speech.stop();setError('');setConfidence('');setReviewIndex(null);}
 async function submitAnswer(value:string){
  if(checking||busy)return;
  if(reviewIndex!==null){
   const slot=Math.max(0,Math.min(reviewIndex,previousItems.length-1));
   const target=previousItems[slot];if(!target?.item_id)return;
   // Rewriting an earlier entry must not create a learning event or fetch a new
   // question: overwrite in place, then move the cursor one step forward.
   const advance=slot<previousItems.length-1?slot+1:null;
   setConfidence(advance===null?'':value);
   await act(async()=>{const saved=await api('/user-courses/overwrite',{item_id:target.item_id,confidence:value});resetPrefetch();setPreviousItems(items=>items.map((x,i)=>i===slot?{...x,confidence:value,last_confidence:value,status:saved.status}:x));setReviewIndex(advance);void refreshSummary();});return;}
  if(q?.kind==='learn'){
   await act(async()=>{const r=await api('/user-courses/introduce',{item_id:q.item_id});resetPrefetch();await next(false,false,r.next);});return;
  }
  if(!checked?.correct)return;
  setConfidence(value);
  // 先显示预取的下一张（只读预测），POST 返回后用服务端结果校准；失败则退回原卡。
  const before={q,answer,checked,result,hint,confidence};
  const predicted=takeFirstPrefetched();
  if(predicted)applyQuestion(predicted);
  await act(async()=>{
   try{
    const saved=await api('/user-courses/answer',{item_id:before.q.item_id||before.q.question_id,answer:before.answer,confidence:value});
    setPreviousItems(items=>[...items,{...before.q,confidence:value,last_confidence:value,status:saved.status}]);
    const nextCard=saved.next||{kind:'done',reason:'course-queue-complete',message:'今日内容已完成。'};
    resetPrefetch();
    if(!predicted||cardKey(nextCard)!==cardKey(predicted))applyQuestion(nextCard);
    else{void prefetchAhead(nextCard);void refreshSummary();}
   }catch(e){
    if(predicted){setQ(before.q);setAnswer(before.answer);setChecked(before.checked);setResult(before.result);setHint(before.hint);setConfidence(before.confidence);}
    throw e;
   }
  });
 } async function extendDaily(amount:number){
  if(busy||checking)return;
  await act(async()=>{
   if(!extraRequest.current||extraRequest.current.amount!==amount)extraRequest.current={id:requestId(),amount};
   await api('/daily-extra',extraRequest.current);
   resetPrefetch();await next();extraRequest.current=null;
  });
 }
 async function startChallenge(){
  if(!q?.id||reviewIndex!==null)return;
  await act(async()=>{const question=await api('/challenge/'+q.id,{});speech.stop();setQ(question);setAnswer('');setChecked(null);setHint(null);setResult(null);setPeek(false);checkKey.current='';void refreshSummary();});
 }
 async function skipForTest(){
  if(!isTestMode()||!q?.question_id||reviewIndex!==null)return;
  await act(async()=>{await api('/test/skip-question/'+q.question_id,{});await next();});
 }
 async function continueLearning(){await act(async()=>{if(q?.kind!=='learn'){await next();return;}const r=await api('/user-courses/introduce',{item_id:q.item_id});resetPrefetch();await next(false,false,r.next);});}
 async function revealAnswer(){
  if(q?.kind!=='recall'||result||hint)return;
  await act(async()=>{const revealed=await api('/user-courses/reveal/'+q.question_id);setHint(revealed);});
 }
 function pronounce(){
  const active=reviewIndex===null?q:previousItems[reviewIndex];
  if(!active)return;
  const text=checked?.answer||active.answer||dashboard?.items.find((i:any)=>i.id===active.id)?.answer||'';
  if(!text){setError('当前题目的发音内容尚未加载，请重新连接后重试。');return;}
  // Keep playback inside the original tap, rather than after a network await.
  if(reviewIndex===null&&active.kind==='recall'&&!checked?.correct&&active.question_id){assistedQuestions.current.add(active.question_id);void api('/user-courses/reveal/'+active.question_id).catch(e=>setError(e instanceof Error?e.message:'提示记录保存失败，请重试。'));}
  speech.speak(text);
 }

 useEffect(()=>{
  let controlOnly=false;
  function keydown(e:KeyboardEvent){
   if(page!=='今日学习'||e.isComposing)return;
   const activeItem=reviewIndex===null?q:previousItems[reviewIndex];
   const writing=reviewIndex===null&&!checked?.correct;
   const key=eventKey(e);
   if(e.target instanceof Element&&e.target.closest('select'))return;
   if(key==='Escape'){
    // Esc is the keyboard twin of "返回上一个": move the cursor back, never jump
    // forward and never leave the timeline at the oldest entry.
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat&&!busy&&!checking)previous();
    return;
   }
   if(key===keys.peek){
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat&&!busy&&writing){setPeek(true);const target=activeItem?.question_id;if(target){assistedQuestions.current.add(target);void api('/user-courses/reveal/'+target).catch(e=>setError(e instanceof Error?e.message:'提示记录保存失败，请重试。'));}}
    return;
   }
   if(key==='Enter'||key===keys.audio){
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat&&!busy&&!checking)pronounce();
    return;
   }
   if(key===keys.familiar&&!q?.item_id){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat&&!busy&&reviewIndex===null)void startChallenge();return;}
   const typing=e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement;
   if(e.code==='Space'&&!typing){
    // 空格是「看好了，开始练习」的键盘入口；只作用于释义卡，回看态与输入框内不拦截。
    if(reviewIndex===null&&q?.kind==='learn'){
     e.preventDefault();e.stopImmediatePropagation();
     if(!e.repeat&&!busy&&!checking)void submitAnswer('remember');
    }
    return;
   }
   if(e.repeat||busy||e.ctrlKey||e.altKey||e.metaKey)return;
   // 释义卡只认空格，不再响应 1/2/3。
   if(q?.kind==='learn')return;
   if(!writing){
    const values:Record<string,string>={[keys.clear]:(activeItem?.course_kind==='word'?'familiar':'transfer'),[keys.hard]:'remember',[keys.forgot]:'fuzzy'};
    if(values[key]){e.preventDefault();e.stopImmediatePropagation();void submitAnswer(values[key]);}
   }
  }
  function keyup(e:KeyboardEvent){if(e.key===keys.peek||eventKey(e)===keys.peek)setPeek(false);}
  function blur(){controlOnly=false;setPeek(false);}
  window.addEventListener('keydown',keydown,true);window.addEventListener('keyup',keyup,true);window.addEventListener('blur',blur);
  return()=>{window.removeEventListener('keydown',keydown,true);window.removeEventListener('keyup',keyup,true);window.removeEventListener('blur',blur);};
 });
 useEffect(()=>{
  speech.stop();
  if(page==='今日学习')return;
  const text=q?.kind==='learn'?q.answer:hint?.answer;
  const token=`${q?.id}:${result?'result':hint?'hint':'learn'}`;
  if(text&&speech.auto&&speech.ready&&spokenQuestion.current!==token){spokenQuestion.current=token;speech.speak(text);}
 },[q?.id,q?.kind,page,!!result,!!hint,speech.auto,speech.ready]);
 async function checkInput(value:string,force=false){
  latestCheckValue.current=value;
  if(checkLock.current||result||checked?.correct||composing.current)return;
  const active=reviewIndex===null?q:previousItems[reviewIndex];
  const limit=active?.answer_length??dashboard?.items.find((i:any)=>i.id===active?.id)?.answer.length;
  const expected=dashboard?.items.find((i:any)=>i.id===active?.id)?.answer||'';
  const shapes=active?.answer_shapes||[expected.trim().replace(/[.!?。！？]+$/,'').split(/\s+/).map((w:string)=>w.length)];
  if(!value.trim()||(!force&&((shapes[0]?.length>1)?!sentenceReady(value,shapes):(!limit||value.trim().replace(/[.!?。！？]+$/,'').trim().length<limit))))return;
  const key=active.question_id+':'+value;
  if(checkKey.current===key)return;
  checkKey.current=key;checkLock.current=true;setChecking(true);setCheckError('');
  try{const r=await api('/user-courses/check',{question_id:active.question_id,answer:value});if(latestCheckValue.current!==value)return;checkKey.current=key;setChecked(r);if(!r.correct)setShake(v=>v+1);else if(speech.auto)speech.speak(r.answer);}
  catch{checkKey.current='';setCheckError('检查失败，点击重试，答案尚未判定。');}
  finally{checkLock.current=false;setChecking(false);if(latestCheckValue.current!==value&&!pendingWords.current)void checkInput(latestCheckValue.current);}
 }
 const total=dashboard?.total_content??dashboard?.total??dashboard?.items.length??0;
 const introduced=dashboard?.introduced_content??(total-(dashboard?.states?.new||0));
 // One clamped cursor drives the rendered entry, the "回看 x/y" label and the
 // overwrite target, so they can never point at different entries.
 const reviewCursor=reviewIndex===null?null:Math.max(0,Math.min(reviewIndex,previousItems.length-1));
 const reviewing=reviewCursor!==null;
 const current=reviewing?previousItems[reviewCursor as number]:q;
 const shown=reviewing?{...current,kind:'learn'}:q;
 // Timeline length includes the live question; the cursor index maps 1-based for display.
 const reviewTotal=previousItems.length+(q&&q.kind!=='done'?1:0);
 const reviewPosition=reviewCursor===null?reviewTotal:Math.min(reviewCursor+1,reviewTotal);
 return <div className={page==='今日学习'?'shell study-mode':'shell'}><nav className="mobile-pages" aria-label="页面导航">{['今日学习','学习计划','我的词典','学习档案','设置'].map(p=><button key={p} aria-current={page===p?'page':undefined} onClick={()=>setPage(p)}>{p}</button>)}</nav><aside><div className="brand">循序<span>ENGLISH LEARNING</span></div><div className="label">个人学习空间</div>{['今日学习','学习计划','我的词典','学习档案','设置'].map(p=><button key={p} className={page===p?'nav active':'nav'} onClick={()=>setPage(p)}>{p}<span>›</span></button>)}{onLogout&&<button className="nav logout" onClick={onLogout}>退出登录</button>}<div className="aside-bottom"><i/> 学习进度 · 自动保存<small>按你的课程顺序与自评复习。</small></div></aside><main>{isTestMode()&&<div className="test-mode-banner">独立测试模式 · 使用测试数据库 · 可在设置中模拟日期或退出</div>}<header><div><h1>{page}</h1></div><span className="badge">自定课程</span></header>{error&&<div role="alert" className="error">{error}<button onClick={()=>act(refresh)}>重新连接</button></div>}
 {page==='今日学习'?<Study key={reviewing?'review-'+reviewCursor:'live'} resumePractice={continueLearning} extendDaily={async()=>{}} peekStart={()=>setPeek(true)} peekEnd={()=>setPeek(false)} speechMessage={speech.message} reviewDone={dashboard?.review_done??0} newDone={dashboard?.new_done??0} reviewPending={dashboard?.review_remaining??0} newPending={dashboard?.new_pending??0} keys={keys} canChallenge={false} canSkip={false} previousDisabled={reviewCursor===0} canPrevious={previousItems.length>0} resume={resumeCurrent} reviewPosition={reviewPosition} reviewTotal={reviewTotal} selectedFeedback={reviewing?(previousItems[reviewCursor as number]?.last_confidence||''):confidence} reviewing={reviewing} peek={peek} q={shown} current={current} introduced={introduced} total={total} crossDayDue={dashboard?.due||0} sameDayPractice={0} todayCount={dashboard?.today_done||0} answer={answer} checked={reviewing?null:checked} hint={reviewing?null:hint} result={reviewing?null:result} busy={busy} checking={checking} checkError={checkError} shake={shake} speak={speech.speak} pronounce={pronounce} reveal={revealAnswer} submit={submitAnswer} next={()=>void act(()=>next())} back={previous} navigate={setPage} retry={()=>void checkInput(answer,true)} compositionStart={()=>{composing.current=true;}} compositionEnd={(e:any)=>{composing.current=false;void checkInput(e.currentTarget.value,true);}} change={(e:any)=>{const value=e.target.value;latestCheckValue.current=value;pendingWords.current=Boolean(e.skipCheck);setAnswer(value);setChecked(null);checkKey.current='';if(!e.skipCheck)void checkInput(value);}}/>:page==='学习计划'?<UserCoursePlan start={()=>setPage('今日学习')}/>:page==='我的词典'?<Dictionary speak={speech.speak}/>:page==='规则课程'?<Lesson speak={speech.speak}/>:page==='设置'?<Settings onLogout={onLogout} theme={theme} setTheme={setTheme} speech={speech.controls} back={()=>setPage('今日学习')}/>:<UserCourseProfile/>}
 </main></div>;
}
createRoot(document.getElementById('root')!).render(<AuthGate>{logout=><App onLogout={logout}/>}</AuthGate>);
