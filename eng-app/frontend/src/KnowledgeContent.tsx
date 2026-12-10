import {useEffect,useState} from 'react';
import {learningFetch} from './testMode';
import {MeaningLines} from './MeaningLines';
const labels:Record<string,string>={word:'单词',collocation:'固定搭配',phrase:'短语',sentence:'句子',rule:'规则',grammar:'语法'};
const extensionTranslation=(e:any)=>e.zh||(/^相关(?:表达|用法)/.test(e.note||'')?'':(e.note||'').replace(/^对应中文[：:]\s*/,''));
export function KnowledgeContent({id,speak,study=false,onLoaded,initial,loading=false}:{id:string;speak:(s:string)=>void;study?:boolean;onLoaded?:(data:any)=>void;initial?:any;loading?:boolean}){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[revision,retry]=useState(0);
 useEffect(()=>{if(initial?.id===id&&initial?.details){setData(initial);onLoaded?.(initial);return;}if(loading)return;const controller=new AbortController();setError('');learningFetch('/api/knowledge/'+encodeURIComponent(id),{signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('内容读取失败');return r.json();}).then(data=>{if(!controller.signal.aborted){setData(data);onLoaded?.(data);}}).catch(e=>{if(e.name!=='AbortError')setError('内容读取失败，请重试。');});return()=>controller.abort();},[id,revision,onLoaded,initial,loading]);
 if(error)return <div className="knowledge-content"><button onClick={()=>retry(v=>v+1)}>{error}</button></div>;
 // /next (and the inlined rehearsed next) already carries the full knowledge
 // payload; render it immediately while the visible-explanation fetch runs in
 // the background. It is itself a write transaction, so during scheduler
 // rehearsals it can take a moment without delaying the card.
 const current=data?.id===id?data:(initial?.id===id?initial:null);
 if(!current)return <p className="knowledge-loading" role="status">正在读取知识说明…</p>;
 const d=current.details||{};
 return <article className="knowledge-content" aria-label="知识说明">
  {!study&&<div className="knowledge-meta"><span className="content-kind">{labels[d.entry_type]||'知识点'}</span>{d.ipa_us&&<button className="phonetic-link" aria-label={'朗读 '+current.answer} onClick={()=>speak(d.speech_text||current.answer)}>US {d.ipa_us}</button>}{d.ipa_uk&&d.ipa_uk!==d.ipa_us&&<span className="phonetic-link">UK {d.ipa_uk}</span>}<button aria-label="朗读当前内容" onClick={()=>speak(d.speech_text||current.answer)}>▶ 发音</button></div>}
  {!study&&<MeaningLines meaning={current.prompt} pos={d.pos} type={d.entry_type}/>}
  {!study&&(d.syllables||d.stress!==null&&d.stress!==undefined)&&<p className="pronunciation-note">{[d.syllables&&`音节：${d.syllables}`,d.stress!==null&&d.stress!==undefined&&`重音：第${d.stress}个音节`].filter(Boolean).join(' · ')}</p>}
  {!study&&!d.ipa_us&&d.pronunciation_parts?.length>0&&<p className="pronunciation-note">核心词读音：{d.pronunciation_parts.map((p:any)=><span key={p.en}>{p.en} <button className="phonetic-link" aria-label={'朗读 '+p.en} onClick={()=>speak(p.en)}>{p.ipa}</button> · {p.syllables}（{p.stress}） </span>)}</p>}
  {d.title&&<p className="knowledge-inline-field"><strong>规则名称：</strong>{d.title}</p>}
  {d.use_when&&<p className="knowledge-inline-field"><strong>什么时候用：</strong>{d.use_when}</p>}
  {(d.structure||d.usage||current.explanation||d.sentence_parts?.length>0||d.knowledge_points?.length>0)&&<section className="structure-usage">{d.structure&&<p className="knowledge-inline-field"><strong>{d.entry_type==='word'?'核心用法':'结构与用法'}：</strong><span className="structure-pattern">{d.structure}</span></p>}{(d.usage||current.explanation)&&<p>{d.usage||current.explanation}</p>}{d.sentence_parts?.length>0&&<div className="sentence-parts" aria-label="拆开看">{d.sentence_parts.map((p:any)=><span key={p.en}><b>{p.en}</b><small>{p.zh}</small></span>)}</div>}{d.knowledge_points?.filter((x:string)=>x!==d.usage).map((x:string,i:number)=><p key={i}>{x}</p>)}</section>}
  {d.required_material?.length>0&&<p className="knowledge-inline-field"><strong>讲解要点：</strong>{d.required_material.join('；')}</p>}
  {d.mnemonic&&<p className="knowledge-inline-field"><strong>记忆联想：</strong>{d.mnemonic}</p>}
  {d.note&&<p className="knowledge-inline-field"><strong>学习提示：</strong>{d.note}</p>}
  {d.examples?.length>0&&<section><h3>例句</h3>{d.examples.map((e:any,i:number)=><div className="content-example" key={i}><div><p>{e.en}</p>{e.zh&&<small>{e.zh}</small>}{e.source_url&&<small className="example-credit"><a href={e.source_url} target="_blank" rel="noreferrer">原句与作者</a>{e.translation_url&&<> · <a href={e.translation_url} target="_blank" rel="noreferrer">译文与作者</a></>} · {e.license||'参考语料'}</small>}</div>{!study&&<button aria-label="朗读例句" onClick={()=>speak(e.en)}>♪</button>}</div>)}</section>}
  {d.variations?.length>0&&<section className="usage-variations"><h3>组合示例</h3>{d.variations.map((v:any)=><p key={v.en}><b>{v.en}</b> · {v.zh}</p>)}</section>}
  {d.common_errors?.length>0&&<section className="common-errors"><p className="knowledge-inline-field"><strong>容易出错：</strong>{d.common_errors.join('；')}</p></section>}
  {(d.forms?.length>0||d.roots||d.root_note||d.extensions?.length>0)&&<details key={id} className="knowledge-more" open><summary>词形、词源与搭配</summary>{d.forms?.length>0&&<p className="knowledge-inline-field"><strong>词形变化：</strong>{d.forms.join(' · ')}</p>}{d.roots&&<p className="knowledge-inline-field"><strong>词源／构词：</strong>{d.roots}</p>}{d.extensions?.length>0&&<><h3>{d.entry_type==='word'?'常用搭配':'延伸表达'}</h3>{d.extensions.map((e:any)=><p key={e.en}><b>{e.en}</b>{extensionTranslation(e)&&<> · {extensionTranslation(e)}</>}</p>)}</>}</details>}
 </article>;
}
