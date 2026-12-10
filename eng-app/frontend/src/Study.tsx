import {learningFetch} from './testMode';
import {KnowledgeContent} from './KnowledgeContent';
import {MeaningLines} from './MeaningLines';
import {RecentHistory} from './RecentHistory';
import {useEffect,useLayoutEffect,useRef,useState,useCallback} from 'react';
import {WordSpelling} from './WordSpelling';
import {isMobileLayout,hasDesktopInput} from './useViewport';

// 标题按原始字号排版，允许折成两行；只有超过两行才二分缩小字号，最小 13px，仍放不下就截断。
function FittedHeading({text,className}:{text:string;className?:string}){
 const ref=useRef<HTMLHeadingElement|null>(null);
 const maxRef=useRef(0);
 const [size,setSize]=useState(0);
 const fit=useCallback(()=>{
  const el=ref.current;if(!el)return;
  if(!maxRef.current)maxRef.current=parseFloat(getComputedStyle(el).fontSize)||36;
  const max=Math.max(20,Math.round(maxRef.current)),min=13;
  // Range 的行盒数量与容器裁剪无关，能如实反映折成了几行。
  const lineCount=()=>{const range=document.createRange();range.selectNodeContents(el);const tops=new Set<number>();for(const rect of Array.from(range.getClientRects()))tops.add(Math.round(rect.top));return Math.max(1,tops.size);};
  const prev=el.style.fontSize;
  el.style.fontSize=max+'px';
  let fitted=max;
  if(lineCount()>2){
   let lo=min,hi=max;
   while(hi-lo>1){const mid=Math.floor((lo+hi)/2);el.style.fontSize=mid+'px';if(lineCount()<=2)lo=mid;else hi=mid;}
   fitted=lo;
  }
  el.style.fontSize=prev;
  setSize(fitted);
 },[]);
 useLayoutEffect(()=>{fit();},[fit,text]);
 useEffect(()=>{
  const run=()=>fit();
  window.addEventListener('resize',run);window.addEventListener('orientationchange',run);
  const timer=window.setTimeout(run,150);
  return()=>{window.removeEventListener('resize',run);window.removeEventListener('orientationchange',run);window.clearTimeout(timer);};
 },[fit]);
 return <h2 ref={ref} className={className} style={size?{fontSize:size+'px'}:undefined}>{text}</h2>;
}

