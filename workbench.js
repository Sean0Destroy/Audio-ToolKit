/* Browser workbench; all processing is local. */
(function initWorkbench(){
  'use strict';
  const ids=['signal','loudness','ir','batch','midi','session','bench','restore'];
  const e=id=>document.getElementById(id),value=id=>e(id).value,num=id=>{const v=value(id);if(!String(v).trim()||!Number.isFinite(Number(v)))throw Error('Enter a valid number.');return Number(v);},checked=id=>e(id).checked;
  const fmt=(n,unit='')=>n===null?'N/A':Number(n).toFixed(2)+(unit?' '+unit:'');
  const save=(data,name,type)=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const json=(data,name)=>save(JSON.stringify(data,null,2)+'\n',name,'application/json');
  const show=(id,lines)=>{e(id).textContent=Array.isArray(lines)?lines.join('\n'):String(lines);};
  function panel(id){for(const n of ids){e('tool-'+n).hidden=n!==id;e('nav-'+n).setAttribute('aria-pressed',String(n===id));}if(id==='signal'&&current){renderWave(current.result);advancedUI.plot(current.result);}}
  for(const id of ids)e('nav-'+id).addEventListener('click',()=>panel(id));
  async function read(file){if(!file)throw Error('Select a WAV file first.');if(file.size>TLAudio.MAX_BYTES)throw Error('File exceeds 128 MiB.');return file.arrayBuffer();}
  function run(button,output,fn){e(button).addEventListener('click',async()=>{if(e(button).disabled)return;e(button).disabled=true;show(output,'Working locally…');try{await fn();}catch(err){show(output,'Error: '+(err.message||String(err)));}finally{e(button).disabled=false;}});}
  let lastLoud=null,lastIR=null,lastBatch=null,lastSession=null;
  run('loud-run','loud-result',async()=>{
    lastLoud=null;e('loud-save').disabled=true;
    const f=e('loud-file').files[0],wantPeak=checked('loud-peak'),b=await read(f),l=TLTools.loudness(b),p=wantPeak?TLTools.interpolatedPeak(b):null;
    lastLoud={app:'Tone Legion AudioToolkit',version:'0.4.0',file:f.name,loudness:l,interpolatedPeak:p};
    show('loud-result',[f.name,l.available?'Integrated: '+fmt(l.integratedLufs,'LUFS')+' | Momentary max: '+fmt(l.maxMomentaryLufs,'LUFS')+' | Short-term max: '+fmt(l.maxShortTermLufs,'LUFS'):l.reason,l.available?'Accepted 400 ms blocks: '+l.acceptedBlocks+' / '+l.total400msBlocks:'',p?(p.available?'Estimated peak: '+fmt(p.estimatedPeakDbtp,'dBTP (estimate)'):p.reason):'Peak estimate not requested.','Development preview; not conformance certified.'].filter(Boolean));e('loud-save').disabled=false;
  });
  e('loud-save').addEventListener('click',()=>{if(lastLoud)json(lastLoud,'loudness-report.json');});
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
  run('ir-run','ir-result',async()=>{
    lastIR=null;e('ir-wav').disabled=true;e('ir-csv').disabled=true;e('ir-response').hidden=true;
    const options={trimLeading:checked('ir-leading'),trimTrailing:checked('ir-trailing'),thresholdDb:num('ir-threshold'),normalizeDb:checked('ir-normalize')?num('ir-target'):null},f=e('ir-file').files[0],b=await read(f),r=TLTools.irLab(b,options);
    lastIR=r;show('ir-result',[f.name,'Source: '+r.sourceFrames+' frames | Peak at '+fmt(r.peakTimeMs,'ms'),'Prepared: '+r.frames+' frames | '+r.sampleRate+' Hz | '+r.channels+' channel(s)','Trimmed start/end: '+r.trimmedStartFrames+' / '+r.trimmedEndFrames+' frames','Gain: '+fmt(r.appliedGainDb,'dB')+' | Out-of-range output samples: '+r.output.outOfRangeSamples,'Ready to save a new WAV or frequency-response CSV.']);plotIR(r);e('ir-wav').disabled=false;e('ir-csv').disabled=false;
  });
  e('ir-wav').addEventListener('click',()=>{if(lastIR)save(lastIR.output.buffer,'prepared-ir.wav','audio/wav');});
  e('ir-csv').addEventListener('click',()=>{if(!lastIR)return;const r=lastIR,lines=[r.channels===1?'frequency_hz,mono_magnitude_db':'frequency_hz,left_magnitude_db,right_magnitude_db'];for(let k=0;k<r.responses[0].length;k++)lines.push([(k*r.binHz).toFixed(6),...r.responses.map(a=>a[k]===null?'':a[k].toFixed(6))].join(','));save(lines.join('\n')+'\n','ir-response.csv','text/csv');});
  window.addEventListener('resize',()=>{if(lastIR&&!e('tool-ir').hidden)plotIR(lastIR);});
  e('nav-ir').addEventListener('click',()=>{if(lastIR)plotIR(lastIR);});
  run('batch-run','batch-result',async()=>{
    lastBatch=null;e('batch-save').disabled=true;e('batch-report').disabled=true;
    const files=Array.from(e('batch-files').files||[]);if(!files.length||files.length>32)throw Error('Select 1–32 WAV files.');if(files.reduce((s,f)=>s+f.size,0)>TLAudio.MAX_BYTES)throw Error('Total input exceeds 128 MiB.');
    const options={format:value('batch-format'),channelMode:value('batch-channels'),normalizeDb:checked('batch-normalize')?num('batch-target'):null},entries=[],report=[];let total=0;
    for(let i=0;i<files.length;i++){const f=files[i];show('batch-result','Converting '+(i+1)+' / '+files.length+'…');try{const r=TLTools.convert(await read(f),options),base=f.name.replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,80)||'audio',name=String(i+1).padStart(2,'0')+'-'+base+(r.format.startsWith('aiff')?'.aiff':'.wav');if(total+r.buffer.byteLength>TLTools.MAX_OUTPUT-65536)throw Error('Batch output limit reached.');total+=r.buffer.byteLength;entries.push({name,buffer:r.buffer});const {buffer,...metadata}=r;report.push({file:f.name,output:name,ok:true,...metadata});}catch(err){report.push({file:f.name,ok:false,error:err.message||String(err)});}}
    lastBatch={entries,report:{app:'Tone Legion AudioToolkit',version:'0.4.0',options,files:report}};e('batch-report').disabled=false;e('batch-save').disabled=!entries.length;
    show('batch-result',[entries.length+' / '+files.length+' converted. Originals unchanged.',...report.map(r=>r.ok?r.file+' → '+r.output+' | gain '+fmt(r.appliedGainDb,'dB')+' | out of range: '+r.outOfRangeSamples:r.file+' — ERROR: '+r.error)]);
  });
  e('batch-save').addEventListener('click',()=>{if(!lastBatch||!lastBatch.entries.length)return;try{save(TLTools.zipStore(lastBatch.entries),'audiotoolkit-batch.zip','application/zip');}catch(err){show('batch-result','ZIP error: '+err.message);}});
  e('batch-report').addEventListener('click',()=>{if(lastBatch)json(lastBatch.report,'batch-report.json');});
  run('midi-run','midi-result',async()=>{
    const [numerator,denominator]=value('midi-meter').split('/').map(Number),r=TLTools.midiForge({bpm:num('midi-bpm'),bars:num('midi-bars'),numerator,denominator,style:value('midi-style'),seed:num('midi-seed'),humanize:num('midi-human')});
    save(r.buffer,'tone-legion-'+r.style+'-'+r.bpm+'bpm.mid','audio/midi');show('midi-result',[r.notes+' drum notes | '+r.bars+' bars | '+r.numerator+'/'+r.denominator+' | '+r.bpm+' BPM','Style: '+r.style+' | Seed: '+r.seed+' | Humanization: '+r.humanize+' ticks','MIDI download requested. Import into a drum instrument.']);
  });
  run('session-run','session-result',async()=>{
    lastSession=null;e('session-save').disabled=true;const files=Array.from(e('session-files').files||[]);if(!files.length)throw Error('Select a nonempty directory in a supported browser.');
    if(files.some(f=>!f.webkitRelativePath||!f.webkitRelativePath.includes('/')))throw Error('Folder relative paths are unavailable in this browser.');
    const roots=new Set(files.map(f=>f.webkitRelativePath.split('/')[0]));if(roots.size!==1)throw Error('Select one session root at a time.');
    const entries=files.map(f=>({path:f.webkitRelativePath.split('/').slice(1).join('/'),size:f.size})),r=TLTools.sessionDoctor(entries,value('session-manifest'));lastSession={app:'Tone Legion AudioToolkit',version:'0.4.0',...r};
    show('session-result',[r.fileCount+' files | '+r.audioFileCount+' recognized audio files | '+fmt(r.totalBytes/1048576,'MiB'),'Expected found: '+r.found.length+' | Missing: '+r.missing.length+' | Case mismatch: '+r.caseMismatches.length,'Repeated basenames: '+r.duplicateBasenames.length+' | Case collisions: '+r.caseCollisions.length+' | Empty files: '+r.zeroByteFiles.length,'Invalid paths: '+(r.invalidExpected.length+r.invalidInventory.length),...r.missing.slice(0,20).map(p=>'Missing: '+p),...r.caseMismatches.slice(0,20).map(x=>'Case: '+x.expected+' → '+x.candidates.join(', ')),...r.zeroByteFiles.slice(0,20).map(p=>'Empty: '+p),'Export the full inventory for details. No file contents read.']);e('session-save').disabled=false;
  });
  e('session-save').addEventListener('click',()=>{if(lastSession)json(lastSession,'session-inventory.json');});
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
  report={app:'Tone Legion AudioToolkit',version:'0.4.0',...r};
  show('bench-result',lines(r));e('bench-save').disabled=false;
 });
 e('bench-save').addEventListener('click',()=>{if(report)json(report,'browser-dsp-benchmark.json');});
 run('bench-import','bench-import-result',async()=>{
  const f=e('bench-import-file').files[0];if(!f)throw Error('Select a native PluginBench JSON file.');if(f.size>1048576)throw Error('Report exceeds 1 MiB.');
  show('bench-import-result',lines(TLTools.readBenchReport(JSON.parse(await f.text()))));
 });
})();
(function attachRestore(){
 let result=null,urls=[];
 function clear(){for(const url of urls)URL.revokeObjectURL(url);urls=[];result=null;e('restore-outputs').replaceChildren();e('restore-zip').disabled=true;}
 e('restore-clear').addEventListener('click',()=>{if(e('restore-run').disabled)return;clear();show('restore-result','Results cleared.');});
 e('restore-mode').addEventListener('change',()=>{const noise=value('restore-mode')==='denoise';for(const id of ['restore-max','restore-start','restore-end'])e(id).disabled=!noise;e('restore-amount').disabled=!noise&&value('restore-mode')!=='reduce-center';});
 for(const id of ['restore-max','restore-start','restore-end'])e(id).disabled=true;
 run('restore-run','restore-result',async()=>{
  clear();const f=e('restore-file').files[0],mode=value('restore-mode'),options={mode,amount:mode==='reduce-center'||mode==='denoise'?num('restore-amount')/100:1};
  if(mode==='denoise')Object.assign(options,{noiseStart:num('restore-start'),noiseEnd:num('restore-end'),maxReductionDb:num('restore-max')});
  const r=TLTools.restore(await read(f),options);result=r;
  const all=[{name:'Original (audition)',buffer:await read(f),original:true},...r.outputs];
  for(const item of all){const card=document.createElement('div');card.className='restore-output';const label=document.createElement('strong');label.textContent=item.name+(item.original?'':' · float32 WAV');const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=URL.createObjectURL(new Blob([item.buffer],{type:'audio/wav'}));urls.push(player.src);card.append(label);card.append(player);if(!item.original){const download=document.createElement('button');download.className='secondary';download.textContent='Save '+item.name+'.wav';download.addEventListener('click',()=>save(item.buffer,item.name+'.wav','audio/wav'));card.append(download);}e('restore-outputs').append(card);}
  show('restore-result',[f.name,r.outputs.length+' output(s) | '+r.sampleRate+' Hz | '+r.channels+' channel(s)',r.note,'Out-of-range output samples: '+r.outputs.reduce((s,o)=>s+o.outOfRangeSamples,0)]);
  e('restore-zip').disabled=false;
 });
 e('restore-zip').addEventListener('click',()=>{if(!result)return;try{save(TLTools.zipStore(result.outputs.map(o=>({name:o.name+'.wav',buffer:o.buffer}))), 'restoration-outputs.zip','application/zip');}catch(err){show('restore-result','ZIP error: '+err.message);}});
})();
})();
