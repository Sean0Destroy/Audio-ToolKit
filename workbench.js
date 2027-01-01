/* Browser workbench; all processing is local. */
(function initWorkbench(){
  'use strict';
  const ids=['signal','loudness','ir','batch','midi','session','bench','restore'];
  const e=id=>document.getElementById(id),value=id=>e(id).value,num=id=>{const v=value(id);if(!String(v).trim()||!Number.isFinite(Number(v)))throw Error('Enter a valid number.');return Number(v);},checked=id=>e(id).checked;
  const fmt=(n,unit='')=>n===null?'N/A':Number(n).toFixed(2)+(unit?' '+unit:'');
  const save=(data,name,type)=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
  const json=(data,name)=>save(JSON.stringify(data,null,2)+'\n',name,'application/json');
  const show=(id,lines)=>{e(id).textContent=Array.isArray(lines)?lines.join('\n'):String(lines);};
  function panel(id){for(const n of ids){e('tool-'+n).hidden=n!==id;e('nav-'+n).setAttribute('aria-pressed',String(n===id));}if(id==='signal'&&current){renderWave(current.result);advancedUI.plot(current.result);}}
  for(const id of ids)e('nav-'+id).addEventListener('click',()=>panel(id));
  async function read(file){if(!file)throw Error('Select a WAV file first.');if(file.size>TLAudio.MAX_BYTES)throw Error('File exceeds 128 MiB.');return file.arrayBuffer();}
  // While a job runs its settings are held, so a result always matches what is on the screen.
  function run(button,output,fn){e(button).addEventListener('click',async()=>{if(e(button).disabled)return;e(button).disabled=true;const held=[...(e(button).closest?.('section')?.querySelectorAll('input,select')||[])].filter(x=>!x.disabled);for(const x of held)x.disabled=true;show(output,'Working locally…');try{await fn();}catch(err){show(output,'Error: '+(err.message||String(err)));}finally{e(button).disabled=false;for(const x of held)x.disabled=false;}});}
  // A changed setting takes the old result away, so nothing out of date is left to save.
  const changed=(fields,drop)=>{for(const id of fields)for(const type of ['input','change'])e(id).addEventListener(type,drop);};
  let lastLoud=null,lastIR=null,lastBatch=null,lastSession=null;
  run('loud-run','loud-result',async()=>{
    lastLoud=null;e('loud-save').disabled=true;
    const f=e('loud-file').files[0],wantPeak=checked('loud-peak'),b=await read(f),l=TLTools.loudness(b),p=wantPeak?TLTools.interpolatedPeak(b):null;
    lastLoud={app:'Tone Legion AudioToolkit',version:'0.9.0',file:f.name,loudness:l,interpolatedPeak:p};
    show('loud-result',[f.name,l.available?'Integrated: '+fmt(l.integratedLufs,'LUFS')+' | Momentary max: '+fmt(l.maxMomentaryLufs,'LUFS')+' | Short-term max: '+fmt(l.maxShortTermLufs,'LUFS'):l.reason,l.available?'Accepted 400 ms blocks: '+l.acceptedBlocks+' / '+l.total400msBlocks:'',p?(p.available?'Estimated peak: '+fmt(p.estimatedPeakDbtp,'dBTP (estimate)'):p.reason):'Peak estimate not requested.','Development preview; not conformance certified.'].filter(Boolean));e('loud-save').disabled=false;
  });
  e('loud-save').addEventListener('click',()=>{if(lastLoud)json(lastLoud,'loudness-report.json');});
  changed(['loud-file','loud-peak'],()=>{if(!lastLoud)return;lastLoud=null;e('loud-save').disabled=true;show('loud-result','Settings changed. Analyze again.');});
  function plotIR(r){
    const c=e('ir-response');c.hidden=false;const scale=window.devicePixelRatio||1,w=Math.max(100,c.clientWidth),h=c.clientHeight||240;c.width=Math.round(w*scale);c.height=Math.round(h*scale);
    const ctx=c.getContext('2d');ctx.scale(scale,scale);
    let top=0;for(const response of r.responses)for(const v of response)if(v!==null)top=Math.max(top,v);top=Math.ceil(top/10)*10;const bottom=top-90,l=42,ww=Math.max(1,w-l-12),hh=h-32,hi=r.sampleRate/2,lo=Math.min(Math.max(20,r.binHz),hi/2);
    const x=f=>l+ww*Math.log(f/lo)/Math.log(hi/lo),y=v=>12+hh*(top-Math.max(bottom,Math.min(top,v)))/90;
    ctx.font='10px monospace';
    for(let v=top;v>=bottom;v-=15){ctx.strokeStyle='#344148';ctx.beginPath();ctx.moveTo(l,y(v));ctx.lineTo(l+ww,y(v));ctx.stroke();ctx.fillStyle='#a1aab6';ctx.fillText(String(v),3,y(v)+3);}
    let previous=-100;
    for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){if(f<lo||f>hi)continue;const xx=x(f);if(xx-previous<32||xx>w-23)continue;previous=xx;ctx.fillStyle='#a1aab6';ctx.fillText(f>=1000?f/1000+'k':String(f),xx-8,h-4);}
    r.responses.forEach((a,ch)=>{ctx.strokeStyle=ch?'#70a7d5':'#8be2c9';ctx.beginPath();let begun=false;for(let k=1;k<a.length;k++){const f=k*r.binHz;if(f<lo)continue;const xx=x(f),yy=y(a[k]===null?bottom:a[k]);if(begun)ctx.lineTo(xx,yy);else{ctx.moveTo(xx,yy);begun=true;}}if(begun)ctx.stroke();});
  }
  const irPlayer=document.createElement('audio'),irPreview=TLTools.previewButton(irPlayer);let irUrl=null;
  e('ir-wav').before(irPreview);e('ir-wav').parentElement.after(irPlayer);
  function dropIR(){lastIR=null;e('ir-wav').disabled=true;e('ir-csv').disabled=true;e('ir-response').hidden=true;irPlayer.pause();irPlayer.removeAttribute('src');irPlayer.load();TLTools.previewFallback(irPlayer,null);if(irUrl)URL.revokeObjectURL(irUrl);irUrl=null;irPreview.hidden=true;}
  dropIR();
  changed(['ir-file','ir-leading','ir-trailing','ir-threshold','ir-normalize','ir-target'],()=>{if(!lastIR)return;dropIR();show('ir-result','Settings changed. Prepare the response again.');});
  run('ir-run','ir-result',async()=>{
    dropIR();e('ir-wav').disabled=true;e('ir-csv').disabled=true;e('ir-response').hidden=true;
    const options={trimLeading:checked('ir-leading'),trimTrailing:checked('ir-trailing'),thresholdDb:num('ir-threshold'),normalizeDb:checked('ir-normalize')?num('ir-target'):null},f=e('ir-file').files[0],b=await read(f),r=TLTools.irLab(b,options);
    lastIR=r;show('ir-result',[f.name,'Source: '+r.sourceFrames+' frames | Peak at '+fmt(r.peakTimeMs,'ms'),'Prepared: '+r.frames+' frames | '+r.sampleRate+' Hz | '+r.channels+' channel(s)','Trimmed start/end: '+r.trimmedStartFrames+' / '+r.trimmedEndFrames+' frames','Gain: '+fmt(r.appliedGainDb,'dB')+' | Out-of-range output samples: '+r.output.outOfRangeSamples,'Ready. Nothing is saved yet.']);plotIR(r);e('ir-wav').disabled=false;e('ir-csv').disabled=false;
    const blob=new Blob([r.output.buffer],{type:'audio/wav'});irUrl=URL.createObjectURL(blob);irPlayer.src=irUrl;TLTools.previewFallback(irPlayer,blob);irPreview.hidden=false;
  });
  e('ir-wav').addEventListener('click',()=>{if(lastIR)save(lastIR.output.buffer,'prepared-ir.wav','audio/wav');});
  e('ir-csv').addEventListener('click',()=>{if(!lastIR)return;const r=lastIR,lines=[r.channels===1?'frequency_hz,mono_magnitude_db':'frequency_hz,left_magnitude_db,right_magnitude_db'];for(let k=0;k<r.responses[0].length;k++)lines.push([(k*r.binHz).toFixed(6),...r.responses.map(a=>a[k]===null?'':a[k].toFixed(6))].join(','));save(lines.join('\n')+'\n','ir-response.csv','text/csv');});
  window.addEventListener('resize',()=>{if(lastIR&&!e('tool-ir').hidden)plotIR(lastIR);});
  e('nav-ir').addEventListener('click',()=>{if(lastIR)plotIR(lastIR);});
  let batchUrls=[];
  function dropBatch(){lastBatch=null;e('batch-save').disabled=true;e('batch-report').disabled=true;for(const url of batchUrls)URL.revokeObjectURL(url);batchUrls=[];e('batch-outputs').replaceChildren();}
  changed(['batch-files','batch-format','batch-channels','batch-normalize','batch-target'],()=>{if(!lastBatch)return;dropBatch();show('batch-result','Settings changed. Convert the files again.');});
  run('batch-run','batch-result',async()=>{
    dropBatch();
    const files=Array.from(e('batch-files').files||[]);if(!files.length||files.length>32)throw Error('Select 1–32 WAV files.');if(files.reduce((s,f)=>s+f.size,0)>TLAudio.MAX_BYTES)throw Error('Total input exceeds 128 MiB.');
    const options={format:value('batch-format'),channelMode:value('batch-channels'),normalizeDb:checked('batch-normalize')?num('batch-target'):null},entries=[],report=[];let total=0;
    for(let i=0;i<files.length;i++){const f=files[i];show('batch-result','Converting '+(i+1)+' / '+files.length+'…');try{const r=TLTools.convert(await read(f),options),base=f.name.replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,80)||'audio',name=String(i+1).padStart(2,'0')+'-'+base+(r.format.startsWith('aiff')?'.aiff':'.wav');if(total+r.buffer.byteLength>TLTools.MAX_OUTPUT-65536)throw Error('Batch output limit reached.');total+=r.buffer.byteLength;entries.push({name,buffer:r.buffer});const {buffer,...metadata}=r;report.push({file:f.name,output:name,ok:true,...metadata});}catch(err){report.push({file:f.name,ok:false,error:err.message||String(err)});}}
    lastBatch={entries,report:{app:'Tone Legion AudioToolkit',version:'0.9.0',options,files:report}};e('batch-report').disabled=false;e('batch-save').disabled=!entries.length;
    for(const entry of entries){const card=document.createElement('div');card.className='restore-output';const label=document.createElement('strong');label.textContent=entry.name;const blob=new Blob([entry.buffer],{type:entry.name.endsWith('.aiff')?'audio/aiff':'audio/wav'}),player=document.createElement('audio');player.controls=true;player.src=URL.createObjectURL(blob);batchUrls.push(player.src);card.append(label,player,TLTools.resultActions(player));e('batch-outputs').append(card);TLTools.previewFallback(player,blob);}
    show('batch-result',[entries.length+' / '+files.length+' converted. Originals unchanged.',...report.map(r=>r.ok?r.file+' → '+r.output+' | gain '+fmt(r.appliedGainDb,'dB')+' | out of range: '+r.outOfRangeSamples:r.file+' — ERROR: '+r.error)]);
  });
  e('batch-save').addEventListener('click',()=>{if(!lastBatch||!lastBatch.entries.length)return;try{save(TLTools.zipStore(lastBatch.entries),'audiotoolkit-batch.zip','application/zip');}catch(err){show('batch-result','ZIP error: '+err.message);}});
  e('batch-report').addEventListener('click',()=>{if(lastBatch)json(lastBatch.report,'batch-report.json');});
  let lastMidi=null;
  function dropMidi(){lastMidi=null;e('midi-save').disabled=true;e('midi-roll').hidden=true;e('midi-note').hidden=true;}
  // This site has no drum sounds, so the notes are shown instead of played: one row per drum, time from left to right.
  function drawMidi(r){
    const names={36:'Kick',38:'Snare',42:'Hi-hat'},rows=[...new Set(r.hits.map(h=>h.note))].sort((a,b)=>b-a),c=e('midi-roll'),left=54,row=28;
    c.hidden=false;const w=Math.max(280,c.clientWidth||600),h=rows.length*row,scale=window.devicePixelRatio||1;c.width=Math.round(w*scale);c.height=Math.round(h*scale);c.style.height=h+'px';
    const x=c.getContext('2d');x.scale(scale,scale);x.font='12px system-ui';x.textBaseline='middle';
    for(let bar=0;bar<=r.bars;bar++){x.fillStyle='#344148';x.fillRect(left+(w-left-1)*bar/r.bars,0,1,h);}
    rows.forEach((note,i)=>{x.fillStyle='#a1aab6';x.fillText(names[note]||String(note),4,i*row+row/2);x.fillStyle='#8be2c9';for(const hit of r.hits)if(hit.note===note)x.fillRect(left+(w-left-1)*hit.tick/r.totalTicks,i*row+6,Math.max(2,(w-left)*60/r.totalTicks),row-12);});
    const seconds=r.bars*r.numerator*(4/r.denominator)*60/r.bpm;
    e('midi-note').textContent=r.notes+' notes over '+r.bars+(r.bars===1?' bar':' bars')+', '+seconds.toFixed(1)+' seconds. This page cannot play MIDI; the picture shows the notes.';e('midi-note').hidden=false;
  }
  e('midi-save').addEventListener('click',()=>{if(lastMidi)save(lastMidi.buffer,'tone-legion-'+lastMidi.style+'-'+lastMidi.bpm+'bpm.mid','audio/midi');});
  changed(['midi-bpm','midi-bars','midi-meter','midi-style','midi-seed','midi-human'],()=>{if(!lastMidi)return;dropMidi();show('midi-result','Settings changed. Generate again.');});
  run('midi-run','midi-result',async()=>{
    dropMidi();
    const [numerator,denominator]=value('midi-meter').split('/').map(Number),r=TLTools.midiForge({bpm:num('midi-bpm'),bars:num('midi-bars'),numerator,denominator,style:value('midi-style'),seed:num('midi-seed'),humanize:num('midi-human')});
    lastMidi=r;drawMidi(r);e('midi-save').disabled=false;show('midi-result',[r.notes+' drum notes | '+r.bars+' bars | '+r.numerator+'/'+r.denominator+' | '+r.bpm+' BPM','Style: '+r.style+' | Seed: '+r.seed+' | Humanization: '+r.humanize+' ticks','MIDI ready. Nothing is saved yet. It is made for a drum instrument.']);
  });
  run('session-run','session-result',async()=>{
    lastSession=null;e('session-save').disabled=true;const files=Array.from(e('session-files').files||[]);if(!files.length)throw Error('Select a nonempty directory in a supported browser.');
    if(files.some(f=>!f.webkitRelativePath||!f.webkitRelativePath.includes('/')))throw Error('Folder relative paths are unavailable in this browser.');
    const roots=new Set(files.map(f=>f.webkitRelativePath.split('/')[0]));if(roots.size!==1)throw Error('Select one session root at a time.');
    const entries=files.map(f=>({path:f.webkitRelativePath.split('/').slice(1).join('/'),size:f.size})),r=TLTools.sessionDoctor(entries,value('session-manifest'));lastSession={app:'Tone Legion AudioToolkit',version:'0.9.0',...r};
    show('session-result',[r.fileCount+' files | '+r.audioFileCount+' recognized audio files | '+fmt(r.totalBytes/1048576,'MiB'),'Expected found: '+r.found.length+' | Missing: '+r.missing.length+' | Case mismatch: '+r.caseMismatches.length,'Repeated basenames: '+r.duplicateBasenames.length+' | Case collisions: '+r.caseCollisions.length+' | Empty files: '+r.zeroByteFiles.length,'Invalid paths: '+(r.invalidExpected.length+r.invalidInventory.length),...r.missing.slice(0,20).map(p=>'Missing: '+p),...r.caseMismatches.slice(0,20).map(x=>'Case: '+x.expected+' → '+x.candidates.join(', ')),...r.zeroByteFiles.slice(0,20).map(p=>'Empty: '+p),'The full inventory has the details. No file contents read.']);e('session-save').disabled=false;
  });
  e('session-save').addEventListener('click',()=>{if(lastSession)json(lastSession,'session-inventory.json');});
  changed(['session-files','session-manifest'],()=>{if(!lastSession)return;lastSession=null;e('session-save').disabled=true;show('session-result','Settings changed. Check the inventory again.');});
  (function attachBench(){
 let report=null;
 function lines(r){
  return [r.kind==='browser-dsp'?'Browser DSP / '+r.workload:'Imported native effect / '+r.plugin,r.sample_rate+' Hz | '+r.block_size+' frames | '+r.channels+' channel(s) | '+r.calls+' measured calls','Block budget: '+fmt(r.budget_ms,'ms'),'Mean: '+fmt(r.mean_ms,'ms')+' | Median: '+fmt(r.median_ms,'ms'),'P95: '+fmt(r.p95_ms,'ms')+' | P99: '+fmt(r.p99_ms,'ms')+' | Max: '+fmt(r.max_ms,'ms'),'Mean / P95 budget: '+fmt(r.mean_budget_percent,'%')+' / '+fmt(r.p95_budget_percent,'%'),'Calls over budget: '+r.calls_over_budget,r.kind==='browser-dsp'?'Zero-duration readings: '+r.zero_duration_calls:'Output frames: '+r.output_frames+' | Nonfinite output calls: '+r.nonfinite_output_calls,r.note];
 }
 run('bench-run','bench-result',async()=>{
  report=null;e('bench-save').disabled=true;
  const options={workload:value('bench-workload'),rate:num('bench-rate'),block:num('bench-block'),channels:num('bench-channels'),calls:num('bench-calls'),warmup:num('bench-warmup')};
  await new Promise(resolve=>setTimeout(resolve,0));
  const r=TLTools.browserBench(options);
  report={app:'Tone Legion AudioToolkit',version:'0.9.0',...r};
  show('bench-result',lines(r));e('bench-save').disabled=false;
 });
 e('bench-save').addEventListener('click',()=>{if(report)json(report,'browser-dsp-benchmark.json');});
 changed(['bench-workload','bench-rate','bench-block','bench-channels','bench-calls','bench-warmup'],()=>{if(!report)return;report=null;e('bench-save').disabled=true;show('bench-result','Settings changed. Run the benchmark again.');});
 run('bench-import','bench-import-result',async()=>{
  const f=e('bench-import-file').files[0];if(!f)throw Error('Select a native PluginBench JSON file.');if(f.size>1048576)throw Error('Report exceeds 1 MiB.');
  show('bench-import-result',lines(TLTools.readBenchReport(JSON.parse(await f.text()))));
 });
})();
(function attachRestore(){
 let result=null,urls=[],worker=null,rejectWork=null,spec=null,selection=null;
 const matrix=['reduce-center','center-only','mid-side','denoise'];
 const rows={dehum:['hum','harm','q'],declick:['sens'],decrackle:['sens'],declip:['clip','clipmax'],deess:['ess','essmax'],'spectral-region':['t0','t1','f0','f1','band']};
 const allRows=Object.values(rows).flat();
 const setMode=()=>{const m=value('restore-mode'),noise=m==='denoise';for(const id of ['restore-max','restore-start','restore-end'])e(id).disabled=!noise;e('restore-amount').disabled=m==='center-only'||m==='mid-side';for(const id of new Set(allRows))e('restore-'+id+'-row').hidden=!(rows[m]||[]).includes(id);e('restore-spectrogram-panel').hidden=m!=='spectral-region';};
 function clear(){for(const url of urls)URL.revokeObjectURL(url);urls=[];result=null;e('restore-outputs').replaceChildren();e('restore-zip').disabled=true;}
 function stop(){if(worker)worker.terminate();worker=null;if(rejectWork){const fn=rejectWork;rejectWork=null;fn(Error('Processing cancelled.'));}}
 function process(buffer,method,options){
  if(typeof Worker==='undefined'||typeof Blob==='undefined')return Promise.resolve(TLTools[method](buffer,options));
  let url;try{const code=e('restore-analyzer-source').textContent+'\n'+e('restore-tools-source').textContent+"\nself.onmessage=e=>{try{const {method,buffer,options}=e.data;const r=self.TLTools[method](buffer,options);self.postMessage({result:r},r.outputs?r.outputs.map(x=>x.buffer):r.pixels?[r.pixels.buffer]:[]);}catch(err){self.postMessage({error:String(err.message||err)});}};";url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));worker=new Worker(url);URL.revokeObjectURL(url);}catch(err){if(url)URL.revokeObjectURL(url);worker=null;return Promise.resolve(TLTools[method](buffer,options));}
  e('restore-cancel').disabled=false;
  return new Promise((resolve,reject)=>{rejectWork=reject;function done(){if(worker)worker.terminate();worker=null;rejectWork=null;e('restore-cancel').disabled=true;}worker.onmessage=event=>{done();event.data.error?reject(Error(event.data.error)):resolve(event.data.result);};worker.onerror=event=>{done();reject(Error(event.message||'Background worker failed. Try a modern browser.'));};worker.postMessage({method,buffer,options},[buffer]);});
 }
 e('restore-cancel').addEventListener('click',()=>{stop();e('restore-cancel').disabled=true;});
 e('restore-mode').addEventListener('change',setMode);setMode();
 e('restore-file').addEventListener('change',()=>{spec=null;selection=null;e('restore-spec-info').textContent='Analyze the new source before selecting a region.';const c=e('restore-spectrogram');c.getContext('2d').clearRect(0,0,c.width,c.height);});
 e('restore-clear').addEventListener('click',()=>{if(e('restore-run').disabled||e('restore-spec').disabled)return;clear();show('restore-result','Results cleared.');});
 const outdated=()=>{if(!result||e('restore-run').disabled)return;clear();show('restore-result','Settings changed. Process the file again.');};
 for(const id of ['file','mode','amount','max','start','end',...new Set(allRows)])for(const type of ['input','change'])e('restore-'+id)?.addEventListener(type,outdated);
 function drawSpec(){
  if(!spec)return;const c=e('restore-spectrogram'),ctx=c.getContext('2d');c.width=spec.columns;c.height=spec.rows;const img=ctx.createImageData(c.width,c.height);for(let i=0;i<spec.pixels.length;i++){const v=spec.pixels[i]/255;img.data[i*4]=Math.round(255*Math.max(0,(v-.55)*2.2));img.data[i*4+1]=Math.round(225*Math.min(1,v*1.4));img.data[i*4+2]=Math.round(65+160*v);img.data[i*4+3]=255;}ctx.putImageData(img,0,0);if(selection){ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.strokeRect(Math.min(selection.x,selection.x2)*c.width,Math.min(selection.y,selection.y2)*c.height,Math.abs(selection.x2-selection.x)*c.width,Math.abs(selection.y2-selection.y)*c.height);}
 }
 function coord(event){const r=e('restore-spectrogram').getBoundingClientRect();return {x:Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(event.clientY-r.top)/r.height))};}
 const canvas=e('restore-spectrogram');let dragging=false;
 canvas.addEventListener('pointerdown',event=>{if(!spec)return;const p=coord(event);selection={...p,x2:p.x,y2:p.y};dragging=true;canvas.setPointerCapture(event.pointerId);drawSpec();});
 canvas.addEventListener('pointermove',event=>{if(!dragging)return;const p=coord(event);selection.x2=p.x;selection.y2=p.y;drawSpec();});
 canvas.addEventListener('pointerup',event=>{if(!dragging)return;dragging=false;const p=coord(event);selection.x2=p.x;selection.y2=p.y;e('restore-t0').value=(Math.min(selection.x,selection.x2)*spec.durationSeconds).toFixed(3);e('restore-t1').value=(Math.max(selection.x,selection.x2)*spec.durationSeconds).toFixed(3);e('restore-f0').value=Math.round((1-Math.max(selection.y,selection.y2))*spec.nyquistHz);e('restore-f1').value=Math.round((1-Math.min(selection.y,selection.y2))*spec.nyquistHz);drawSpec();outdated();});
 canvas.addEventListener('pointercancel',()=>{dragging=false;selection=null;drawSpec();});
 run('restore-spec','restore-spec-info',async()=>{if(e('restore-run').disabled)throw Error('Wait for current repair or cancel it.');e('restore-run').disabled=true;try{const f=e('restore-file').files[0];spec=await process(await read(f),'spectrogramPreview',{});selection=null;drawSpec();e('restore-t0').value='0';e('restore-t1').value=String(spec.durationSeconds);e('restore-f0').value='0';e('restore-f1').value=String(spec.nyquistHz);show('restore-spec-info',[spec.note,spec.durationSeconds.toFixed(3)+' s | 0–'+spec.nyquistHz+' Hz. Drag to select.']);}finally{e('restore-run').disabled=false;e('restore-cancel').disabled=true;}});
 run('restore-run','restore-result',async()=>{
  if(e('restore-spec').disabled)throw Error('Wait for spectrogram analysis.');e('restore-spec').disabled=true;clear();
  try{const f=e('restore-file').files[0],mode=value('restore-mode'),options={mode,amount:mode==='center-only'||mode==='mid-side'?1:num('restore-amount')/100};
  if(mode==='denoise')Object.assign(options,{noiseStart:num('restore-start'),noiseEnd:num('restore-end'),maxReductionDb:num('restore-max')});
  if(mode==='dehum')Object.assign(options,{mainsHz:num('restore-hum'),harmonics:num('restore-harm'),q:num('restore-q')});
  if(mode==='declick'||mode==='decrackle')options.sensitivity=num('restore-sens');
  if(mode==='declip')Object.assign(options,{clipLevel:num('restore-clip'),clipMax:num('restore-clipmax'),fit:true});
  if(mode==='deess')Object.assign(options,{essThreshold:num('restore-ess'),essReduction:num('restore-essmax')});
  if(mode==='spectral-region')Object.assign(options,{start:num('restore-t0'),end:num('restore-t1'),bandLow:num('restore-f0'),bandHigh:num('restore-f1'),bandReduction:num('restore-band')});
  const r=await process(await read(f),matrix.includes(mode)?'restore':'repair',options);result=r;
  const all=[{name:'Original (audition)',blob:f,original:true},...r.outputs];
  for(const item of all){const card=document.createElement('div');card.className='restore-output';const label=document.createElement('strong');label.textContent=item.name+(item.original?'':' · float32 WAV');const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=URL.createObjectURL(item.blob||new Blob([item.buffer],{type:'audio/wav'}));urls.push(player.src);card.append(label);card.append(player);if(!item.original){const download=document.createElement('button');download.textContent='Download '+item.name+'.wav';download.addEventListener('click',()=>save(item.buffer,item.name+'.wav','audio/wav'));card.append(TLTools.resultActions(player,download));}e('restore-outputs').append(card);if(!item.original)TLTools.previewFallback(player,new Blob([item.buffer],{type:'audio/wav'}));}
  const bytes=r.outputs.reduce((s,o)=>s+o.buffer.byteLength,0);e('restore-zip').disabled=bytes>TLTools.MAX_OUTPUT-65536;
  show('restore-result',[f.name,r.outputs.length+' output(s) | '+r.sampleRate+' Hz | '+r.channels+' channel(s)',r.note,r.edits!==undefined?'Interpolated sample events: '+r.edits+' | skipped clipped runs: '+r.skipped:'','Out-of-range output samples: '+r.outputs.reduce((s,o)=>s+o.outOfRangeSamples,0),e('restore-zip').disabled?'Too large for one ZIP: save the files one at a time.':'Ready. Nothing is saved yet.'].filter(Boolean));
  }finally{e('restore-spec').disabled=false;e('restore-cancel').disabled=true;}
 });
 e('restore-zip').addEventListener('click',()=>{if(!result)return;try{save(TLTools.zipStore(result.outputs.map(o=>({name:o.name+'.wav',buffer:o.buffer}))), 'restoration-outputs.zip','application/zip');}catch(err){show('restore-result','ZIP error: '+err.message);}});
})();
})();
