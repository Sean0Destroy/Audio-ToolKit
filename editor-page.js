(function page(){
 'use strict';
 const $=id=>document.getElementById(id),status=s=>{$('status').textContent=s;},num=id=>{const v=$(id).value.trim();if(!v||!Number.isFinite(Number(v)))throw Error('Invalid '+id);return Number(v);};
 let file=null,meta=null,current=null,history=TLEditor.history([]),worker=null,busy=false,serial=0,rejectJob=null,urls={},drag=null;
 const actionIds=['load','undo','redo','reset','apply','all','audition','save-project','export','source','project','operation','gain','crossfade','format','rate','dither','selection-only','start','end'];
 function controls(v){busy=v;for(const id of actionIds)$(id).disabled=v;for(const id of ['apply','all','audition','save-project','export','reset'])$(id).disabled=v||!current;$('undo').disabled=v||!history.canUndo;$('redo').disabled=v||!history.canRedo;$('cancel').disabled=!v;}
 function job(payload){
  if(busy)throw Error('A job is running.');if(payload.type!=='audition')dropExport();controls(true);status('Processing locally…');const token=++serial;
  return new Promise((resolve,reject)=>{rejectJob=reject;function finish(){if(token!==serial)return;worker?.terminate();worker=null;rejectJob=null;controls(false);}
   try{worker=new Worker('editor-worker.js');worker.onmessage=e=>{if(token!==serial)return;const m=e.data;if(m.status){status(m.status);return;}finish();m.error?reject(Error(m.error)):resolve(m.result);};worker.onerror=e=>{if(token!==serial)return;finish();reject(Error(e.message||'Editor worker failed.'));};worker.postMessage(payload);}catch(e){finish();reject(e);}
  });
 }
 const safe=fn=>async()=>{try{await fn();}catch(e){status('Error: '+e.message);}};
 function media(id,blob){const p=$(id);TLTools.previewFallback(p,null);p.pause();p.removeAttribute('src');if(urls[id])URL.revokeObjectURL(urls[id]);delete urls[id];if(blob){urls[id]=URL.createObjectURL(blob);p.src=urls[id];TLTools.previewFallback(p,blob);}p.load();}
 function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
 // The export is made first, then played or saved on request. Any edit or setting takes it away.
 function dropExport(){const box=$('download');for(const a of box.querySelectorAll('audio')){a.pause();TLTools.previewFallback(a,null);}box.replaceChildren();if(urls.export){URL.revokeObjectURL(urls.export);delete urls.export;}}
 function showExport(blob,facts){const player=document.createElement('audio');player.controls=true;urls.export=URL.createObjectURL(blob);player.src=urls.export;const save=document.createElement('button');save.textContent='Download WAV';save.addEventListener('click',()=>{download(blob,'tone-legion-edited.wav');status('WAV download requested · '+facts);});$('download').append(player,TLTools.resultActions(player,save));TLTools.previewFallback(player,blob);}
 function stopPlayers(){for(const id of ['original-player','edited-player','selection-player'])$(id).pause();}
 function selection(){if(!current)throw Error('Load an original WAV first.');return TLEditor.range(num('start'),num('end'),current.rate,current.frames);}
 function draw(){
  const c=$('wave'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);if(!current)return;const h=c.height/current.channels;ctx.strokeStyle='#70e5e7';ctx.lineWidth=1;
  for(let ch=0;ch<current.channels;ch++){const v=current.wave[ch],mid=(ch+.5)*h;ctx.beginPath();for(let i=0;i<v.length/2;i++){const x=i*c.width/(v.length/2);ctx.moveTo(x,mid-Math.max(-1,Math.min(1,v[2*i+1]))*h*.46);ctx.lineTo(x,mid-Math.max(-1,Math.min(1,v[2*i]))*h*.46);}ctx.stroke();}
  let a,b;try{const s=selection();a=s.start/current.frames*c.width;b=s.end/current.frames*c.width;}catch{return;}ctx.fillStyle='rgba(112,229,231,.18)';ctx.fillRect(a,0,b-a,c.height);
 }
 function install(r,resetSelection=true){current=r;media('edited-player',r.blob);media('selection-player',null);if(resetSelection){$('start').value='0';$('end').value=String(r.duration);}$('info').textContent=r.rate+' Hz · '+r.channels+' ch · '+r.frames+' frames · '+r.duration.toFixed(3)+' seconds';$('history').textContent=history.current.map((x,i)=>(i+1)+'. '+x.kind+' ['+x.start+', '+x.end+')'+(x.db!==undefined?' '+x.db+' dB':'')+(x.crossfade?' overlap '+x.crossfade+' samples':'')).join('\n')||'No edits.';draw();controls(false);}
 async function load(f,recipe=null){if(!f)throw Error('Choose a WAV first.');stopPlayers();const r=await job({type:'load',file:f,ops:recipe?.ops||[],expect:recipe?.source});if(recipe){const s=recipe.source,m=r.meta;if(s.sha256!==m.sha256||s.frames!==m.frames||s.channels!==m.channels||s.rate!==m.rate)throw Error('Original source fingerprint or metadata mismatch.');}file=f;meta=r.meta;history=TLEditor.history(recipe?.ops||[]);media('original-player',file);install(r);status('Original loaded and verified.');}
 $('load').onclick=safe(()=>load($('source').files[0]));
 $('apply').onclick=safe(async()=>{if(!file)throw Error('Load source first.');const s=selection(),kind=$('operation').value,op={kind,...s};if(kind==='gain')op.db=num('gain');if(kind==='cut'){const ms=num('crossfade');if(ms<0||ms>50)throw Error('Crossfade must be 0–50 ms.');op.crossfade=Math.round(ms*current.rate/1000);}const ops=[...history.current,op];TLEditor.validate(ops,meta.frames,meta.rate);stopPlayers();const r=await job({type:'render',file,ops});history.push(ops);install(r);status('Edit applied. Original unchanged.');});
 async function travel(direction){stopPlayers();const next=history[direction]();try{const r=await job({type:'render',file,ops:next});install(r);status(direction==='undo'?'Undid edit.':'Redid edit.');}catch(e){history[direction==='undo'?'redo':'undo']();controls(false);throw e;}}
 $('undo').onclick=safe(()=>travel('undo'));$('redo').onclick=safe(()=>travel('redo'));
 $('reset').onclick=safe(async()=>{stopPlayers();const r=await job({type:'render',file,ops:[]});history.push([]);install(r);status('Reset to original.');});
 $('all').onclick=()=>{dropExport();if(current){$('start').value=0;$('end').value=current.duration;draw();}};$('start').oninput=$('end').oninput=draw;
 const c=$('wave'),point=e=>Math.max(0,Math.min(1,(e.clientX-c.getBoundingClientRect().left)/(c.getBoundingClientRect().width||1)));
 c.onpointerdown=e=>{if(busy||!current)return;drag=point(e);c.setPointerCapture(e.pointerId);};c.onpointercancel=()=>{drag=null;};c.onpointerup=e=>{if(drag===null||!current)return;dropExport();const end=point(e);$('start').value=Math.round(Math.min(drag,end)*current.frames)/current.rate;$('end').value=Math.round(Math.max(drag,end)*current.frames)/current.rate;drag=null;draw();};
 $('audition').onclick=safe(async()=>{stopPlayers();const r=await job({type:'audition',file,ops:history.current,options:{...selection(),format:'wav32f'}});media('selection-player',r.blob);status('Selection ready. Use the loop player.');});
 $('save-project').onclick=safe(()=>download(new Blob([JSON.stringify(TLEditor.project(meta,history.current),null,2)+'\n'],{type:'application/json'}),'waveform-project.json'));
 $('project').onchange=safe(async()=>{const p=$('project').files[0];$('project').value='';if(!p||p.size>65536)throw Error('Choose project JSON up to 64 KiB.');const j=JSON.parse(await p.text());if(j?.kind!=='tone-legion-waveform-project'||j.version!==1)throw Error('Unsupported project version.');const r=TLEditor.project(j.source,j.ops);await load($('source').files[0],r);});
 $('export').onclick=safe(async()=>{const options={rate:$('rate').value,format:$('format').value,dither:$('dither').checked};if($('selection-only').checked)Object.assign(options,selection());const r=await job({type:'export',file,ops:history.current,options});const facts=(r.outOfRangeSamples??0)+' out-of-range samples · '+(r.dither?'TPDF dither applied':'no dither');showExport(r.blob,facts);status('WAV ready, nothing saved yet · '+facts);});
 $('cancel').onclick=()=>{if(!busy)return;serial++;worker?.terminate();worker=null;const p=rejectJob;rejectJob=null;controls(false);p?.(Error('Cancelled. Original unchanged.'));};
 for(const id of ['original-player','edited-player','selection-player'])$(id).addEventListener('play',()=>{for(const other of ['original-player','edited-player','selection-player'])if(other!==id)$(other).pause();});
 for(const id of ['source','project','format','rate','dither','selection-only','start','end','operation','gain','crossfade'])for(const type of ['input','change'])$(id).addEventListener(type,()=>{if(!busy&&!['operation','gain','crossfade'].includes(id))dropExport();});
 controls(false);
})();