export function Study(p:any){
 const input=useRef<HTMLInputElement|null>(null);
 const peekHadFocus=useRef(false);
 const lastAudioTouch=useRef(0);
 const preserveInput=(e:any)=>{e.preventDefault();};
 const keyboardWasOpen=useRef(false),lastKeyboardTouch=useRef(0);
 const [inputFocused,setInputFocused]=useState(false);
 const [metadata,setMetadata]=useState<any>(null);
 const [metadataLoading,setMetadataLoading]=useState(false);
 const [rest,setRest]=useState(false);
 useEffect(()=>{if(p.q?.kind!=='done')setRest(false);},[p.q?.kind]);

 const q=p.q;
 const revealed=q?.kind==='learn'||p.checked?.correct||p.hint||p.result;
 const item=p.current;
 useEffect(()=>{if(hasDesktopInput()&&q?.kind==='recall'&&!revealed&&!p.busy)input.current?.focus({preventScroll:true});setInputFocused(Boolean(input.current&&document.activeElement===input.current));},[q?.question_id,q?.kind,!!revealed,p.busy]);
 useEffect(()=>{
  if(!q?.id)return;
  // /api/next inlines knowledge metadata; fetch only when it is missing.
  if(q.knowledge){setMetadata(q.knowledge);setMetadataLoading(false);return;}
  const controller=new AbortController();setMetadata(null);setMetadataLoading(true);
  learningFetch((q.item_id?'/api/user-courses/item/':'/api/knowledge/')+encodeURIComponent(q.id)+(q.item_id?'':'?visible=true'),{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{if(!controller.signal.aborted)setMetadata(data);}).catch(()=>{}).finally(()=>{if(!controller.signal.aborted)setMetadataLoading(false);});
  return()=>controller.abort();
 },[q?.id,Boolean(q?.knowledge)]);
 const pronunciation=metadata&&metadata.id===q?.id?metadata.details:null;
 const isSentence=item?.stage>=3||pronunciation?.entry_type==='sentence';
 const english=q?.answer||p.checked?.answer||p.hint?.answer||p.result?.expected||item?.answer||(metadata&&metadata.id===q?.id?metadata.answer:'')||'';

 const focus=()=>input.current?.focus({preventScroll:true});
 const keyboardOpen=()=>{
  if(!input.current||document.activeElement!==input.current)return false;
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  return !ios||!window.visualViewport||document.documentElement.dataset.keyboardOpen==='true'||window.innerHeight-window.visualViewport.height>160;
 };
 const toggleKeyboard=(wasOpen=keyboardOpen())=>{
  const field=input.current;if(!field)return;
  if(wasOpen)field.blur();
  else focus(); // Do not blur/refocus an already active iOS input in one gesture.
 };
 const startPeek=(e:any)=>{e.preventDefault();peekHadFocus.current=document.activeElement===input.current;e.currentTarget.setPointerCapture(e.pointerId);p.peekStart?.();};
 const endPeek=(e?:any)=>{e?.preventDefault();p.peekEnd?.();if(peekHadFocus.current&&document.hasFocus()&&input.current&&document.activeElement!==input.current)focus();};
 const hasDraft=Boolean(p.answer);


 return <div className={'memo-study'+(hasDraft?' has-draft':'')+(q?.kind==='recall'&&!revealed?' is-writing':'')}><div className="memo-toolbar">{p.reviewing?<><button className="review-back" onClick={p.back} disabled={p.previousDisabled} aria-label="返回上一个" title={p.previousDisabled?'已经是最早一条':'返回上一条（Esc）'}>‹</button><button className="review-resume" onClick={p.resume} aria-label="回到当前" title="跳到最新一条，不修改状态"><span aria-hidden="true">»</span></button><span className="review-mode-label">回看 {p.reviewPosition}/{p.reviewTotal}</span></>:<button className="review-back" onClick={p.back} disabled={!p.canPrevious} aria-label="返回上一个" title={p.canPrevious?'返回上一条内容（Esc）':'还没有可返回的上一条'}><span aria-hidden="true">‹</span></button>}<span className="study-task-counts" title={'今天：已复习 '+(p.reviewDone??0)+' 条 · 待复习 '+(p.reviewPending??0)+' 条 · 已新学 '+(p.newDone??0)+' 条 · 待新学 '+(p.newPending??0)+' 条'}><span className="study-task-group study-task-done">已复习 {p.reviewDone??0} · 已新学 {p.newDone??0}</span><span className="study-task-group study-task-pending">待复习 {p.reviewPending??0} · 待新学 {p.newPending??0}</span></span></div>
 {!q||q.kind==='done'||q.kind==='waiting'?<div className="memo-empty"><h2>{!q?'正在恢复学习…':q.kind==='waiting'?'复习排队中':rest?'今日学习结束':'今日内容已完成'}</h2><p>{!q?'正在读取课程与进度。':q.kind==='waiting'?(q.message||'还有复习在按间隔排队，稍后回来。'):rest?'进度已保存，明天继续。':q.message||'所有当前到期和新学内容都已完成。'}</p>{q?.kind==='waiting'&&<button disabled={p.busy} onClick={()=>p.navigate('学习计划')}>查看学习计划</button>}{q?.kind==='done'&&<><button disabled={p.busy} onClick={()=>p.navigate('学习计划')}>查看学习计划</button><button className="memo-rest" disabled={p.busy} onClick={()=>setRest(true)}>今天不学了</button></>}</div>:<>
 <div className="memo-heading" role="button" tabIndex={0} aria-label="播放当前内容发音" onPointerDown={e=>e.preventDefault()} onClick={p.pronounce} onKeyDown={e=>{if(e.key===' '){e.preventDefault();p.pronounce();}}}><div className="heading-stack"><FittedHeading className={revealed?'':'recall-title'} text={revealed?english:q.exercise_mode==='transfer'?'请尝试迁移练习':isSentence?'独立写出完整句子':'请回忆拼写'}/><div className="heading-pronunciation" aria-hidden={!revealed||!pronunciation}>{revealed&&pronunciation&&<>{pronunciation.ipa_us&&<span className="phonetic-link">{`US ${pronunciation.ipa_us}`}</span>}{pronunciation.syllables&&<span>{pronunciation.syllables}{pronunciation.stress!==null&&pronunciation.stress!==undefined?` · 重音：第${pronunciation.stress}个音节`:''}</span>}{!pronunciation.ipa_us&&pronunciation.pronunciation_parts?.map((part:any)=><span key={part.en}>核心词 {part.en} <span className="phonetic-link">{part.ipa}</span> · {part.syllables}（{part.stress}）</span>)}</>}</div></div></div>
 <div className="memo-meaning"><div className="memo-meaning-text"><MeaningLines meaning={q.prompt} pos={pronunciation?.pos} type={pronunciation?.entry_type}/></div></div>{!revealed&&<div className="memo-section-title memo-example-title concealed" aria-hidden="true"/>}
 {q.kind==='recall'&&!revealed&&<div className="memo-writing sentence-writing" onClick={focus}><WordSpelling key={q.question_id} question={q} inputRef={input} peek={p.peek} english={english} draft={p.answer} onDraft={(value,complete)=>p.change({target:{value},skipCheck:!complete})} onFocusChange={setInputFocused}/></div>}
 {revealed&&<div className="memo-content"><KnowledgeContent id={q.id} speak={p.speak} study initial={q.knowledge||metadata} loading={metadataLoading} onLoaded={setMetadata}/><RecentHistory id={q.id} groupId={q.group_id} revision={p.selectedFeedback} courseMode={Boolean(q.item_id)}/></div>}
 {p.checked?.correct&&p.checked?.notices?.map((line:string)=><p className="transfer-feedback" key={line}>{line}</p>)}
 {p.checked&&!p.checked.correct&&!p.reviewing&&<p className="transfer-feedback check-mismatch" role="alert">答案与标准答案不一致，请检查拼写、大小写或句末标点后重试；也可按住 Ctrl 查看答案。</p>}
 {p.speechMessage&&<p className="transfer-feedback desktop-speech-status" role="status">{p.speechMessage}</p>}
 {p.checkError&&<button className="memo-retry" onClick={p.retry}>{p.checkError}</button>}

 <div className="memo-bottom">{p.canSkip&&<button className="test-skip-button" disabled={p.busy||p.checking} onClick={p.skip}>跳过，标为会了（仅测试）</button>}{revealed?(q.kind==='learn'&&!p.reviewing?<div className="memo-ratings memo-ratings-single"><button className="remember" disabled={p.busy||p.checking} onClick={()=>p.submit('remember')}><span className="rating-label">看好了，开始练习</span><kbd className="rating-key">空格</kbd></button></div>:<div className="memo-ratings">{(q.course_kind==='word'?[['familiar','熟悉',p.keys?.clear||'1'],['remember','认识',p.keys?.hard||'2'],['fuzzy','模糊',p.keys?.forgot||'3']]:[['transfer','迁移',p.keys?.clear||'1'],['remember','认识',p.keys?.hard||'2'],['fuzzy','模糊',p.keys?.forgot||'3']]).map(([v,l,k])=><button key={v} aria-pressed={p.selectedFeedback===v} className={v+(p.selectedFeedback===v?' feedback-selected':'')} disabled={p.busy||p.checking} onClick={()=>p.submit(v)}><span className="rating-label">{l}</span><kbd className="rating-key">{k}</kbd>{p.selectedFeedback===v&&<span className="feedback-check" aria-label="上次选择">√</span>}</button>)}</div>) :<><div className="mobile-playback-status" role="status">{p.speechMessage}</div><div className="mobile-study-actions"><button aria-pressed={p.peek} type="button" disabled={p.busy||p.checking} onContextMenu={e=>e.preventDefault()} onTouchStart={preserveInput} onMouseDown={preserveInput} onPointerDown={startPeek} onPointerUp={endPeek} onTouchEnd={endPeek} onPointerCancel={endPeek} onLostPointerCapture={()=>endPeek()} onClick={e=>e.preventDefault()}>看答案</button><button type="button" aria-label="切换键盘" aria-pressed={inputFocused} onPointerDown={e=>{keyboardWasOpen.current=keyboardOpen();e.preventDefault();}} onTouchEnd={e=>{e.preventDefault();lastKeyboardTouch.current=Date.now();toggleKeyboard(keyboardWasOpen.current);}} onPointerUp={e=>{if(e.pointerType!=='touch'){e.preventDefault();toggleKeyboard(keyboardWasOpen.current);}}} onClick={e=>{if(e.detail===0&&Date.now()-lastKeyboardTouch.current>500)toggleKeyboard();}}>键盘</button><button type="button" aria-label="播放声音" disabled={p.busy} onTouchStart={preserveInput} onMouseDown={preserveInput} onPointerDown={preserveInput} onTouchEnd={e=>{e.preventDefault();lastAudioTouch.current=Date.now();p.pronounce();}} onPointerUp={e=>{e.preventDefault();if(e.pointerType!=='touch')p.pronounce();}} onClick={e=>{e.preventDefault();if(e.detail===0&&Date.now()-lastAudioTouch.current>500)p.pronounce();}}>播放</button></div><div className="memo-spelling-actions desktop-study-actions"><button disabled={p.busy||p.checking} onClick={focus}>验证拼写</button><button aria-label="播放声音" disabled={p.busy} onClick={p.pronounce}>▶ <kbd>{p.keys?.audio||'Enter'}</kbd></button></div></>}</div>
 </>}
 <nav className="memo-nav">{[['今日学习','◷','复习'],['搭配课程','▣','课程'],['学习档案','♙','我的']].map(([key,icon,label])=><button key={key} className={key==='今日学习'?'selected':''} onClick={()=>p.navigate(key)}><span>{icon}</span>{label}</button>)}</nav>
 </div>;
}
