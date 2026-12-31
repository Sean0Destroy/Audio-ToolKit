/* Runs separation jobs in stem-worker.js. The graphics chip is tried first. Any failure there stops that worker and
   runs the whole job again on the processor in a fresh one, so nothing half-done from the chip can reach the result. */
(function(root){const api=(function stemRunFactory(){
 'use strict';
 // Mirrors stems.js, which the homepage does not load. A test keeps the two in step.
 const RATE=44100,SEGMENT=343980,parts=(seconds,fast)=>{const stride=SEGMENT-Math.floor(SEGMENT/(fast?10:4));return 1+Math.max(0,Math.ceil((Math.round(seconds*RATE)-SEGMENT)/stride));};
 // What "Fastest" really saves for a recording of this length, rounded down.
 function saving(seconds){const normal=parts(seconds,false),fast=parts(seconds,true);return {normal,fast,percent:Math.floor(100*(normal-fast)/normal)};}
 // An amount of time in words, so it cannot be read as a position in a song.
 function duration(seconds){const s=Math.max(0,Math.round(seconds)),m=Math.floor(s/60);return m?m+' min'+(s%60?' '+s%60+' s':''):s+' s';}
 function timeLeft(seconds){if(!Number.isFinite(seconds)||seconds<0)return '';return 'About '+duration(seconds<60?Math.max(5,Math.ceil(seconds/5)*5):Math.ceil(seconds/10)*10)+' left';}
 // The words under the "Fastest" tick box. `seconds` is null until the length is known.
 function speedNote(seconds){
  const text='Overlaps the parts less: somewhat faster, and the joins may be slightly rougher.';if(!(seconds>0))return text;
  const {normal,fast,percent}=saving(seconds);
  return text+(percent?' For this song: '+fast+' parts instead of '+normal+', about '+percent+'% less separating.':' For a song this short it saves nothing.');
 }
 // Why "Best quality" vocals cannot run on this device, or '' when it can. Checked before the large download.
 // A browser cannot read how much graphics memory is free, so a run can still fail later.
 async function bestBlocker(nav=globalThis.navigator,secure=globalThis.isSecureContext,retries=[1000,3000]){
  const no=why=>'Best quality needs a desktop browser with WebGPU graphics and enough memory, and '+why+'.';
  if(!secure)return no('this page is not on a secure (https) address');
  if(/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent)||/Macintosh/.test(nav.userAgent)&&nav.maxTouchPoints>1)return no('phones and tablets are not supported');
  if(nav.deviceMemory&&nav.deviceMemory<8)return no('this computer reports under 8 GB of memory');
  const ask=async()=>{try{return await nav.gpu?.requestAdapter({powerPreference:'high-performance'});}catch{return null;}};
  // A browser that has just started can answer "no chip" and find it a few seconds later.
  let adapter=await ask();for(const wait of retries){if(adapter||!nav.gpu)break;await new Promise(done=>setTimeout(done,wait));adapter=await ask();}
  if(!adapter||adapter.isFallbackAdapter||adapter.info?.isFallbackAdapter)return no('no usable graphics chip was found here');
  const limits=adapter.limits||{};
  if(!(limits.maxStorageBufferBindingSize>=128*1048576&&limits.maxBufferSize>=512*1048576))return no('this graphics chip is too limited');
  return '';
 }
 const FELL_BACK='The graphics chip did not work, so this is now using your processor. Separation started again from the beginning.';

 // `stall` is how long the graphics chip may stay silent before it is treated as stuck.
 function create({make,stall=180000,setTimer=(f,ms)=>setTimeout(f,ms),clearTimer=t=>clearTimeout(t)}){
  let worker=null,provider='',broken=false,timer=null,model=null;
  const quiet=()=>{if(timer!==null)clearTimer(timer);timer=null;};
  function drop(){quiet();if(worker)worker.terminate();worker=null;}
  function stop(){drop();model=null;}
  // Resolves with the worker's "done" message plus `device` and `fellBack`.
  function run(message,onStatus=()=>{}){
   return new Promise((resolve,reject)=>{
    let fellBack=false;
    function attempt(sent){
     if(!worker||provider!==sent.provider){drop();worker=make();provider=sent.provider;}
     // Until the worker says which device it uses, a crash may be the graphics chip's doing.
     let device=sent.provider==='cpu'?'cpu':'',left=null,over=false;
     const watch=()=>{quiet();if(device==='gpu')timer=setTimer(()=>failed('The graphics chip stopped responding.'),stall);};
     const finish=()=>{over=true;quiet();};
     const failed=reason=>{if(over)return;if(device==='cpu'){finish();drop();reject(Error(reason));return;}finish();fallback(sent);};
     worker.onmessage=event=>{
      const m=event.data;if(over){if(m.type==='gpu-failed')drop();return;}
      if(m.type==='engine'){if(m.device)device=m.device;left=m.left;watch();}
      else if(m.type==='status'){watch();onStatus({...m,device,left,...(fellBack?{notice:FELL_BACK}:{})});left=null;}
      else if(m.type==='model')model={id:m.id,blob:m.blob};
      else if(m.type==='gpu-failed'){device='gpu';failed(m.message);}
      else if(m.type==='error'){finish();reject(Error(m.message));}
      else if(m.type==='done'){finish();if(m.outputs?.length)resolve({...m,device:device||'cpu',fellBack});else reject(Error('The engine returned no audio.'));}
     };
     worker.onerror=e=>{e?.preventDefault?.();failed((e?.message||'The engine stopped, often because memory ran out')+'. Close other tabs or try a shorter file.');};
     worker.postMessage(sent);
    }
    function fallback(sent){
     drop();broken=true;fellBack=true;
     onStatus({type:'status',stage:'model',device:'cpu',message:FELL_BACK,notice:FELL_BACK,progress:null,max:null});
     // The model already checked for the graphics chip is handed over, so it is not downloaded twice.
     const id=message.model||message.rows;
     try{attempt({...sent,provider:'cpu',modelFile:message.modelFile||(model?.id===id?model.blob:null)});}catch(e){reject(e);}
    }
    // After one failure, "auto" goes straight to the processor for the rest of this visit.
    attempt(broken&&message.provider==='auto'?{...message,provider:'cpu'}:message);
   });
  }
  return {run,stop};
 }
 // Says that the parts were turned down so nothing clips. Empty when nothing was changed.
 function loweredNote(db,count){if(!(db<0))return '';return (count>1?'All parts were lowered by the same ':'The level was lowered by ')+(db>-.05?'less than 0.1':(-db).toFixed(1))+' dB so nothing clips.';}
 return {RATE,SEGMENT,FELL_BACK,parts,saving,speedNote,bestBlocker,loweredNote,duration,timeLeft,create};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLStemRun=api;})(typeof globalThis!=='undefined'?globalThis:this);
