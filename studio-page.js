(function studioPage(){
 'use strict';
 const $=id=>document.getElementById(id),nav=['chain','batch','mix','speech'],status=v=>{$('status').textContent=v;};
 const labels={dehum:'De-hum',declick:'De-click',decrackle:'De-crackle',declip:'De-clip',denoise:'Noise profile reduction',deess:'De-ess',dialogue:'Dialogue clarity',tail:'Quiet-tail attenuation','spectral-region':'Spectral region attenuation','reduce-center':'Stereo center reduction'};
 const specs={dehum:[['mainsHz','Mains frequency (50 or 60)',60,50,60,10],['harmonics','Harmonics',4,1,12,1],['q','Notch Q',35,5,100,1]],declick:[['sensitivity','Sensitivity',3,1,8,1]],decrackle:[['sensitivity','Sensitivity',3,1,8,1]],declip:[['clipLevel','Clip level',.98,.1,1,.01],['clipMax','Max plateau samples',32,2,256,1]],denoise:[['noiseStart','Noise start (s)',0,0,600,.01],['noiseEnd','Noise end (s)',.5,.01,600,.01],['maxReductionDb','Maximum reduction (dB)',18,0,40,1]],deess:[['essThreshold','Threshold (dBFS)',-24,-60,0,1],['essReduction','Max reduction (dB)',8,0,24,1]],'spectral-region':[['start','Region start (s)',0,0,600,.01],['end','Region end (s)',1,.01,600,.01],['bandLow','Frequency low (Hz)',500,0,96000,1],['bandHigh','Frequency high (Hz)',4000,1,96000,1],['bandReduction','Attenuation (dB)',18,0,60,1]]};
 let stages=TLStudio.presets['voice-cleanup'].map(s=>({...s})),suggested=[],tracks=[],outputs=[],urls=[],report=null,worker=null,busy=false,epoch=0;
 const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=String(text);if(cls)x.className=cls;return x;};
 const number=(label,value,min,max,step,onChange)=>{const l=node('label',label),i=node('input');i.type='number';i.min=String(min);i.max=String(max);i.step=String(step);i.value=String(value);i.addEventListener('input',()=>onChange(i.value.trim()===''?NaN:Number(i.value)));l.append(i);return l;};
 const check=(label,value,onChange)=>{const l=node('label',undefined,'check'),i=node('input');i.type='checkbox';i.checked=value;i.addEventListener('change',()=>onChange(i.checked));l.append(i,document.createTextNode(label));return l;};
 const button=(label,fn,disabled=false)=>{const b=node('button',label,'secondary');b.disabled=disabled;b.addEventListener('click',fn);return b;};
 function summary(){ $('batch-chain').textContent=stages.map((s,i)=>(i+1)+'. '+labels[s.mode]+' · '+Math.round(s.amount*100)+'%').join('\n')||'No stages configured.'; }
 function renderStages(){
  $('stages').replaceChildren();
  stages.forEach((s,i)=>{
   const card=node('div',undefined,'stage'),head=node('div',undefined,'stage-head'),actions=node('div',undefined,'actions'),fields=node('div',undefined,'fields');
   head.append(node('strong',(i+1)+' / '+labels[s.mode]));
   actions.append(button('Up',()=>{[stages[i-1],stages[i]]=[stages[i],stages[i-1]];renderStages();},i===0),button('Down',()=>{[stages[i+1],stages[i]]=[stages[i],stages[i+1]];renderStages();},i===stages.length-1),button('Remove',()=>{stages.splice(i,1);renderStages();}));head.append(actions);
   fields.append(number('Strength (%)',s.amount*100,0,100,1,v=>{s.amount=v/100;summary();}));
   for(const [key,title,def,min,max,step] of specs[s.mode]||[]){if(s[key]===undefined)s[key]=def;fields.append(number(title,s[key],min,max,step,v=>{s[key]=v;}));}
   card.append(head,fields);$('stages').append(card);
  });
  $('add-stage').disabled=stages.length>=8||busy;summary();if(busy)setBusy(true);
 }
 function renderTracks(){
  $('mix-tracks').replaceChildren();tracks.forEach((t,i)=>{
   const card=node('div',undefined,'track'),fields=node('div',undefined,'fields');card.append(node('strong',String(i+1)+' / '+t.file.name));
   fields.append(number('Gain (dB)',t.gainDb,-60,12,.1,v=>{t.gainDb=v;}),number('Pan (−1 left, +1 right)',t.pan,-1,1,.05,v=>{t.pan=v;}),check('Mute',t.mute,v=>{t.mute=v;}),check('Solo',t.solo,v=>{t.solo=v;}));card.append(fields);$('mix-tracks').append(card);
  });
 }
 function panel(id){for(const n of nav){$('panel-'+n).hidden=n!==id;$('nav-'+n).setAttribute('aria-pressed',String(n===id));}summary();}
 nav.forEach(n=>$('nav-'+n).addEventListener('click',()=>{if(!busy)panel(n);}));
 const fixed=['source','scan','preset','add-mode','load-preset','add-stage','save-preset','preset-file','run-chain','batch-files','batch-confirm','run-batch','mix-files','mix-format','mix-headroom','mix-normalize','run-mix','speech-file','speech-consent','run-speech','clear',...nav.map(n=>'nav-'+n)];
 function setBusy(v){
  busy=v;for(const id of fixed)$(id).disabled=v;
  for(const x of document.querySelectorAll('#stages button,#stages input,#mix-tracks input'))x.disabled=v;
  $('cancel').disabled=!v;$('use-suggestions').disabled=v||!suggested.length;$('add-stage').disabled=v||stages.length>=8;
  $('zip').disabled=v||!outputs.length||outputs.reduce((s,x)=>s+x.blob.size,0)>TLTools.MAX_OUTPUT-65536;$('report').disabled=v||!report;
  if(!v){renderStages();renderTracks();}
 }
 function clear(){for(const url of urls)URL.revokeObjectURL(url);urls=[];outputs=[];report=null;$('outputs').replaceChildren();$('zip').disabled=true;$('report').disabled=true;$('progress').value=0;}
 function save(blob,name){const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 function json(data,name){save(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}),name);}
 function displayOutput(item,original=false){const card=node('div',undefined,'output'),audio=node('audio');audio.controls=true;audio.preload='none';audio.src=URL.createObjectURL(item.blob);urls.push(audio.src);card.append(node('strong',item.name+' · '+(item.blob.size/1048576).toFixed(1)+' MiB'),audio);if(original)card.append(TLTools.resultActions(audio));else{const keep=button('Download WAV',()=>save(item.blob,item.name));keep.className='';card.append(TLTools.resultActions(audio,keep));}$('outputs').append(card);if(!original)TLTools.previewFallback(audio,item.blob);}
 // A changed setting takes the old results away, so nothing out of date is left to save.
 function changed(){if(busy||!outputs.length&&!report)return;clear();status('Settings changed. Run it again to hear and save the new result.');}
 function stop(){epoch++;if(worker)worker.terminate();worker=null;setBusy(false);}
 function launch(type,payload,script='studio-worker.js',original=null){
  if(busy)return;
  if(typeof Worker==='undefined'){status('Use a modern hosted browser with Web Worker support.');return;}
  clear();setBusy(true);status('Starting local job…');const run=++epoch;
  try{
   worker=new Worker(script);
   worker.onmessage=e=>{if(run!==epoch)return;const m=e.data;
    if(m.type==='status'){status(m.message);if(m.max>0){$('progress').max=m.max;$('progress').value=m.progress||0;}else $('progress').removeAttribute('value');}
    else if(m.type==='scan'){suggested=m.report.suggested;$('scan-result').textContent=['Possible clipping plateaus: '+m.report.plateauCandidates,'One-sample spikes (wider clicks are not counted): '+m.report.clickCandidates,...m.report.notes,'Suggested stages: '+(suggested.map(s=>labels[s.mode]).join(' → ')||'none')].join('\n');report={operation:'scan',...m.report};status('Scan complete. No audio changed.');$('progress').max=1;$('progress').value=1;stop();}
    else if(m.type==='done'){outputs=m.outputs;report={app:'Tone Legion AudioToolkit',version:'0.9.0',...m.meta};if(original)displayOutput({name:'Original · '+original.name,blob:original},true);outputs.forEach(x=>displayOutput(x));status(m.meta.files?[m.meta.successful+' / '+m.meta.total+' files rendered.',...m.meta.files.map(f=>f.ok?f.source+' → '+f.output+(f.loweredNote?' · '+f.loweredNote:''):f.source+' · ERROR: '+f.error)].join('\n'):[outputs.length+' output(s) ready.',m.meta.note||'Review the result before using it.'].join('\n'));$('progress').max=1;$('progress').value=1;stop();}
    else if(m.type==='error'){status('Error: '+m.message);stop();}
   };
   worker.onerror=e=>{if(run!==epoch)return;status('Worker failed: '+(e.message||'unsupported browser or insufficient memory'));stop();};
   worker.postMessage({type,...payload});
  }catch(e){status('Error: '+e.message);stop();}
 }
 function safe(fn){return ()=>{try{fn();}catch(e){status('Error: '+e.message);}};}
 $('source').addEventListener('change',()=>{suggested=[];$('use-suggestions').disabled=true;$('scan-result').textContent='New source selected. Scan to obtain suggestions.';});
 $('scan').addEventListener('click',safe(()=>{const file=$('source').files[0];if(!file)throw Error('Select a WAV first.');suggested=[];$('use-suggestions').disabled=true;launch('scan',{file});}));
 $('use-suggestions').addEventListener('click',()=>{if(suggested.length){stages=suggested.map(s=>({...s}));renderStages();status('Suggestions loaded. Review settings before rendering.');}});
 $('load-preset').addEventListener('click',()=>{stages=TLStudio.presets[$('preset').value].map(s=>({...s}));renderStages();});
 $('add-stage').addEventListener('click',()=>{if(stages.length<8){stages.push({mode:$('add-mode').value,amount:.65});renderStages();}});
 $('save-preset').addEventListener('click',safe(()=>json({version:1,stages:TLStudio.validateChain(stages)},'tone-legion-repair-preset.json')));
 $('preset-file').addEventListener('change',async()=>{try{const f=$('preset-file').files[0];if(!f)return;if(f.size>65536)throw Error('Preset exceeds 64 KiB.');const data=JSON.parse(await f.text());if(data?.version!==1)throw Error('Unsupported preset version.');stages=TLStudio.validateChain(data.stages);renderStages();status('Preset loaded. Check settings for this source.');}catch(e){status('Preset error: '+e.message);}finally{$('preset-file').value='';}});
 $('run-chain').addEventListener('click',safe(()=>{const file=$('source').files[0];if(!file)throw Error('Select a source WAV.');launch('chain',{file,stages:TLStudio.validateChain(stages)},'studio-worker.js',file);}));
 $('run-batch').addEventListener('click',safe(()=>{if(!$('batch-confirm').checked)throw Error('Confirm the chain is appropriate for these files.');const files=Array.from($('batch-files').files);if(!files.length)throw Error('Select WAV files.');launch('batch',{files,stages:TLStudio.validateChain(stages)});}));
 $('mix-files').addEventListener('change',()=>{tracks=Array.from($('mix-files').files).map(file=>({file,gainDb:0,pan:0,mute:false,solo:false}));renderTracks();});
 $('run-mix').addEventListener('click',safe(()=>{if(!tracks.length||tracks.length>8)throw Error('Choose 1–8 aligned stems.');const raw=$('mix-headroom').value;if(!raw.trim())throw Error('Enter a peak ceiling.');launch('mix',{tracks,options:{format:$('mix-format').value,headroomDb:Number(raw),normalize:$('mix-normalize').checked}});}));
 $('run-speech').addEventListener('click',safe(()=>{const file=$('speech-file').files[0];if(!file||!$('speech-consent').checked)throw Error('Select a speech WAV and explicitly allow the runtime download.');launch('run',{file},'speech-worker.js',file);}));
 $('cancel').addEventListener('click',()=>{if(busy){stop();clear();status('Cancelled. No source files modified.');}});
 $('clear').addEventListener('click',()=>{if(!busy){clear();status('Results cleared.');}});
 $('zip').addEventListener('click',async()=>{if(busy||!outputs.length)return;setBusy(true);$('cancel').disabled=true;try{const entries=[];for(const x of outputs)entries.push({name:x.name,buffer:await x.blob.arrayBuffer()});save(new Blob([TLTools.zipStore(entries)],{type:'application/zip'}),'restoration-job.zip');}catch(e){status('ZIP unavailable: '+e.message);}finally{setBusy(false);}});
 $('report').addEventListener('click',()=>{if(report)json(report,'restoration-job-report.json');});
 for(const id of ['panel-chain','panel-batch','panel-mix','panel-speech'])for(const type of ['input','change'])$(id).addEventListener(type,changed);
 for(const id of ['stages','load-preset','add-stage','use-suggestions'])$(id).addEventListener('click',event=>{if(id!=='stages'||event.target.tagName==='BUTTON')changed();});
 renderStages();renderTracks();
})();
