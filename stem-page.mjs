const $=id=>document.getElementById(id);
let busy=false,worker=null,workerProvider=null,urls=[],outputs=[],job=0;
const status=s=>{$('status').textContent=s;};
function clear(){for(const u of urls)URL.revokeObjectURL(u);urls=[];outputs=[];$('tracks').replaceChildren();$('zip').disabled=true;$('progress').value=0;}
function save(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
const fields=['run','clear','model-kind','model-source','model-file','audio-file','mode','consent','provider','format','budget','cache-model','clear-cache','release'];
function setBusy(v){busy=v;for(const id of fields)$(id).disabled=v;$('cancel').disabled=!v;if(!v)updateChoices();}
function dropWorker(){if(worker)worker.terminate();worker=null;workerProvider=null;}
function updateChoices(){const kind=$('model-kind').value;for(const o of $('mode').options)o.disabled=kind==='vocals'?!['both','vocals','instrumental'].includes(o.value):kind!=='6'&&['guitar','piano'].includes(o.value);if($('mode').selectedOptions[0].disabled)$('mode').value='both';$('model-local').hidden=$('model-source').value!=='file';}
$('model-kind').addEventListener('change',updateChoices);$('model-source').addEventListener('change',updateChoices);updateChoices();
function track(item){const row=document.createElement('div');row.className='track';const label=document.createElement('strong');label.textContent=item.name+' · '+(item.bytes/1048576).toFixed(1)+' MiB · '+item.outOfRangeSamples+' overs · '+item.clippedSamples+' clipped PCM samples';const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=URL.createObjectURL(item.blob);urls.push(player.src);const button=document.createElement('button');button.className='secondary';button.textContent='Save '+item.name+'.wav';button.addEventListener('click',()=>save(item.blob,item.name+'.wav'));row.append(label,player,button);$('tracks').append(row);}
$('clear').addEventListener('click',()=>{if(!busy){clear();status('Results cleared.');}});
$('release').addEventListener('click',()=>{if(!busy){dropWorker();status('Model worker and inference memory released.');}});
$('clear-cache').addEventListener('click',async()=>{if(busy)return;try{if(typeof caches==='undefined')throw Error('Browser Cache Storage is unavailable.');const removed=await caches.delete(TLModels.CACHE);status(removed?'Verified model cache cleared.':'No verified model cache found.');}catch(e){status('Cache error: '+e.message);}});
$('cancel').addEventListener('click',()=>{if(!busy)return;job++;dropWorker();clear();setBusy(false);status('Processing cancelled; model worker terminated.');});
$('zip').addEventListener('click',async()=>{if(busy||!outputs.length)return;setBusy(true);$('cancel').disabled=true;try{const entries=[];for(const x of outputs)entries.push({name:x.name+'.wav',buffer:await x.blob.arrayBuffer()});save(new Blob([TLTools.zipStore(entries)],{type:'application/zip'}),'tone-legion-stems.zip');}catch(e){status('ZIP unavailable: '+e.message+'. Use individual WAV exports.');}finally{setBusy(false);}});
// Phones run out of memory long before desktops do.
if(matchMedia('(max-width:680px)').matches)$('budget').value='192';
function startWorker(provider){
 if(worker&&workerProvider===provider)return worker;
 dropWorker();worker=new Worker('stem-worker.js');workerProvider=provider;
 worker.onmessage=event=>{const m=event.data;if(m.type==='status'){status(m.message);if(m.max>0){$('progress').max=m.max;$('progress').value=m.progress||0;}else if(m.progress!==null)$('progress').removeAttribute('value');}
 else if(m.type==='error'){clear();status('Error: '+m.message+' Try CPU mode or the local verified model file.');setBusy(false);}
 else if(m.type==='done'){outputs=m.outputs;outputs.forEach(track);const bytes=outputs.reduce((s,x)=>s+x.bytes,0);$('zip').disabled=bytes>TLTools.MAX_OUTPUT-65536;$('progress').max=1;$('progress').value=1;status(outputs.length+' output(s) · '+m.meta.chunks+' segment(s) · 44.1 kHz stereo '+m.meta.format+' WAV. '+(m.meta.inputGain<1?'Input peaks were scaled for inference and restored on export. ':'')+($('zip').disabled?'Individual full-length downloads available.':'Ready for ZIP or individual export.')+'\nExperimental inference; not independently validated.');setBusy(false);}};
 worker.onerror=event=>{dropWorker();clear();setBusy(false);status('Worker failed: '+(event.message||'insufficient memory or unsupported browser')+'. Try a shorter file or CPU mode.');};
 return worker;
}
$('run').addEventListener('click',async()=>{
 if(busy)return;clear();const token=++job;
 try{
  if(typeof Worker==='undefined'||!globalThis.crypto?.subtle)throw Error('Use a modern HTTPS desktop browser (worker and secure SHA-256 support required).');
  if(!$('consent').checked)throw Error('Allow third-party downloads first.');
  let audioFile=$('audio-file').files[0];const kind=$('model-kind').value,model=kind==='vocals'?kind:undefined,rows=model?4:Number(kind),modelFile=$('model-source').value==='file'?$('model-file').files[0]:null,provider=$('provider').value;
  if(!audioFile||($('model-source').value==='file'&&!modelFile))throw Error('Choose the required source files.');
  setBusy(true);
  const info=await TLTools.wavInfo(audioFile);if(token!==job)return;
  if(info&&(audioFile.size>256*1048576||info.rate>192000||info.bits===64))audioFile=await TLTools.shrinkWav(audioFile,info,44100,{onProgress:(i,n)=>{if(token!==job)throw Error('Cancelled.');status('Converting your large WAV to 44.1 kHz: '+Math.floor(100*i/n)+'%');$('progress').max=n;$('progress').value=i;}});
  if(token!==job)return;status('Starting background worker…');
  startWorker(provider).postMessage({type:'run',audioFile,modelFile,model,rows,mode:$('mode').value,format:$('format').value,budgetMiB:Number($('budget').value),provider,useCache:$('cache-model').checked});
 }catch(err){if(token!==job)return;setBusy(false);status('Error: '+(err.message||String(err)));}
});

// Bounded local source preview, independent of model inference.
{
 const input=$('audio-file'),player=$('source-player'),canvas=$('source-wave'),empty=$('source-empty'),info=$('source-info');
 let previewUrl=null,generation=0;
 function resetPreview(){player.pause();player.removeAttribute('src');player.load();player.hidden=true;canvas.hidden=true;empty.hidden=false;if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}}
 function drawWave(wav){
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');
  const w=canvas.width,h=canvas.height,bins=Math.min(480,wav.frames);
  ctx.fillStyle='#081319';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#253e47';ctx.lineWidth=1;ctx.beginPath();
  for(let i=0;i<=8;i++){const x=i*w/8;ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let ch=0;ch<wav.channels;ch++){const y=h*(ch+.5)/wav.channels;ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();
  for(let ch=0;ch<wav.channels;ch++){const center=h*(ch+.5)/wav.channels,scale=h*.42/wav.channels;ctx.strokeStyle=ch===0?'#70e5e7':'#9deff1';ctx.lineWidth=1.5;ctx.beginPath();
   for(let b=0;b<bins;b++){const start=Math.floor(b*wav.frames/bins),end=Math.floor((b+1)*wav.frames/bins),stride=Math.max(1,Math.ceil((end-start)/48));let lo=Infinity,hi=-Infinity;
    for(let i=start;i<end;i+=stride){const x=wav.readAt(i,ch);if(!Number.isFinite(x))throw Error('Non-finite sample.');lo=Math.min(lo,x);hi=Math.max(hi,x);}
    const px=(b+.5)*w/bins,top=center-Math.min(1,Math.max(-1,hi))*scale,bottom=center-Math.min(1,Math.max(-1,lo))*scale;ctx.moveTo(px,top);ctx.lineTo(px,Math.max(top+1,bottom));}ctx.stroke();
  }
 }
 input.addEventListener('change',async()=>{const token=++generation;resetPreview();const file=input.files[0];if(!file){info.textContent='Select a WAV recording.';return;}
  info.textContent=file.name+' · '+(file.size/1048576).toFixed(1)+' MiB';
  let head=null;try{head=await TLTools.wavInfo(file);}catch{}if(token!==generation)return;
  if(head&&head.seconds>600){info.textContent+=' · too long: '+(head.seconds/60).toFixed(1)+' minutes, and the limit is 10. Trim it and choose it again.';return;}
  if(file.size>256*1048576)info.textContent+=head?' · large WAV: it will be converted to 44.1 kHz as it loads.':' · this file cannot be read in pieces. Export it as a standard mono or stereo WAV.';
  previewUrl=URL.createObjectURL(file);player.src=previewUrl;player.hidden=false;player.volume=.5;
  if(file.size>16*1048576){info.textContent+=' · waveform omitted for large files.';return;}
  try{const bytes=await file.arrayBuffer();if(token!==generation)return;const wav=TLAudio.openWav(bytes,16*1048576);drawWave(wav);canvas.hidden=false;empty.hidden=true;info.textContent=file.name+' · '+(wav.frames/wav.sampleRate).toFixed(2)+' s · '+wav.sampleRate+' Hz · '+(wav.channels===1?'mono':'stereo')+' · sampled waveform';}
  catch(err){if(token===generation)info.textContent+=' · waveform unavailable: '+err.message;}
 });
 player.addEventListener('error',()=>{if(previewUrl)info.textContent+=' · Browser audition unavailable; WAV processing may still be supported.';});
 window.addEventListener('pagehide',e=>{if(!e.persisted){++generation;resetPreview();}});
}
