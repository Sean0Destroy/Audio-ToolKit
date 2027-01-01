/* Simple homepage controller; delegates to existing local DSP and optional AI workers. */
(function(root){const Q=(function quickFactory(){
 'use strict';
 function plan({task,method,consent=false,cache=false,noiseStart=0,noiseEnd=.5,noiseAuto=false,strength=18}={}){
  if(task==='noise'&&method==='steady'){
   if(!Number.isFinite(noiseStart)||!Number.isFinite(noiseEnd)||noiseStart<0||noiseEnd<=noiseStart||!Number.isFinite(strength)||strength<0||strength>40)throw Error('Choose a valid noise-only time range and reduction level.');
   return {engine:'dsp',options:{mode:'denoise',noiseStart,noiseEnd,noiseAuto,maxReductionDb:strength,amount:1},limit:256*1048576,maxSeconds:600,decodeRate:48000};
  }
  if(task==='voice'&&(method==='stereo-reduce'||method==='stereo-center'))return {engine:'dsp',options:{mode:method==='stereo-reduce'?'reduce-center':'center-only',amount:1},limit:256*1048576,maxSeconds:600,decodeRate:48000};
  if(task==='noise'&&method==='speech'){
   if(consent!==true)throw Error('Allow the speech engine download first: tick the box just above the button, then press it again.');
   return {engine:'speech',script:'speech-worker.js',limit:256*1048576,maxSeconds:600,decodeRate:48000};
  }
  if(task==='voice'&&['instrumental','vocals','both'].includes(method)){
   if(consent!==true)throw Error('Allow the model download first: tick the box just above the button, then press it again.');
   return {engine:'stems',script:'stem-worker.js',limit:256*1048576,maxSeconds:600,decodeRate:44100,options:{model:'vocals',rows:4,mode:method,format:'pcm24',budgetMiB:384,provider:'cpu',useCache:cache===true,modelFile:null}};
  }
  if(task==='stems'&&(method==='4'||method==='6')){
   if(consent!==true)throw Error('Allow the model download first: tick the box just above the button, then press it again.');
   return {engine:'stems',script:'stem-worker.js',limit:256*1048576,maxSeconds:600,decodeRate:44100,options:{rows:Number(method),mode:'stems',format:'pcm24',budgetMiB:512,provider:'cpu',useCache:cache===true,modelFile:null}};
  }
  throw Error('Choose a supported processing method.');
 }
 const labels={'noise-reduced':'Noise-reduced audio','removed-residual':'Removed residual (not an isolated source)','center-reduced':'Stereo center reduced','center-content':'Stereo center content','instrumental':'Instrumental estimate','vocals':'Vocal estimate','speech-enhanced.wav':'Enhanced speech estimate'};
 function label(name){return Object.hasOwn(labels,name)?labels[name]:String(name);}
 function filename(name){return String(name).replace(/\.wav$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)+'.wav';}
// WAVs the local engines cannot read (64-bit float, ADPCM, A-law…) must be decoded first.
function readableWav(b){
 for(let p=12;p+24<=b.length;){
  const len=(b[p+4]|b[p+5]<<8|b[p+6]<<16|b[p+7]<<24)>>>0;
  if(String.fromCharCode(...b.subarray(p,p+4))==='fmt '){const tag=b[p+8]|b[p+9]<<8,bits=b[p+22]|b[p+23]<<8;return tag===65534||tag===1&&[8,16,24,32].includes(bits)||tag===3&&bits===32;}
  p+=8+len+len%2;
 }
 return true;
}
const needsConverter=message=>Object.assign(Error(message),{needsConverter:true});
function decodedSpec(audio,{decodeRate=48000,maxSeconds=600,limit=256*1048576}={}){
 const channels=audio.numberOfChannels,frames=audio.length,sampleRate=audio.sampleRate;
 if(![1,2].includes(channels))throw Error('Decoded audio has '+channels+' channels. This tool needs mono or stereo; use the Format Lab to explicitly downmix surround audio.');
 if(!Number.isSafeInteger(frames)||frames<1||sampleRate!==decodeRate||![44100,48000].includes(decodeRate))throw Error('Browser decoder returned an invalid audio layout or sample rate.');
 const seconds=frames/sampleRate,bytes=56+frames*channels*4;
 if(seconds>maxSeconds)throw Error('Recording is '+(seconds/60).toFixed(2)+' minutes. This method supports up to '+(maxSeconds/60)+' minutes per job; use Format Lab for a shorter selection.');
 if(bytes>limit)throw Error('Decoded WAV needs '+(bytes/1048576).toFixed(1)+' MiB, exceeding the '+(limit/1048576)+' MiB processing budget. Use Format Lab for a smaller working file.');
 return {channels,frames,sampleRate,seconds,bytes};
}
async function prepareInput(source,{limit=256*1048576,decodeRate=48000,maxSeconds=600,decode,pack,onDecode=()=>{}}={}){
 if(!source||!Number.isSafeInteger(source.size)||source.size<12||source.size>limit)throw Error("Choose a nonempty audio file within this method's "+(limit/1048576)+" MiB size limit.");
 const head=new Uint8Array(await source.slice(0,12).arrayBuffer());
 const text=(start,end)=>String.fromCharCode(...head.subarray(start,end));
 if(text(0,4)==='RIFF'&&text(8,12)==='WAVE'&&readableWav(new Uint8Array(await source.slice(0,65536).arrayBuffer())))return {source,converted:false};
 if(source.size>128*1048576)throw Error('Non-WAV input exceeds the 128 MiB browser decode limit. Use Format Lab to prepare a working WAV.');
 if(typeof decode!=='function'||typeof pack!=='function')throw needsConverter('Native audio decoding is unavailable. Convert the file in Format Lab first.');
 onDecode(decodeRate);
 let audio;try{audio=await decode(await source.arrayBuffer(),decodeRate);}catch(e){throw needsConverter('This browser could not decode the selected file. Try WAV or use Format Lab.');}
 const meta=decodedSpec(audio,{decodeRate,maxSeconds,limit}),{channels,frames,sampleRate}=meta;
 const data=Array.from({length:channels},(_,c)=>audio.getChannelData(c));
 const r=pack({sampleRate,channels,frames,readAt:(i,c)=>data[c][i]},limit);
 if(!Array.isArray(r.parts)||r.bytes!==meta.bytes||r.bytes>limit)throw Error('Decoded WAV size mismatch.');
 return {parts:r.parts,converted:true,...meta};
}
// Why a picked file can never work, said at pick time. Empty when it is fine.
const tooLong=seconds=>'This recording is '+(seconds/60).toFixed(1)+' minutes; the limit is 10 minutes. Trim it and choose it again.';
function pickProblem(file,info){
 if(info&&info.seconds>600)return tooLong(info.seconds);
 if(!info&&file.size>128*1048576)return 'This file is too large to decode ('+(file.size/1048576).toFixed(0)+' MiB; the limit for this type is 128 MiB). Export it as a mono or stereo WAV and choose it again: WAVs of any size work.';
 return '';
}
function checkEngine(p){
 if(typeof Worker==='undefined')throw Error('Use a modern browser with worker support.');
 if(p.engine!=='dsp'&&(!globalThis.isSecureContext||location.protocol==='file:'))throw Error('AI tools require the hosted HTTPS site. You can use the no-download methods locally.');
 if(p.engine==='stems'&&!globalThis.crypto?.subtle)throw Error('Secure model verification is unavailable in this browser.');
}
// The Format Lab worker (FFmpeg) reads what the browser cannot: AIFF, CAF, Apple Lossless and more.
function convertToWav(source,{started=()=>{},status=()=>{}}={}){
 return new Promise((resolve,reject)=>{
  let profile='wav24';const worker=new Worker('media-worker.js'),send=()=>worker.postMessage({type:'convert',consent:true,files:[source],options:{profile}});
  started(worker);
  worker.onerror=e=>reject(Error(e.message||'The converter could not start.'));
  worker.onmessage=e=>{const m=e.data;
   if(m.type==='status'){status(m.message);return;}
   if(m.type==='error'){reject(Error(m.message));return;}
   if(m.type!=='done')return;
   if(m.outputs.length){worker.terminate();started(null);resolve(m.outputs[0].blob);return;}
   const why=m.report.files[0].error;
   if(profile==='wav24'&&/128 MiB/.test(why)){profile='wav16';send();}else reject(Error(why));
  };
  send();
 });
}
// Turn a picked file into the WAV the chosen method works on. Resolves to null once live() says the job was cancelled.
async function workingFile(file,p,{tools,decode,convert,live=()=>true,status=()=>{},progress=()=>{},decoding=()=>{}}={}){
 const info=await tools.wavInfo(file);if(!live())return null;
 if(info&&(file.size>p.limit||info.rate>(p.engine==='speech'?96000:192000))){
  // Too big (or too fast) to load whole: convert it block by block to the rate this method works at.
  const small=await tools.shrinkWav(file,info,p.decodeRate,{onProgress:(i,n)=>{if(!live())throw Error('Cancelled.');status('Converting your large WAV to '+(p.decodeRate/1000)+' kHz: '+Math.floor(100*i/n)+'%');progress(i,n);}});
  if(!live())return null;status('Starting local processing…');return small;
 }
 let input;busy.decoding=true;decoding(true);
 try{input=await prepareInput(file,{limit:p.limit,maxSeconds:p.maxSeconds,decodeRate:p.decodeRate,decode,pack:tools.packFloatWav,onDecode:hz=>{if(live())status('Decoding audio locally to '+(hz/1000)+' kHz float WAV…');}});}
 catch(e){if(!e.needsConverter)throw e;}finally{busy.decoding=false;decoding(false);}
 if(!live())return null;
 if(!input){
  if(!convert)throw needsConverter('This browser cannot read this file type on its own. Tick “Allow the converter” below, then press the button again.');
  status('Converting to WAV on this device…');
  const wav=await convert(file);if(!live())return null;
  input=await prepareInput(wav,{limit:p.limit});if(!live())return null;
 }
 status(input.converted?'Audio decoded locally at '+(input.sampleRate/1000)+' kHz · '+input.seconds.toFixed(1)+' seconds. Starting processing…':'Starting local processing…');
 return input.converted?new Blob(input.parts,{type:'audio/wav'}):input.source;
}
const browserDecoder=()=>{const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;return Offline?(b,hz)=>new Offline(2,1,hz).decodeAudioData(b):undefined;};
 const busy={clean:false,flow:'',decoding:false};
 return {plan,label,filename,prepareInput,decodedSpec,tooLong,pickProblem,checkEngine,convertToWav,workingFile,browserDecoder,busy};
})();if(typeof module!=='undefined'&&module.exports)module.exports=Q;else{root.TLQuick=Q;(function quickPage(Q){
 'use strict';
 const $=id=>document.getElementById(id),status=(s,bad=false)=>{$('quick-status').textContent=s;$('quick-status').classList.toggle('error',bad||/^(Unable|Processing failed|Output error)/.test(s));};
 let task='noise',file=null,sourceUrl=null,urls=[],worker=null,busy=false,generation=0,blocked='',picked=0;
 const methods={noise:[['steady','Steady noise (no model download)'],['speech','Speech cleanup (AI preview)']],voice:[['instrumental','Remove vocals (AI preview)'],['vocals','Keep only vocals (AI preview)'],['both','Vocals + instrumental (AI preview)'],['stereo-reduce','Reduce stereo center (no download)'],['stereo-center','Keep stereo center (no download)']]};
 const hints={steady:'Reduce steady hiss, hum or fan noise. It needs a moment with only the noise: it can find one itself (and changes nothing if there is none), or you can enter the range.',speech:'Neural speech noise suppression (DeepFilterNet3). Best for spoken recordings, at full 48 kHz. It is not speaker isolation or dereverberation.',instrumental:'Estimate the instrumental track by separating music vocals from other instruments.',vocals:'Estimate the isolated vocal track from music.',both:'Estimate and export both vocals and instrumental tracks.','stereo-reduce':'Fast stereo center reduction. Centered instruments may disappear too; off-center vocals may remain. Requires stereo.','stereo-center':'Extract centered stereo content. Includes centered drums, bass and instruments, not just vocals. Requires stereo.'};
 const number=id=>{const x=$(id).value.trim();if(!x||!Number.isFinite(Number(x)))throw Error('Enter a valid numeric setting.');return Number(x);};
 function controls(v){busy=v;Q.busy.clean=v;for(const id of ['quick-noise','quick-voice','quick-file','quick-method','quick-auto','quick-start','quick-end','quick-strength','quick-consent','quick-cache','quick-convert','quick-clear'])$(id).disabled=v;$('quick-run').disabled=v||!file||!!blocked;$('quick-cancel').disabled=!v;autoChanged();}
 function clearResults(){for(const u of urls)URL.revokeObjectURL(u);urls=[];$('quick-results').replaceChildren();$('quick-results-wrap').hidden=true;$('quick-progress').max=1;$('quick-progress').value=0;}
 // A changed setting takes the old results away, so nothing out of date is left to save.
 function outdated(){if(busy||!urls.length)return;clearResults();status('Settings changed. Process again.');}
 function stop(){generation++;if(worker)worker.terminate();worker=null;controls(false);}
 function autoChanged(){$('quick-start').disabled=$('quick-end').disabled=busy||$('quick-auto').checked;}
 function methodChanged(){
  const m=$('quick-method').value,ai=['speech','instrumental','vocals','both'].includes(m);
  $('quick-hint').textContent=hints[m];$('quick-noise-settings').hidden=m!=='steady';$('quick-ai-settings').hidden=!ai;$('quick-cache-row').hidden=m==='speech'||!ai;$('quick-consent').checked=false;
  $('quick-consent-text').textContent=m==='speech'?'Allow the DeepFilterNet3 speech engine download (~11 MB) from jsDelivr.':'Allow ONNX Runtime from jsDelivr and the verified HTDemucs vocal model (~166 MB) from Hugging Face.';
  $('quick-run').textContent=m==='vocals'?'Isolate vocals':m==='both'?'Separate vocals and music':task==='voice'?'Remove vocals':'Remove background noise';
  if(m==='stereo-center')$('quick-run').textContent='Extract stereo center';if(m==='stereo-reduce')$('quick-run').textContent='Reduce stereo center';
  clearResults();status(blocked||(file?'Ready. Review the method, then process.':'Choose an audio file to begin.'),!!blocked);
 }
 function switchTask(next){
  if(busy)return;task=next;for(const [id,name] of [['quick-noise','noise'],['quick-voice','voice']])$(id).setAttribute('aria-pressed',String(task===name));
  $('quick-method').replaceChildren();for(const [v,t] of methods[task]){const option=document.createElement('option');option.value=v;option.textContent=t;$('quick-method').append(option);}
  $('quick-method').value=methods[task][0][0];methodChanged();
 }
 // Say at pick time when a file cannot work, instead of after the button is pressed.
 function block(message){blocked=message;status(message,true);controls(false);}
 async function inspect(f){
  const token=++picked;let info=null;try{info=await TLTools.wavInfo(f);}catch{}
  if(token!==picked||f!==file)return;
  const problem=Q.pickProblem(f,info);
  if(problem)block(problem);
  else if(info&&f.size>256*1048576&&!busy)status('Large WAV selected. It will be converted as it loads. Ready to process.');
 }
 function choose(f){
  if(busy)return;blocked='';picked++;clearResults();$('quick-convert-row').hidden=true;$('quick-convert').checked=false;const p=$('quick-original');if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl=null;file=null;$('quick-original-wrap').hidden=true;
  try{p.pause();p.removeAttribute('src');p.load();}catch{}
  if(!f){$('quick-file-info').textContent='WAV, MP3, FLAC and browser-supported audio';status('Choose an audio file to begin.');controls(false);return;}
  if(!Number.isSafeInteger(f.size)||f.size<12){$('quick-file-info').textContent='That file is empty.';status('Choose a nonempty audio file.',true);$('quick-file').value='';controls(false);return;}
  file=f;$('quick-file-info').textContent=f.name+' · '+(f.size/1048576).toFixed(2)+' MiB';controls(false);status('File selected locally. Ready to process.');inspect(f);
  try{sourceUrl=URL.createObjectURL(file);p.src=sourceUrl;p.volume=.5;$('quick-original-wrap').hidden=false;}catch{status('File selected locally. Preview is unavailable, but you can still try processing.');}
 }
 function showOutput(item,engine){
  const name=String(item.name),blob=item.blob||new Blob([item.buffer],{type:'audio/wav'}),url=URL.createObjectURL(blob);urls.push(url);
  const row=document.createElement('div');row.className='quick-track';
  const title=document.createElement('strong');title.textContent=Q.label(name);const player=document.createElement('audio');player.controls=true;player.preload='none';player.volume=.5;player.src=url;
  const download=document.createElement('a');download.className='quick-download';download.href=url;download.download=Q.filename(name);download.textContent='Download WAV';
  row.append(title,player,root.TLTools.resultActions(player,download));const stats=document.createElement('small');stats.textContent=(blob.size/1048576).toFixed(2)+' MiB'+(item.outOfRangeSamples!==undefined?' · '+item.outOfRangeSamples+' out-of-range samples':'')+(item.clippedSamples!==undefined?' · '+item.clippedSamples+' clipped PCM samples':'');row.append(stats);$('quick-results').append(row);
  $('quick-results-wrap').hidden=false;
 }
 function localWorker(){
  const code=$('restore-analyzer-source').textContent+'\n'+$('restore-tools-source').textContent+'\nself.onmessage=async e=>{try{const {file,options}=e.data;const data=await file.arrayBuffer();const r=options.job==="repair"?self.TLTools.repair(data,options):self.TLTools.restoreLong(data,{...options,onProgress:(i,n)=>self.postMessage({type:"status",message:"Processing full recording locally: "+Math.floor(100*i/n)+"%",progress:i,max:n})});const outputs=r.outputs.map(({parts,buffer,...meta})=>({...meta,blob:new Blob(parts||[buffer],{type:"audio/wav"})}));self.postMessage({type:"done",outputs,meta:{note:r.note,sampleRate:r.sampleRate,channels:r.channels,edits:r.edits,loweredNote:r.loweredNote}});}catch(err){self.postMessage({type:"error",message:String(err.message||err)});}};';
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
 }
 async function launch(){
  if(busy)return;
  if(Q.busy.decoding){status('The previous browser decoder is still releasing memory. Try processing again once it finishes.');return;}
  let token=null;
  try{
   if(!file)throw Error('Choose an audio file first.');const method=$('quick-method').value;
   const p=Q.plan({task,method,consent:$('quick-consent').checked,cache:$('quick-cache').checked,...(method==='steady'?{noiseAuto:$('quick-auto').checked,...($('quick-auto').checked?{}:{noiseStart:number('quick-start'),noiseEnd:number('quick-end')}),strength:number('quick-strength')}:{})});
   if(Q.busy.flow)throw Error('Another task is still working. Let it finish or cancel it first.');
   Q.checkEngine(p);
   clearResults();try{$('quick-original').pause();}catch{}controls(true);status('Checking the selected audio…');token=++generation;
   const live=()=>token===generation;
   const working=await Q.workingFile(file,p,{tools:TLTools,decode:Q.browserDecoder(),live,status,
    progress:(i,n)=>{$('quick-progress').max=n;$('quick-progress').value=i;},
    convert:$('quick-convert').checked?f=>Q.convertToWav(f,{status,started:w=>{worker=w;}}):null});
   if(!live())return;
   worker=p.engine==='dsp'?localWorker():new Worker(p.script);
   worker.onmessage=e=>{if(token!==generation)return;const m=e.data;
    if(m.type==='status'){status(m.message);if(m.max>0){$('quick-progress').max=m.max;$('quick-progress').value=m.progress||0;}else $('quick-progress').removeAttribute('value');return;}
    if(m.type==='error'){stop();clearResults();status('Unable to process: '+m.message+(p.engine==='dsp'?'':' Try the no-download method or open the advanced workspace.'));return;}
    if(m.type==='done'){try{if(!Array.isArray(m.outputs)||!m.outputs.length)throw Error('No output audio.');for(const x of m.outputs)showOutput(x,p.engine);$('quick-progress').max=1;$('quick-progress').value=1;status('Ready to listen and download. '+(m.meta?.note||(p.engine==='stems'?'Experimental estimates; leakage or artifacts may remain. 44.1 kHz stereo PCM24.':'Review the output before use.')));}catch(err){clearResults();status('Output error: '+err.message);}finally{stop();}}
   };
   worker.onerror=e=>{if(token!==generation)return;stop();clearResults();status('Processing failed: '+(e.message||'worker unavailable or insufficient memory')+'. Try a shorter WAV or the no-download option.');};
   if(p.engine==='dsp')worker.postMessage({file:working,options:p.options});
   else if(p.engine==='speech')worker.postMessage({type:'run',file:working});
   else worker.postMessage({type:'run',audioFile:working,...p.options});
  }catch(e){if(token!==null&&token!==generation)return;stop();if(e.needsConverter)$('quick-convert-row').hidden=false;status('Unable to start: '+e.message);if(/tick the box/.test(e.message))$('quick-consent').focus();}
 }
 Q.localWorker=localWorker;
 for(const id of ['quick-method','quick-auto','quick-start','quick-end','quick-strength','quick-convert'])for(const type of ['input','change'])$(id).addEventListener(type,outdated);
 for(const id of ['quick-noise','quick-voice'])$(id).addEventListener('click',outdated);
 $('quick-auto').addEventListener('change',autoChanged);$('quick-noise').addEventListener('click',()=>switchTask('noise'));$('quick-voice').addEventListener('click',()=>switchTask('voice'));$('quick-method').addEventListener('change',methodChanged);
 $('quick-file').addEventListener('change',()=>{const f=$('quick-file').files?.[0];if(f)choose(f);});
 $('quick-original').addEventListener('loadedmetadata',()=>{const s=$('quick-original').duration;if(file&&Number.isFinite(s)&&s>600)block(Q.tooLong(s));});
 $('quick-original').addEventListener('error',()=>{if(file&&!busy&&!blocked)status('File selected locally. Your browser cannot preview this format; try processing or use Format Lab.');});
 const drop=$('quick-drop');drop.addEventListener('dragover',e=>{e.preventDefault();if(!busy)drop.classList.add('active');});drop.addEventListener('dragleave',()=>drop.classList.remove('active'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('active');if(!busy){$('quick-file').value='';choose(e.dataTransfer.files[0]);}});
 $('quick-run').addEventListener('click',launch);$('quick-cancel').addEventListener('click',()=>{if(busy){stop();clearResults();status('Cancelled. Your original is unchanged.');}});
 $('quick-clear').addEventListener('click',()=>{if(!busy){$('quick-file').value='';choose(null);}});
 const advanced=$('tools');function hash(){if(['#tools','#workspace','#directory-title'].includes(location.hash))advanced.open=true;}window.addEventListener('hashchange',hash);for(const a of document.querySelectorAll('a[href="#tools"]'))a.addEventListener('click',()=>{advanced.open=true;});hash();
 switchTask('noise');controls(false);
})(Q);}})(typeof globalThis!=='undefined'?globalThis:this);
