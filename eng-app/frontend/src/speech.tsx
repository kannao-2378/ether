import {apiUrl} from './apiBase';
import {useSharedSetting} from './sharedSetting';
import {useEffect,useState,useRef} from 'react';

export function useLocalSpeech(){
 const iosMedia=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
 const supported=typeof window!=='undefined'&&'speechSynthesis' in window;
 const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]);
 const [message,setMessage]=useState('');
 const [auto,setAuto]=useSharedSetting('speech-auto',true);
 const [rate,setRate]=useSharedSetting('speech-rate',0.85);
 const [selected,setSelected]=useSharedSetting('speech-voice','');
 const [speaking,setSpeaking]=useState(false);
 const [source,setSource]=useSharedSetting('speech-source','oxford');
 const audio=useRef<HTMLAudioElement|null>(null),sequence=useRef(0),utteranceRef=useRef<SpeechSynthesisUtterance|null>(null);
 useEffect(()=>()=>{sequence.current++;audio.current?.pause();},[]);
 const preferredFemale=voices.find(v=>/\b(Zira|Jenny|Aria|Ava|Emma|Michelle|Ana|Susan|Samantha)\b/i.test(v.name));
 const voice=voices.find(v=>v.voiceURI===selected)||preferredFemale||voices[0];
 // Phrases must never fall back to the server robot voice by accident: take a real en-US device voice first.
 function pickVoice(){
  const live=window.speechSynthesis.getVoices();
  const us=live.filter(v=>/^en[-_]US$/i.test(v.lang||''));
  const english=us.length?us:live.filter(v=>/^en([-_]|$)/i.test(v.lang||''));
  return english.find(v=>v.voiceURI===selected)||english.find(v=>/\b(Aria|Zira|Jenny|Samantha|Ava|Emma|David|Alex|Michelle)\b/i.test(v.name))||english[0]||null;
 }
 useEffect(()=>{
  if(!supported)return;
  const load=()=>setVoices(window.speechSynthesis.getVoices().filter(v=>/^en[-_]US$/i.test(v.lang)));
  load();window.speechSynthesis.addEventListener('voiceschanged',load);
  return()=>{window.speechSynthesis.removeEventListener('voiceschanged',load);window.speechSynthesis.cancel();};
 },[]);
 function stop(){sequence.current++;if(audio.current){audio.current.pause();audio.current.onerror=null;audio.current.removeAttribute('src');audio.current.load();audio.current=null;}if(supported)window.speechSynthesis.cancel();setSpeaking(false);}
 // Device speech is the primary path for phrases and sentences; fallback runs only when it is unusable.
 function speakWithSynth(text:string,fallback?:()=>void){
  if(!supported){setMessage('此浏览器不支持本机朗读，已改用离线录音。');fallback?.();return;}
  const synth=window.speechSynthesis;
  const live=synth.getVoices();
  if(live.length&&!live.some(v=>/^en([-_]|$)/i.test(v.lang||''))){setMessage('未发现本机英语声音，已改用离线录音。');fallback?.();return;}
  // Cancel whatever is still talking so double taps cannot stack two readings.
  try{synth.cancel();}catch{/* Older browsers throw before the first user gesture. */}
  const utterance=new SpeechSynthesisUtterance(text);
  utteranceRef.current=utterance;
  const chosen=pickVoice();
  if(chosen)utterance.voice=chosen;
  utterance.lang=chosen?.lang||'en-US';utterance.rate=rate;
  const token=sequence.current;
  let started=false,settled=false,timeoutId=0;
  const giveUp=(status:string)=>{
   if(settled)return;settled=true;window.clearTimeout(timeoutId);
   if(sequence.current!==token)return;
   try{synth.cancel();}catch{/* Nothing queued. */}
   setSpeaking(false);setMessage(status);
   if(fallback)fallback();else setMessage(status+'可以继续答题，不影响学习。');
  };
  timeoutId=window.setTimeout(()=>{if(!started)giveUp('本机朗读没有启动，已改用离线录音。');},4000);
  utterance.onstart=()=>{if(settled)return;started=true;window.clearTimeout(timeoutId);if(sequence.current!==token)return;setSpeaking(true);setMessage('');};
  utterance.onend=()=>{window.clearTimeout(timeoutId);if(settled||sequence.current!==token)return;settled=true;setSpeaking(false);setMessage('');utteranceRef.current=null;};
  utterance.onerror=e=>{window.clearTimeout(timeoutId);if(sequence.current!==token)return;if(e.error==='interrupted'||e.error==='canceled'){if(!settled){settled=true;setSpeaking(false);}return;}giveUp('设备朗读失败（'+e.error+'），已改用离线录音。');};
  synth.resume();
  synth.speak(utterance);
 }
 // Try each recording URL in order; when all fail, hand over to local speech.
 function playAudio(urls:string[],token:number,onFail:()=>void){
  const url=urls.shift();
  if(!url||sequence.current!==token){if(url)return;onFail();return;}
  const player=new Audio(url);audio.current=player;player.playbackRate=rate;
  let settled=false;
  const fail=()=>{if(settled)return;settled=true;player.onplaying=null;player.onended=null;player.onerror=null;player.pause();if(audio.current===player)audio.current=null;if(sequence.current!==token)return;playAudio(urls,token,onFail);};
  player.onplaying=()=>{if(sequence.current===token){setSpeaking(true);setMessage('');}};
  player.onended=()=>{if(sequence.current===token){setSpeaking(false);setMessage('');}};
  player.onerror=fail;
  void player.play().catch(e=>{if(e?.name==='AbortError')return;if(e?.name==='NotAllowedError'){settled=true;if(sequence.current===token){setSpeaking(false);setMessage('浏览器阻止了自动播放，请点击播放按钮重试发音。');}return;}fail();});
 }
 function speak(text:string){
  const trimmed=(text||'').trim();
  stop();setMessage('');
  if(!trimmed)return;
  try{const session=(navigator as any).audioSession;if(session)session.type='playback';}catch{/* Optional iOS API; normal playback still works without it. */}
  const singleWord=/^[a-z]+(?:[-'][a-z]+)*$/i.test(trimmed);
  if(singleWord&&source==='oxford'){
   const token=sequence.current;
   const urls=[apiUrl('/api/pronunciation/oxford-us?word='+encodeURIComponent(trimmed)),apiUrl('/api/pronunciation/device-us?text_value='+encodeURIComponent(trimmed))];
   playAudio(urls,token,()=>{
    if(sequence.current!==token)return;
    setSpeaking(false);
    if(supported){setMessage('录音服务暂不可用，已改用设备朗读。');speakWithSynth(trimmed);}
    else setMessage('发音加载失败：录音服务与本机朗读都不可用。可以继续答题，不影响学习。');
   });
   return;
  }
  // Phrases and whole sentences stay on the device voice; the server recording is the last resort.
  const token=sequence.current;
  speakWithSynth(trimmed,()=>{
   if(sequence.current!==token)return;
   playAudio([apiUrl('/api/pronunciation/device-us?text_value='+encodeURIComponent(trimmed))],token,()=>{
    if(sequence.current!==token)return;
    setSpeaking(false);setMessage('发音加载失败：本机朗读与离线录音都不可用。可以继续答题，不影响学习。');
   });
  });
 }
 const controls=<div className="speech-settings"><select aria-label="朗读音源" value={source} onChange={e=>{stop();setMessage('');setSource(e.target.value);}}><option value="oxford">牛津美式（单词原声）</option><option value="windows">设备美式合成语音</option></select>{!iosMedia&&<><span>本机美式朗读</span><select aria-label="美式声音" value={voice?.voiceURI||''} onChange={e=>{stop();setSelected(e.target.value);localStorage.setItem('speech-voice',e.target.value);}}><option value="" disabled>{voices.length?'选择声音':'未发现本机美式声音'}</option>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}</select></>}<select aria-label="朗读语速" value={rate} onChange={e=>{setRate(Number(e.target.value));localStorage.setItem('speech-rate',e.target.value);}}>{[0.7,0.85,1].map(r=><option key={r} value={r}>{r}× 语速</option>)}</select><button type="button" aria-pressed={auto} onClick={()=>{setAuto(!auto);localStorage.setItem('speech-auto',auto?'off':'on');}}>自动朗读：{auto?'开':'关'}</button>{speaking&&<button type="button" onClick={stop}>停止</button>}{(message||source==='windows'&&(!supported||!voices.length))&&<small role="status">{!supported?'此浏览器不支持本机朗读，将使用离线录音。':message||'未发现本机美式声音，请安装英语（美国）语音包并重启浏览器；也可使用离线录音。'}</small>}</div>;
 return {speak,stop,auto,ready:source==='oxford'||supported,controls,message};
}
