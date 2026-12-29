/* Simple homepage controller; delegates to existing local DSP and optional AI workers. */
(function(root){const Q=(function quickFactory(){
 'use strict';
 function plan({task,method,consent=false,cache=false,noiseStart=0,noiseEnd=.5,strength=18}={}){
  if(task==='noise'&&method==='steady'){
   if(!Number.isFinite(noiseStart)||!Number.isFinite(noiseEnd)||noiseStart<0||noiseEnd<=noiseStart||!Number.isFinite(strength)||strength<0||strength>40)throw Error('Choose a valid noise-only time range and reduction level.');
   return {engine:'dsp',options:{mode:'denoise',noiseStart,noiseEnd,maxReductionDb:strength,amount:1},limit:128*1048576};
  }
  if(task==='voice'&&(method==='stereo-reduce'||method==='stereo-center'))return {engine:'dsp',options:{mode:method==='stereo-reduce'?'reduce-center':'center-only',amount:1},limit:128*1048576};
  if(task==='noise'&&method==='speech'){
   if(consent!==true)throw Error('Allow the optional speech model download before processing.');
   return {engine:'speech',script:'speech-worker.js',limit:128*1048576};
  }
  if(task==='voice'&&['instrumental','vocals','both'].includes(method)){
   if(consent!==true)throw Error('Allow the optional stem model and runtime download before processing.');
   return {engine:'stems',script:'stem-worker.js',limit:256*1048576,options:{rows:4,mode:method,format:'pcm24',budgetMiB:192,provider:'cpu',useCache:cache===true,modelFile:null}};
  }
  throw Error('Choose a supported processing method.');
 }
 const labels={'noise-reduced':'Noise-reduced audio','removed-residual':'Removed residual (not an isolated source)','center-reduced':'Stereo center reduced','center-content':'Stereo center content','instrumental':'Instrumental estimate','vocals':'Vocal estimate','speech-enhanced.wav':'Enhanced speech estimate'};
 function label(name){return Object.hasOwn(labels,name)?labels[name]:String(name);}
 function filename(name){return String(name).replace(/\.wav$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)+'.wav';}
 return {plan,label,filename};
})();if(typeof module!=='undefined'&&module.exports)module.exports=Q;else{root.TLQuick=Q;(function quickPage(Q){
 'use strict';
 const $=id=>document.getElementById(id),status=s=>{$('quick-status').textContent=s;};
 let task='noise',file=null,sourceUrl=null,urls=[],worker=null,busy=false,generation=0;
 const methods={noise:[['steady','Steady noise (no model download)'],['speech','Speech cleanup (AI preview)']],voice:[['instrumental','Remove vocals (AI preview)'],['vocals','Keep only vocals (AI preview)'],['both','Vocals + instrumental (AI preview)'],['stereo-reduce','Reduce stereo center (no download)'],['stereo-center','Keep stereo center (no download)']]};
 const hints={steady:'Reduce steady hiss, hum or fan noise. Select a short section containing only the unwanted noise, not speech or music.',speech:'Neural speech noise suppression. Best for spoken recordings. Output is mono 16 kHz; not target-speaker isolation or dereverberation.',instrumental:'Estimate the instrumental track by separating music vocals from other instruments.',vocals:'Estimate the isolated vocal track from music.',both:'Estimate and export both vocals and instrumental tracks.','stereo-reduce':'Fast stereo center reduction. Centered instruments may disappear too; off-center vocals may remain. Requires stereo.','stereo-center':'Extract centered stereo content. Includes centered drums, bass and instruments, not just vocals. Requires stereo.'};
 const number=id=>{const x=$(id).value.trim();if(!x||!Number.isFinite(Number(x)))throw Error('Enter a valid numeric setting.');return Number(x);};
 function controls(v){busy=v;for(const id of ['quick-noise','quick-voice','quick-file','quick-method','quick-start','quick-end','quick-strength','quick-consent','quick-cache','quick-clear'])$(id).disabled=v;$('quick-run').disabled=v||!file;$('quick-cancel').disabled=!v;}
 function clearResults(){for(const u of urls)URL.revokeObjectURL(u);urls=[];$('quick-results').replaceChildren();$('quick-results-wrap').hidden=true;$('quick-progress').max=1;$('quick-progress').value=0;}
 function stop(){generation++;if(worker)worker.terminate();worker=null;controls(false);}
 function methodChanged(){
  const m=$('quick-method').value,ai=['speech','instrumental','vocals','both'].includes(m);
  $('quick-hint').textContent=hints[m];$('quick-noise-settings').hidden=m!=='steady';$('quick-ai-settings').hidden=!ai;$('quick-cache-row').hidden=m==='speech'||!ai;$('quick-consent').checked=false;
  $('quick-consent-text').textContent=m==='speech'?'Allow the optional GTCRN speech runtime download from jsDelivr.':'Allow ONNX Runtime from jsDelivr and the verified HTDemucs model (~166 MB) from Hugging Face.';
  $('quick-run').textContent=m==='vocals'?'Isolate vocals':m==='both'?'Separate vocals and music':task==='voice'?'Remove vocals':'Remove background noise';
  if(m==='stereo-center')$('quick-run').textContent='Extract stereo center';if(m==='stereo-reduce')$('quick-run').textContent='Reduce stereo center';
  clearResults();status(file?'Ready. Review the method, then process.':'Choose an audio file to begin.');
 }
 function switchTask(next){
  if(busy)return;task=next;for(const [id,name] of [['quick-noise','noise'],['quick-voice','voice']])$(id).setAttribute('aria-pressed',String(task===name));
  $('quick-method').replaceChildren();for(const [v,t] of methods[task]){const option=document.createElement('option');option.value=v;option.textContent=t;$('quick-method').append(option);}
  $('quick-method').value=methods[task][0][0];methodChanged();
 }
 function choose(f){
  if(busy)return;clearResults();const p=$('quick-original');p.pause();p.removeAttribute('src');p.load();if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl=null;file=null;$('quick-original-wrap').hidden=true;
  if(!f){$('quick-file-info').textContent='WAV · Mono or stereo';status('Choose an audio file to begin.');controls(false);return;}
  if(!Number.isFinite(f.size)||f.size<12||f.size>256*1048576){$('quick-file-info').textContent='File exceeds the 256 MiB input ceiling or is empty.';status('Choose a smaller WAV.');controls(false);return;}
  file=f;sourceUrl=URL.createObjectURL(file);p.src=sourceUrl;p.volume=.5;$('quick-original-wrap').hidden=false;$('quick-file-info').textContent=f.name+' · '+(f.size/1048576).toFixed(2)+' MiB';controls(false);status('Ready. Listen to your original or select a processing method.');
 }
 function showOutput(item,engine){
  const name=String(item.name),blob=item.blob||new Blob([item.buffer],{type:'audio/wav'}),url=URL.createObjectURL(blob);urls.push(url);
  const row=document.createElement('div');row.className='quick-track';
  const title=document.createElement('strong');title.textContent=Q.label(name);const player=document.createElement('audio');player.controls=true;player.preload='none';player.volume=.5;player.src=url;
  const download=document.createElement('a');download.className='quick-download';download.href=url;download.download=Q.filename(name);download.textContent='Download WAV';
  row.append(title,player,download);const stats=document.createElement('small');stats.textContent=(blob.size/1048576).toFixed(2)+' MiB'+(item.outOfRangeSamples!==undefined?' · '+item.outOfRangeSamples+' out-of-range samples':'')+(item.clippedSamples!==undefined?' · '+item.clippedSamples+' clipped PCM samples':'');row.append(stats);$('quick-results').append(row);
  $('quick-results-wrap').hidden=false;
 }
 function localWorker(){
  const code=$('restore-analyzer-source').textContent+'\n'+$('restore-tools-source').textContent+'\nself.onmessage=async e=>{try{const {file,options}=e.data;const r=self.TLTools.restore(await file.arrayBuffer(),options);self.postMessage({type:"done",outputs:r.outputs,meta:{note:r.note,sampleRate:r.sampleRate,channels:r.channels}},r.outputs.map(x=>x.buffer));}catch(err){self.postMessage({type:"error",message:String(err.message||err)});}};';
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
 }
 function launch(){
  if(busy)return;
  try{
   if(!file)throw Error('Choose a WAV file first.');const method=$('quick-method').value;
   const p=Q.plan({task,method,consent:$('quick-consent').checked,cache:$('quick-cache').checked,...(method==='steady'?{noiseStart:number('quick-start'),noiseEnd:number('quick-end'),strength:number('quick-strength')}:{})});
   if(file.size>p.limit)throw Error('File exceeds the limit for this method. Use the Format Lab to select a shorter clip.');
   if(typeof Worker==='undefined')throw Error('Use a modern browser with worker support.');
   if(p.engine!=='dsp'&&(!globalThis.isSecureContext||location.protocol==='file:'))throw Error('AI tools require the hosted HTTPS site. You can use the no-download methods locally.');
   if(p.engine==='stems'&&!globalThis.crypto?.subtle)throw Error('Secure model verification is unavailable in this browser.');
   clearResults();$('quick-original').pause();controls(true);status('Starting local processing…');const token=++generation;
   worker=p.engine==='dsp'?localWorker():new Worker(p.script);
   worker.onmessage=e=>{if(token!==generation)return;const m=e.data;
    if(m.type==='status'){status(m.message);if(m.max>0){$('quick-progress').max=m.max;$('quick-progress').value=m.progress||0;}else $('quick-progress').removeAttribute('value');return;}
    if(m.type==='error'){stop();clearResults();status('Unable to process: '+m.message+(p.engine==='dsp'?'':' Try the no-download method or open the advanced workspace.'));return;}
    if(m.type==='done'){try{if(!Array.isArray(m.outputs)||!m.outputs.length)throw Error('No output audio.');for(const x of m.outputs)showOutput(x,p.engine);$('quick-progress').max=1;$('quick-progress').value=1;status('Ready to listen and download. '+(m.meta?.note||(p.engine==='stems'?'Experimental estimates; leakage or artifacts may remain. 44.1 kHz stereo PCM24.':'Review the output before use.')));}catch(err){clearResults();status('Output error: '+err.message);}finally{stop();}}
   };
   worker.onerror=e=>{if(token!==generation)return;stop();clearResults();status('Processing failed: '+(e.message||'worker unavailable or insufficient memory')+'. Try a shorter WAV or the no-download option.');};
   if(p.engine==='dsp')worker.postMessage({file,options:p.options});
   else if(p.engine==='speech')worker.postMessage({type:'run',file});
   else worker.postMessage({type:'run',audioFile:file,...p.options});
  }catch(e){stop();status('Unable to start: '+e.message);}
 }
 $('quick-noise').addEventListener('click',()=>switchTask('noise'));$('quick-voice').addEventListener('click',()=>switchTask('voice'));$('quick-method').addEventListener('change',methodChanged);
 $('quick-file').addEventListener('change',()=>choose($('quick-file').files[0]));
 const drop=$('quick-drop');drop.addEventListener('dragover',e=>{e.preventDefault();if(!busy)drop.classList.add('active');});drop.addEventListener('dragleave',()=>drop.classList.remove('active'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('active');if(!busy){$('quick-file').value='';choose(e.dataTransfer.files[0]);}});
 $('quick-run').addEventListener('click',launch);$('quick-cancel').addEventListener('click',()=>{if(busy){stop();clearResults();status('Cancelled. Your original is unchanged.');}});
 $('quick-clear').addEventListener('click',()=>{if(!busy){$('quick-file').value='';choose(null);}});
 const advanced=$('tools');function hash(){if(['#tools','#workspace','#directory-title'].includes(location.hash))advanced.open=true;}window.addEventListener('hashchange',hash);for(const a of document.querySelectorAll('a[href="#tools"]'))a.addEventListener('click',()=>{advanced.open=true;});hash();
 switchTask('noise');controls(false);
})(Q);}})(typeof globalThis!=='undefined'?globalThis:this);
