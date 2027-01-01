(function page(){
 const $=id=>document.getElementById(id),status=s=>{$('status').textContent=s;};
 let worker=null,busy=false,epoch=0,outputs=[],report=null,urls=[];
 for(const [key,p] of Object.entries(TLFormats.profiles)){const o=document.createElement('option');o.value=key;o.textContent=p.label;$('profile').append(o);}
 $('profile').value='wav32f';
 $('working').onclick=()=>{$('profile').value='wav32f';$('rate').value='keep';$('channels').value='keep';status('Working WAV format selected. Review channel and duration limits.');};
 function clear(){for(const u of urls)URL.revokeObjectURL(u);urls=[];outputs=[];report=null;$('outputs').replaceChildren();$('report').disabled=true;$('zip').disabled=true;}
 function save(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
 function busyState(v){busy=v;for(const id of ['files','consent','profile','rate','channels','start','duration','probe','test','convert','working','clean','estimate','mixture','offset','score','clear'])$(id).disabled=v;for(const b of document.querySelectorAll('[data-panel]'))b.disabled=v;$('cancel').disabled=!worker;$('report').disabled=v||!report;$('zip').disabled=v||!outputs.length||outputs.reduce((n,x)=>n+x.blob.size,0)>TLTools.MAX_OUTPUT-65536;}
 function drop(){epoch++;worker?.terminate();worker=null;busyState(false);}
 function display(item){const row=document.createElement('div');row.className='track';const label=document.createElement('strong');label.textContent=item.name+' · '+(item.blob.size/1048576).toFixed(2)+' MiB';const a=document.createElement('a'),url=URL.createObjectURL(item.blob);urls.push(url);a.href=url;a.download=item.name;a.textContent='Download file';const player=document.createElement('audio');player.controls=true;player.src=url;row.append(label,player,TLTools.resultActions(player,a));$('outputs').append(row);TLTools.previewFallback(player,item.blob);}
 // A changed file or setting takes the old results away, so nothing out of date is left to save.
 function changed(){if(busy||!outputs.length&&!report)return;clear();busyState(false);status('Settings changed. Run it again.');}
 const num=id=>{const v=$(id).value.trim();if(!v||!Number.isFinite(Number(v)))throw Error('Invalid '+id);return Number(v);};
 function launch(type,payload){
  if(busy)return;
  if(typeof Worker==='undefined')throw Error('Modern HTTPS browser with WebAssembly/worker support required.');
  if(type!=='quality'&&!$('consent').checked)throw Error('Allow the pinned third-party runtime download first.');
  clear();if(!worker){const token=++epoch;worker=new Worker('media-worker.js');worker.onmessage=e=>{if(token!==epoch)return;const m=e.data;
   if(m.type==='status'){status(m.message);return;}
   if(m.type==='error'){drop();status('Error: '+m.message+' Use a shorter source, or use the existing browser-native importer.');return;}
   report=m.report;if(m.type==='done'){outputs=m.outputs;outputs.forEach(display);status([report.successful+' / '+report.total+' files converted.',...report.files.map(f=>f.ok?f.source+' → '+f.name+' · '+f.actual.rate+' Hz / '+f.actual.channels+' ch'+(f.plan.notes.length?' · '+f.plan.notes.join(' '):''):f.source+' — ERROR: '+f.error)].join('\n'));}
   else if(report.kind==='browser-codec-roundtrip')status([report.passed+'/'+report.total+' on-device profiles passed.',...report.results.map(r=>r.profile+' · '+r.status+(r.error?' · '+r.error:''))].join('\n'));
   else status(JSON.stringify(report,null,2));busyState(false);
  };worker.onerror=e=>{if(token!==epoch)return;drop();status('Worker failed: '+(e.message||'runtime unavailable or memory exhausted'));};}
  busyState(true);status('Starting local task…');try{worker.postMessage({type,consent:$('consent').checked,...payload});}catch(e){drop();throw e;}
 }
 function safe(fn){return ()=>{try{fn();}catch(e){status('Error: '+e.message);}};}
 for(const b of document.querySelectorAll('[data-panel]'))b.onclick=()=>{if(busy)return;for(const x of document.querySelectorAll('[data-panel]')){const active=x===b;$(x.dataset.panel).hidden=!active;x.setAttribute('aria-pressed',String(active));}};
 $('probe').onclick=safe(()=>{const f=$('files').files[0];if(!f)throw Error('Choose media first.');launch('probe',{file:f});});
 $('test').onclick=safe(()=>launch('test',{}));
 $('convert').onclick=safe(()=>{const files=Array.from($('files').files);if(!files.length)throw Error('Choose media first.');launch('convert',{files,options:{profile:$('profile').value,rate:$('rate').value,channels:$('channels').value,start:num('start'),duration:$('duration').value.trim()?num('duration'):null}});});
 $('score').onclick=safe(()=>{const clean=$('clean').files[0],estimate=$('estimate').files[0];if(!clean||!estimate)throw Error('Select clean and processed WAVs.');launch('quality',{clean,estimate,mixture:$('mixture').files[0]||null,offsetSamples:num('offset')});});
 for(const id of ['files','profile','rate','channels','start','duration','clean','estimate','mixture','offset'])for(const type of ['input','change'])$(id).addEventListener(type,changed);
 $('working').addEventListener('click',changed);
 $('cancel').onclick=()=>{drop();status('Worker terminated; source files unchanged.');};
 $('clear').onclick=()=>{if(!busy){clear();busyState(false);status('Results cleared.');}};
 $('report').onclick=()=>{if(report&&!busy)save(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}),'audio-toolkit-lab-report.json');};
 $('zip').onclick=async()=>{if(busy||!outputs.length)return;busyState(true);$('cancel').disabled=true;try{const entries=[];for(const x of outputs)entries.push({name:x.name,buffer:await x.blob.arrayBuffer()});save(new Blob([TLTools.zipStore(entries)],{type:'application/zip'}),'audio-toolkit-converted.zip');}catch(e){status('ZIP unavailable: '+e.message);}finally{busyState(false);}};
})();
